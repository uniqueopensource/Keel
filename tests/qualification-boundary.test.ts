import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {mkdtemp, mkdir, readdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, sep} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {readText, readData, writeData} from '../src/safeio.ts';

const execute=promisify(execFile);
const entry=fileURLToPath(new URL('../src/cli.ts',import.meta.url));

async function fixture(t:TestContext) {
  const parent=resolve(tmpdir());
  const root=await mkdtemp(join(parent,'keel-boundary-'));
  t.after(async()=>{
    // Cleanup only the exact directory created by this test.
    const path=relative(parent,root);
    assert.ok(!isAbsolute(path)&&!path.includes(sep)&&path.startsWith('keel-boundary-'));
    await rm(root,{recursive:true,force:true});
  });
  return root;
}
async function invoke(root:string,...args:string[]) {
  try {
    const r=await execute(process.execPath,[entry,'--root',root,'--json',...args],{timeout:10000,maxBuffer:512*1024});
    return {code:0,stdout:r.stdout,stderr:r.stderr};
  }catch(error:unknown){
    const e=error as {code?:unknown;stdout?:string;stderr?:string};
    assert.equal(typeof e.code,'number','CLI should terminate normally with a numeric exit code');
    return {code:e.code,stdout:e.stdout??'',stderr:e.stderr??''};
  }
}
async function snapshot(root:string) {
  const files:Record<string,string>={};
  async function walk(dir:string) {
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const path=join(dir,entry.name);
      if(entry.isDirectory())await walk(path);
      else if(entry.isFile())files[relative(root,path)]=createHash('sha256').update(await readFile(path)).digest('hex');
      else assert.fail('Synthetic test fixture contained unexpected non-regular entry');
    }
  }
  await walk(root);
  return files;
}
async function initialize(t:TestContext){
  const root=await fixture(t);
  await writeFile(join(root,'package.json'),JSON.stringify({name:'keel-fixture',scripts:{start:'echo demo',test:'echo demo',build:'echo demo',deploy:'echo demo'}}));
  await writeFile(join(root,'main.js'),'export const greeting = "demo";\n');
  assert.equal((await invoke(root,'init')).code,0);
  return root;
}

test('bounded regular-file reads reject invalid UTF-8 and excessive input',async t=>{
  const root=await fixture(t);
  await writeFile(join(root,'utf8.txt'),Buffer.from([0xff,0xfe]));
  await writeFile(join(root,'large.txt'),Buffer.alloc(1024*1024+1,0x41));
  await assert.rejects(readText(root,'utf8.txt'));
  await assert.rejects(readText(root,'large.txt'));
  await writeFile(join(root,'valid.txt'),'  synthetic unicode — example\n','utf8');
  assert.equal(await readText(root,'valid.txt'),'  synthetic unicode — example\n');
});

test('supported canonical records round-trip including Unicode and finite exact integers',async t=>{
  const root=await fixture(t);
  const data={schema_version:1,items:[null,false,true,0,Number.MAX_SAFE_INTEGER,'synthetic note — مثال'],nested:{ready:'yes'}};
  for(const file of ['record.yaml','record.json']){
    await writeData(root,file,data);
    assert.deepEqual(await readData(root,file),data);
  }
});

test('actual CLI review commands leave all fixture bytes unchanged',async t=>{
  const root=await initialize(t);
  const before=await snapshot(root);
  for(const args of [['verify'],['lint'],['context'],['resume'],['graph'],['export','--format','json'],['export','--format','md'],['query','architecture']]){
    const r=await invoke(root,...args);
    assert.equal(r.code,0,args.join(' '));
  }
  for(const action of ['run','test','build','deploy']){
    const r=await invoke(root,action);
    const report=JSON.parse(r.stdout);
    // Deployment plans deliberately fail closed when no reviewed plan exists.
    assert.equal(r.code,report.ok?0:1,action);
    if(action!=='deploy')assert.equal(report.ok,true,action);
    assert.equal(report.mode,'review-only');
    assert.equal(report.executed,false);
  }
  assert.deepEqual(await snapshot(root),before);
});

test('actual CLI malformed records fail closed without updating project files',async t=>{
  const root=await initialize(t);
  await writeFile(join(root,'.keel','state.yaml'),'schema_version: 1\nstatus: review\nstatus: planned\nsummary: SYNTHETIC-DO-NOT-ECHO\n');
  const before=await snapshot(root);
  for(const args of [['verify'],['lint'],['update']]){
    const r=await invoke(root,...args);
    assert.equal(r.code,1);
    const report=JSON.parse(r.stdout);
    assert.equal(report.ok,false);
    assert.doesNotMatch(r.stdout+r.stderr,/SYNTHETIC-DO-NOT-ECHO/);
  }
  assert.deepEqual(await snapshot(root),before);
});

test('actual CLI omits opted-out local metadata and rejects duplicate initialization unchanged',async t=>{
  const root=await initialize(t);
  await writeFile(join(root,'.env'),'SYNTHETIC-LOCAL-ONLY\n');
  await mkdir(join(root,'node_modules'));
  await writeFile(join(root,'node_modules','ignored.js'),'// SYNTHETIC-LOCAL-ONLY\n');
  const before=await snapshot(root);
  for(const args of [['verify'],['context'],['export','--format','json']]){
    const r=await invoke(root,...args);
    assert.equal(r.code,0);
    assert.doesNotMatch(r.stdout+r.stderr,/SYNTHETIC-LOCAL-ONLY/);
  }
  assert.equal((await invoke(root,'init')).code,1);
  assert.deepEqual(await snapshot(root),before);
});
