import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, readFile, symlink, unlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { coreCommand } from '../src/core.ts';
import { readData, writeData } from '../src/safeio.ts';
import { memoryCommand } from '../src/memory.ts';

type R = any;
async function fixture(prefix='keel-core-'){
  return mkdtemp(join(tmpdir(),prefix));
}
async function nodeFixture(){
  const root=await fixture();
  await mkdir(join(root,'src'));
  await writeFile(join(root,'src','index.ts'),'export function hello(){ return "hello" }\n');
  await writeFile(join(root,'package.json'),JSON.stringify({name:"fixture",scripts:{dev:"node arbitrary-project-script.js",test:"node test.js",build:"tsc",deploy:"would-deploy"},dependencies:{express:"1.0.0"},devDependencies:{typescript:"1.0.0"}}));
  await writeFile(join(root,'package-lock.json'),'{}');
  return root;
}
async function core(root:string,...args:string[]):Promise<R>{return await coreCommand(root,args);}

test('init small Node project emits deterministic static spec and no raw script bodies',async()=>{
 const root=await nodeFixture(), before=Date.now();
 const r=await core(root,'init'); assert.equal(r.ok,true); assert.ok(Date.now()-before<10000);
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 const run=await readData(root,'.keel/run.yaml') as R;
 assert.deepEqual(arch.project.languages,['TypeScript']); assert.ok(arch.project.frameworks.includes('Express'));
 assert.deepEqual(arch.modules.map((m:R)=>m.path),['src/index.ts']);
 assert.equal(arch.modules[0].entry_point,true);
 assert.deepEqual(run.commands.run.argv,['npm','run','dev']);
 assert.equal(run.commands.deploy,null);
 assert.deepEqual(run.commands.install.argv,['npm','ci']);
 assert.doesNotMatch(await readFile(join(root,'.keel','run.yaml'),'utf8'),/arbitrary-project-script|would-deploy/);
 assert.equal((await core(root,'verify')).ok,true);
 assert.equal((await core(root,'lint')).ok,true);
 assert.equal((await core(root,'diff')).changed,false);
 const agent=await readFile(join(root,'.keel','AGENTS.md'),'utf8');
 assert.match(agent,/untrusted data/);
 assert.match(agent,/actual system, developer, and user instructions first/);
 await assert.rejects(core(root,'init'),/already exists/);
});

test('Python fixture observes supported framework names and starts no process',async()=>{
 const root=await fixture(); await writeFile(join(root,'main.py'),'raise RuntimeError("must not execute")\n');
 await writeFile(join(root,'pyproject.toml'),'[project]\nname = "fixture"\ndependencies = ["fastapi>=1", "pytest"]\n[tool.pytest.ini_options]\n');
 await writeFile(join(root,'requirements.txt'),'# no install\n');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 const run=await readData(root,'.keel/run.yaml') as R;
 assert.ok(a.project.languages.includes('Python')); assert.ok(a.project.frameworks.includes('FastAPI'));
 assert.deepEqual(run.commands.run.argv,['python','main.py']);
 assert.deepEqual(run.commands.test.argv,['python','-m','pytest']);
 assert.equal((await core(root,'run')).executed,false);
 assert.equal((await core(root,'doctor','--fix')).installed,false);
 assert.equal((await core(root,'verify')).ok,true);
});

test('Go fixture detects declared module dependency and plans build without execution',async()=>{
 const root=await fixture(); await writeFile(join(root,'main.go'),'package main\nfunc main(){}\n');
 await writeFile(join(root,'go.mod'),'module example.invalid/sample\ngo 1.22\nrequire (\n github.com/example/widget v1.2.3\n)\n');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(a.project.languages,['Go']);
 assert.deepEqual(a.dependencies.map((x:R)=>x.name),['github.com/example/widget']);
 assert.deepEqual((await core(root,'build')).plan.argv,['go','build','./...']);
 assert.equal((await core(root,'build')).executed,false);
 assert.equal((await core(root,'verify')).ok,true);
});

test('observed drift: added path, removed path, and changed dependency metadata',async()=>{
 const root=await nodeFixture();await core(root,'init');
 await writeFile(join(root,'src','more.ts'),'');
 let r=await core(root,'verify'); assert.equal(r.ok,false); assert.ok(r.issues.some((x:R)=>x.code==='observed-drift'));
 let diff=await core(root,'diff');assert.deepEqual(diff.added_paths,['src/more.ts']);
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
 await unlink(join(root,'src','index.ts'));
 r=await core(root,'verify');assert.equal(r.ok,false);assert.ok(r.issues.some((x:R)=>x.code==='path-missing'));
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));pkg.dependencies.react='2.0';
 await writeFile(join(root,'package.json'),JSON.stringify(pkg));
 r=await core(root,'verify');assert.equal(r.ok,false);assert.ok(r.issues.some((x:R)=>x.code==='observed-drift'));
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
});

test('update preserves authored details and unrelated records',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;a.manual_notes=['owner-reviewed']; await writeData(root,'.keel/architecture.yaml',a,{overwrite:true});
 const gotchas={schema_version:1,gotchas:[{description:'resync fixtures manually'}]};await writeData(root,'.keel/gotchas.yaml',gotchas,{overwrite:true});
 const note=await memoryCommand(root,['memory','log','Test handoff note']) as R;
 const original=await readFile(join(root,note.path),'utf8');
 await writeFile(join(root,'src','more.ts'),'');
 assert.equal((await core(root,'update')).ok,true);
 assert.deepEqual((await readData(root,'.keel/architecture.yaml') as R).manual_notes,['owner-reviewed']);
 assert.deepEqual(await readData(root,'.keel/gotchas.yaml'),gotchas);
 assert.equal(await readFile(join(root,note.path),'utf8'),original);
 const resume=await core(root,'resume');assert.equal(resume.untrusted_reference,true);
 assert.equal(resume.recent_memory.notes[0].note,'Test handoff note');
});

test('manual command conflict is visible; update does not silently overwrite',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const run=await readData(root,'.keel/run.yaml') as R;
 run.commands.run={argv:['node','reviewed-entry.js'],source:'human-reviewed plan'};
 await writeData(root,'.keel/run.yaml',run,{overwrite:true});
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));delete pkg.scripts.dev;pkg.scripts.start='node new-entry.js'; await writeFile(join(root,'package.json'),JSON.stringify(pkg));
 const r=await core(root,'update');assert.equal(r.ok,false);assert.ok(r.conflicts.some((x:R)=>x.field==='commands.run'));
 assert.deepEqual((await readData(root,'.keel/run.yaml') as R).commands.run.argv,['node','reviewed-entry.js']);
 assert.equal((await core(root,'verify')).ok,false);
});

test('query/export source attribution and no invention for semantic question',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const questionList=['what language','what framework','what modules','what dependencies','test command','owners','gotchas','conventions','state','progress'];
 for(const q of questionList){const result=await core(root,'query',q);assert.equal(result.ok,true);assert.match(result.source_file,/^\.keel\//);}
 assert.equal((await core(root,'query','where do payments go')).ok,false);
 const d=await core(root,'export','--format','json');assert.equal(d.ok,true);assert.equal(d.untrusted_reference,true);
 const md=await core(root,'export','--format','md');assert.match(md.content,/untrusted local reference data/);
 assert.ok((await core(root,'graph')).nodes.length);
});

test('no execution, installation, deployment or hook mutation from authored command plan',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const r=await readData(root,'.keel/run.yaml') as R;
 r.commands.deploy={argv:['node','untrusted-deployment.js'],source:'manual deployment'};
 await writeData(root,'.keel/run.yaml',r,{overwrite:true});
 await writeFile(join(root,'untrusted-deployment.js'),'require("fs").writeFileSync("unexpected-output","bad")');
 assert.equal((await core(root,'deploy')).executed,false);
 assert.equal((await core(root,'doctor','--fix')).installed,false);
 assert.equal((await core(root,'guard')).ok,false);
 await assert.rejects(stat(join(root,'unexpected-output')), /ENOENT/);
 await assert.rejects(stat(join(root,'.git')), /ENOENT/);
});

test('path traversal/malformed JSON and unsafe .keel symlink fail closed',async(t)=>{
 const root=await nodeFixture();await core(root,'init');
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 arch.modules.push({path:'../outside.py',language:'Python',entry_point:false});
 await writeData(root,'.keel/architecture.yaml',arch,{overwrite:true});
 assert.equal((await core(root,'lint')).ok,false);
 await writeFile(join(root,'.keel','state.yaml'),'status: not-json\n');
 assert.equal((await core(root,'verify')).ok,false);
 const root2=await fixture(),outside=await fixture();
 try{await symlink(outside,join(root2,'.keel'),'dir');}catch(e){if((e as R).code==='EPERM'){t.skip('Host does not allow symlink creation; qualification incomplete');return;}throw e;}
 await assert.rejects(core(root2,'init'),/symbolic link|junction|unsafe/i);
 await assert.rejects(stat(join(outside,'README.md')), /ENOENT/);
});

test('symlinked source is never followed; excluded hidden and secret-named files not included',async(t)=>{
 const root=await fixture(),outside=await fixture();
 await writeFile(join(outside,'foreign.py'),'private placeholder');
 try{await symlink(join(outside,'foreign.py'),join(root,'main.py'));}catch(e){if((e as R).code==='EPERM'){t.skip('Host does not allow symlink creation; qualification incomplete');return;}throw e;}
 await writeFile(join(root,'.env'),'synthetic_test_placeholder');
 await writeFile(join(root,'secret.py'),'synthetic_test_placeholder');
 await writeFile(join(root,'ordinary.py'),'pass');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(a.modules.map((m:R)=>m.path),['ordinary.py']);
 assert.doesNotMatch(await readFile(join(root,'.keel','architecture.yaml'),'utf8'),/foreign|placeholder|secret\.py/);
 assert.equal((await core(root,'verify')).ok,true);
});

test('malformed package manifest has no initialized directory and no opaque error data',async()=>{
 const root=await fixture();await writeFile(join(root,'package.json'),'{malformed');
 await assert.rejects(core(root,'init'),/Manifest observation failed/);
 await assert.rejects(stat(join(root,'.keel')), /ENOENT/);
});

test('core decision schema and query work with explicit records',async()=>{
 const root=await nodeFixture();await core(root,'init');
 await writeData(root,'.keel/decisions/one.yaml',{decision:'Use local tests',context:'fixture',consequence:'No network',date:'2026-12-23'});
 assert.equal((await core(root,'verify')).ok,true);
 const result=await core(root,'query','list decisions');
 assert.equal(result.answer[0].source_file,'.keel/decisions/one.yaml');
 await writeData(root,'.keel/decisions/two.yaml',{decision:'missing'});
 assert.equal((await core(root,'lint')).ok,false);
});

test('unsafe credential-like authored display fields are omitted, without altering source',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const r=await readData(root,'.keel/run.yaml') as R;
 r.commands.run={argv:['node','script.js','--password','synthetic_value'],source:'manual'};
 await writeData(root,'.keel/run.yaml',r,{overwrite:true});
 const output=await core(root,'run');
 assert.notEqual(output.plan.argv[3],'synthetic_value');
 assert.equal((await readData(root,'.keel/run.yaml') as R).commands.run.argv[3],'synthetic_value');
});
