import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspaceCommand as command } from '../src/workspace.ts';
import { coreCommand } from '../src/core.ts';
import { writeData, readData } from '../src/safeio.ts';

const run=(root:string,...args:string[])=>command(root,args) as Promise<any>;
async function fixture(t:any){
  const root=await mkdtemp(join(tmpdir(),'keel-workspace-'));
  t.after(async()=>{await rm(root,{recursive:true,force:true});});
  // Only synthetic test files; never scan external directories.
  await writeData(root,'.keel/config.yaml',{schema_version:1,adapters:['python']});
  await writeData(root,'.keel/links.yaml',{schema_version:1,links:[]});
  return root;
}
async function child(root:string,name:string){
  await mkdir(join(root,name));
  await writeFile(join(root,name,'main.py'),'print("synthetic")\n');
  await coreCommand(join(root,name),['init']);
}
test('local workspace registration, exact list, query, checkpoint and non-destructive removal',async t=>{
  const root=await fixture(t);
  await child(root,'backend');
  await child(root,'frontend');
  assert.deepEqual((await run(root,'workspace','init')).members,[]);
  await assert.rejects(run(root,'workspace','init'));
  await run(root,'workspace','add','backend');
  await run(root,'workspace','add','frontend');
  await assert.rejects(run(root,'workspace','add','backend'));
  assert.deepEqual((await run(root,'workspace','list')).members,['backend','frontend']);
  assert.deepEqual((await run(root,'workspace','query','backend')).matches.map((m:any)=>m.member),['backend']);
  const result=await run(root,'workspace','verify');
  assert.equal(result.results.length,2);
  assert.equal(result.results[0].status,'pass');
  assert.equal(result.ok,true);
  const checkpoint=await run(root,'workspace','checkpoint','local fixture review completed');
  assert.match(checkpoint.path,/^\.keel\/workspace\/checkpoints\//);
  const saved=await readData(root,checkpoint.path) as any;
  assert.equal(saved.kind,'workspace-checkpoint');
  assert.deepEqual(saved.members,['backend','frontend']);
  assert.deepEqual((await run(root,'workspace','resume')).members,['backend','frontend']);
  await run(root,'workspace','remove','backend');
  assert.deepEqual((await run(root,'workspace','list')).members,['frontend']);
  // Removing a workspace member only changes metadata, never the member's files.
  assert.equal((await readData(root,'backend/.keel/config.yaml') as any).schema_version,1);
});
test('workspace rejects traversal, unsafe members, and symlinks',async t=>{
  const root=await fixture(t);
  await run(root,'workspace','init');
  for(const p of ['..','../other','/tmp','C:/Users','..\\other','.keel','no-such-member'])await assert.rejects(run(root,'workspace','add',p));
  await child(root,'safechild');
  try{
    await symlink(join(root,'safechild'),join(root,'shortcut'),'dir');
  }catch(e:any){
    if(e.code==='EPERM'||e.code==='EACCES'||e.code==='ENOSYS'){t.skip('Symbolic link creation unavailable on this test host');return;}throw e;
  }
  await assert.rejects(run(root,'workspace','add','shortcut'));
  assert.deepEqual((await run(root,'workspace','list')).members,[]);
});
test('workspace verification reports missing or invalid members and does not hide failures',async t=>{
  const root=await fixture(t);
  await writeData(root,'.keel/workspace.yaml',{schema_version:1,members:['missing']});
  const result=await run(root,'workspace','verify');
  assert.equal(result.ok,false);assert.equal(result.results[0].status,'fail');
  await writeData(root,'.keel/workspace.yaml',{schema_version:1,members:['../bad']},{overwrite:true});
  await assert.rejects(run(root,'workspace','verify'));
});
test('link metadata is inert, remote pin mandatory, local config may be inspected',async t=>{
  const root=await fixture(t);
  await child(root,'library');
  await run(root,'link','add','shared','library');
  await assert.rejects(run(root,'link','add','missing-pin','https://example.org/spec'));
  await assert.rejects(run(root,'link','add','bad-pin','https://example.org/spec','--version','main'));
  await assert.rejects(run(root,'link','add','bad-url','https://user:pw@example.org/spec','--version','v1.4.0'));
  await assert.rejects(run(root,'link','add','bad-query','https://example.org/spec?token=x','--version','v1.4.0'));
  await run(root,'link','add','remote','https://example.org/spec','--version','v1.4.0');
  const list=await run(root,'link','list');
  assert.equal(list.links.length,2);
  assert.equal(list.links[1].version,'v1.4.0');
  const fetched=await run(root,'link','fetch');
  assert.equal(fetched.ok,false);
  assert.equal(fetched.results[0].status,'pass');
  assert.equal(fetched.results[1].status,'unknown');
  assert(!('config' in fetched.results[0]));
  const graph=await run(root,'link','graph');
  assert.deepEqual(graph.edges.map((e:any)=>e.to),['shared','remote']);
  const verified=await run(root,'link','verify');
  assert.equal(verified.results[0].status,'pass');assert.equal(verified.results[1].status,'unknown');assert.equal(verified.ok,false);
  await run(root,'link','remove','remote');
  assert.equal((await run(root,'link','list')).links.length,1);
});
test('typed block/warn policies: ownership, forbidden paths and synthetic marker only',async t=>{
  const root=await fixture(t);
  await writeData(root,'.keel/architecture.yaml',{schema_version:1,modules:[{path:'app.py'}]});
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[]});
  await writeFile(join(root,'fixture.txt'),'KEEL_TEST_SECRET=synthetic-fixture-value\n');
  await writeFile(join(root,'clean.txt'),'ordinary synthetic text\n');
  await writeData(root,'rules.json',{schema_version:1,rules:[
    {name:'owners',kind:'ownership-required',severity:'warn'},
    {name:'no-generated',kind:'forbidden-paths',severity:'block',paths:['generated.dat']},
    {name:'marker',kind:'synthetic-secret-marker',severity:'block'}]});
  await run(root,'policy','add','rules.json');
  assert.equal((await run(root,'policy','list')).rules.length,3);
  assert.equal((await run(root,'policy','show','marker')).kind,'synthetic-secret-marker');
  const noSelection=await run(root,'policy','check');
  assert.equal(noSelection.ok,false);assert.equal(noSelection.checks.find((r:any)=>r.name==='marker').status,'unknown');
  const blocked=await run(root,'policy','check','--file','fixture.txt');
  assert.equal(blocked.ok,false);assert.equal(blocked.checks.find((r:any)=>r.name==='marker').status,'fail');
  assert(!JSON.stringify(blocked).includes('synthetic-fixture-value'));
  const clean=await run(root,'policy','check','--file','clean.txt');
  assert.equal(clean.ok,true);assert.equal(clean.checks.find((r:any)=>r.name==='owners').status,'fail');
  await writeFile(join(root,'generated.dat'),'synthetic generated output\n');
  assert.equal((await run(root,'policy','test','no-generated')).checks[0].status,'fail');
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[{path:'app.py',owner:'Team'}]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'pass');
  await assert.rejects(run(root,'policy','test','marker','--file','../anywhere'));
});
test('policy rejects arbitrary executable expressions, duplicates and malformed metadata',async t=>{
  const root=await fixture(t);
  assert.equal((await run(root,'policy','check')).ok,false);
  await writeData(root,'unsafe.json',{schema_version:1,rules:[{name:'shell',kind:'exec',severity:'block',command:'anything'}]});
  await assert.rejects(run(root,'policy','add','unsafe.json'));
  await writeData(root,'bad.json',{schema_version:1,rules:[{name:'paths',kind:'forbidden-paths',severity:'block',paths:['../outside']}]});
  await assert.rejects(run(root,'policy','add','bad.json'));
  await writeData(root,'dupes.json',{schema_version:1,rules:[{name:'x',kind:'drift',severity:'block'},{name:'x',kind:'drift',severity:'warn'}]});
  await assert.rejects(run(root,'policy','add','dupes.json'));
  await assert.rejects(run(root,'policy','add','../outside.json'));
  assert.equal((await run(root,'policy','list')).rules.length,0);
});
test('workspace verify detects supported source-path drift across three explicitly registered repositories',async t=>{
  const root=await fixture(t);
  for(const name of ['web','api','shared'])await child(root,name);
  await run(root,'workspace','init');
  for(const name of ['web','api','shared'])await run(root,'workspace','add',name);
  assert.equal((await run(root,'workspace','verify')).ok,true);
  await writeFile(join(root,'api','new_module.py'),'# synthetic new source path\n');
  const result=await run(root,'workspace','verify');
  assert.equal(result.ok,false);
  assert.deepEqual(result.results.map((r:any)=>[r.member,r.status]),[['web','pass'],['api','fail'],['shared','pass']]);
});
test('ownership-required supports folder patterns with most-specific entry winning',async t=>{
  const root=await fixture(t);
  await writeData(root,'.keel/architecture.yaml',{schema_version:1,modules:[
    {path:'src/billing/a.ts'},
    {path:'src/billing/sub/b.ts'},
    {path:'src/billing-extra/c.ts'},
  ]});
  await writeData(root,'rules.json',{schema_version:1,rules:[
    {name:'owners',kind:'ownership-required',severity:'block'},
  ]});
  await run(root,'policy','add','rules.json');

  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:'Billing'},
  ]});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'fail');

  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:'Billing'},
    {path:'src/billing-extra/',owner:'Extra'},
  ]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'pass');

  // Deeper unowned folder overrides parent folder owner.
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:'Billing'},
    {path:'src/billing/sub/',owner:''},
    {path:'src/billing-extra/',owner:'Extra'},
  ]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'fail');

  // Exact file owner overrides unowned deeper folder.
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:'Billing'},
    {path:'src/billing/sub/',owner:''},
    {path:'src/billing/sub/b.ts',owner:'Lead'},
    {path:'src/billing-extra/',owner:'Extra'},
  ]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'pass');

  // Exact unowned file overrides owned folder.
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:'Billing'},
    {path:'src/billing/a.ts',owner:''},
    {path:'src/billing-extra/',owner:'Extra'},
  ]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'fail');

  // Owned deeper folder overrides unowned parent folder.
  await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[
    {path:'src/billing/',owner:''},
    {path:'src/billing/a.ts',owner:'Lead'},
    {path:'src/billing/sub/',owner:'SubTeam'},
    {path:'src/billing-extra/',owner:'Extra'},
  ]},{overwrite:true});
  assert.equal((await run(root,'policy','test','owners')).checks[0].status,'pass');

  // Invalid folder patterns fail closed (unknown status).
  for(const bad of ['/','../','src//']){
    await writeData(root,'.keel/ownership.yaml',{schema_version:1,owners:[{path:bad,owner:'Team'}]},{overwrite:true});
    assert.equal((await run(root,'policy','test','owners')).checks[0].status,'unknown',bad);
  }
});
