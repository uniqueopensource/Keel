import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,writeFile,symlink,link,readdir,readFile,open,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readData,writeData,readText,writeText,safePath,listFiles} from '../src/safeio.ts';
async function fixture(){return mkdtemp(join(tmpdir(),'keel-test-'));}
test('explicit writes preserve old data; overwrite only when requested',async()=>{const d=await fixture();await writeData(d,'.keel/state.yaml',{status:'todo'});assert.deepEqual(await readData(d,'.keel/state.yaml'),{status:'todo'});await assert.rejects(writeData(d,'.keel/state.yaml',{status:'done'}));await writeData(d,'.keel/state.yaml',{status:'done'},{overwrite:true});assert.deepEqual(await readData(d,'.keel/state.yaml'),{status:'done'});});
test('read and write refuse paths escaping root and sensitive filenames',async()=>{const d=await fixture();for(const p of ['../other','/etc/passwd','a/../../b','C:/Users/a','.env','a/.git/config','a\\b','a/CON','nested/.ssh/id_rsa']){await assert.rejects(safePath(d,p));await assert.rejects(writeText(d,p,'fixture'));}});
test('symlinks are not traversed or replaced',async()=>{const d=await fixture();const other=await fixture();await writeFile(join(other,'outside.txt'),'synthetic');await symlink(other,join(d,'alias'),'dir');await assert.rejects(readText(d,'alias/outside.txt'));await assert.rejects(writeText(d,'alias/new.txt','not-written'));await symlink(join(other,'outside.txt'),join(d,'file.txt'));await assert.rejects(writeText(d,'file.txt','not-written',{overwrite:true}));assert.deepEqual(await listFiles(d,'.'),[]);});
test('reject prototype-like keys and strict-JSON violations while reading bounded YAML',async()=>{const d=await fixture();await writeText(d,'supported.yaml','status: done');assert.deepEqual(await readData(d,'supported.yaml'),{status:'done'});await writeText(d,'malformed.json','status: done');await assert.rejects(readData(d,'malformed.json'));await writeText(d,'malformed.yaml','status: &x done');await assert.rejects(readData(d,'malformed.yaml'));await writeText(d,'bad.yaml','{"__proto__":{"a":1}}');await assert.rejects(readData(d,'bad.yaml'));await assert.rejects(writeText(d,'oversized.txt','x'.repeat(1024*1024+1)));});
test('enumeration ignores credentials and node_modules',async()=>{const d=await fixture();await mkdir(join(d,'node_modules'));await writeFile(join(d,'node_modules','package.json'),'{}');await writeFile(join(d,'.env'),'SYNTHETIC_VALUE');await writeFile(join(d,'main.py'),'print(1)');assert.deepEqual(await listFiles(d,'.'),['main.py']);});

test('enumeration reports bounded files and counts every visited entry before filtering',async()=>{
 const d=await fixture();await writeFile(join(d,'a'),'');await writeFile(join(d,'b'),'');
 assert.deepEqual(await listFiles(d,'.',2),['a','b']);
 await assert.rejects(listFiles(d,'.',1),/1 files?.*smaller directory/i);
 // Individually skipped entries still consume the traversal budget (ten per allowed file).
 for(let i=0;i<9;i++)await mkdir(join(d,`ignored-${i}`));
 await assert.rejects(listFiles(d,'.',1,()=>true),/10 entr(?:y|ies).*smaller directory/i);
});

test('refuse hardlinked files for reads and overwrite',async()=>{const d=await fixture();const other=await fixture();await writeFile(join(other,'synthetic.txt'),'fictional');await link(join(other,'synthetic.txt'),join(d,'alias.txt'));await assert.rejects(readText(d,'alias.txt'));await assert.rejects(writeText(d,'alias.txt','change',{overwrite:true}));});

test('writer rejects unsafe integers, reserved keys and excessive record nodes before any filesystem effects',async()=>{
 const d=await fixture();
 const invalid=[
  {number:Number.MAX_SAFE_INTEGER+1},
  {value:Infinity},
  {'<<':'reserved'},
  {'':'empty'},
  {['x'.repeat(257)]:'key too long'},
  {left:Array(10000).fill(0),right:Array(10000).fill(0)},
  {array:Array(1)}
 ];
 for(const data of invalid)await assert.rejects(writeData(d,'nested/invalid.yaml',data));
 assert.deepEqual(await readdir(d),[]);
 await writeData(d,'state.yaml',{number:Number.MAX_SAFE_INTEGER,items:['plain',true,null]});
 const original=await readFile(join(d,'state.yaml'));
 for(const data of invalid)await assert.rejects(writeData(d,'state.yaml',data,{overwrite:true}));
 assert.deepEqual(await readFile(join(d,'state.yaml')),original);
 assert.deepEqual(await readdir(d),['state.yaml']);
});
test('writer preflights the actual canonical document through its reader format',async()=>{
 const d=await fixture();
 await writeData(d,'simple.json',true);
 assert.equal(await readData(d,'simple.json'),true);
 // The supported scalar syntax round-trips through the restricted YAML reader.
 await writeData(d,'simple.yaml',true);
 assert.equal(await readData(d,'simple.yaml'),true);
 // Serialized byte limits also apply even when the in-memory data shape is valid.
 await assert.rejects(writeData(d,'oversize.yaml',{text:'x'.repeat(1024*1024)}));
 assert.deepEqual((await readdir(d)).sort(),['simple.json','simple.yaml']);
 const data={unicode:'sample — café',integer:Number.MAX_SAFE_INTEGER,decimal:1.25};
 await writeData(d,'valid.yaml',data);
 assert.deepEqual(await readData(d,'valid.yaml'),data);
});
test('writer refuses non-data accessors and array metadata without invoking callbacks',async()=>{
 const d=await fixture();
 let called=false;
 const data={get value(){called=true;return 'synthetic';}};
 await assert.rejects(writeData(d,'accessor.yaml',data));
 assert.equal(called,false);
 const list=Object.assign([1,2],{note:'not sequence data'});
 await assert.rejects(writeData(d,'array.yaml',list));
 class CustomArray extends Array<number>{toJSON(){called=true;return [1];}}
 await assert.rejects(writeData(d,'custom-array.yaml',new CustomArray(1)));
 assert.equal(called,false);
 assert.deepEqual(await readdir(d),[]);
});
test('duplicate input keys fail closed in data reads',async()=>{
 const d=await fixture();
 await writeFile(join(d,'duplicate.json'),'{"task":"first","task":"second"}');
 await writeFile(join(d,'duplicate.yaml'),'task: first\ntask: second\n');
 await assert.rejects(readData(d,'duplicate.json'));
 await assert.rejects(readData(d,'duplicate.yaml'));
});
test('synthetic temporary-write and synchronization failures leave original file unchanged and no temporary file',async t=>{
 const d=await fixture();
 await writeData(d,'existing.yaml',{status:'before'});
 const before=await readFile(join(d,'existing.yaml'));
 // Obtain the ordinary handle prototype using our own isolated fixture.
 // Instrument it only inside this test process; no real filesystem errors are induced.
 const probe=await open(join(d,'probe'),'wx');
 const proto=Object.getPrototypeOf(probe);
 await probe.close();
 await unlink(join(d,'probe'));
 for(const method of ['writeFile','sync'] as const){
  const mock=t.mock.method(proto,method,async()=>{throw new Error('synthetic file operation failure');});
  try{
   await assert.rejects(writeData(d,'existing.yaml',{status:'after'},{overwrite:true}),/synthetic file operation failure/);
   await assert.rejects(writeData(d,'new.yaml',{status:'after'}),/synthetic file operation failure/);
  }finally{mock.mock.restore();}
  assert.deepEqual(await readFile(join(d,'existing.yaml')),before);
  assert.deepEqual(await readdir(d),['existing.yaml']);
 }
 await writeData(d,'new.yaml',{status:'valid'});
 assert.deepEqual(await readData(d,'new.yaml'),{status:'valid'});
});
