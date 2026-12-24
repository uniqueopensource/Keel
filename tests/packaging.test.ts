import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildPortableArchive } from '../packaging/build.mjs';
const exec=promisify(execFile);
const root=await mkdtemp(join(tmpdir(),'keel-portable-test-'));
function text(h:Buffer,offset:number,size:number){return h.subarray(offset,offset+size).toString('utf8').split('\0')[0].trim();}
function parse(bytes:Buffer){
  const tar=gunzipSync(bytes);const entries:{name:string;bytes:Buffer;mode:number}[]=[];let at=0;
  const names=new Set<string>();
  while(at+512<=tar.length){
    const h=tar.subarray(at,at+512);if(h.every(b=>b===0))break;
    const name=text(h,0,100),mode=parseInt(text(h,100,8),8),size=parseInt(text(h,124,12),8);
    const checksum=parseInt(text(h,148,8),8);const c=Buffer.from(h);c.fill(32,148,156);
    assert.equal(c.reduce((a,b)=>a+b,0),checksum);
    assert.equal(text(h,257,6),'ustar');assert.equal(text(h,156,1),'0');
    assert.equal(parseInt(text(h,136,12),8),0);assert.equal(parseInt(text(h,108,8),8),0);assert.equal(parseInt(text(h,116,8),8),0);
    assert.ok(/^Keel\/[\w./-]+$/.test(name));assert.ok(!name.split('/').includes('..'));assert.ok(!names.has(name));names.add(name);
    assert.ok(Number.isSafeInteger(size)&&size>=0&&at+512+size<=tar.length);
    entries.push({name,bytes:tar.subarray(at+512,at+512+size),mode});
    at+=512+Math.ceil(size/512)*512;
  }
  assert.ok(entries.length>0);assert.ok(tar.subarray(at).every(b=>b===0));return entries;
}
async function extract(bytes:Buffer,target:string){
  const entries=parse(bytes);
  for(const entry of entries){
    const p=join(target,...entry.name.split('/'));
    await mkdir(dirname(p),{recursive:true});await writeFile(p,entry.bytes,{flag:'wx',mode:entry.mode});
  }
  return entries;
}
async function cli(entry:string,cwd:string,...args:string[]){
  try{const r=await exec(process.execPath,[entry,...args],{cwd,timeout:15_000});
    return {code:0,stdout:r.stdout};
  }catch(e:any){return {code:e.code,stdout:e.stdout,stderr:e.stderr};}
}
test('portable archive is deterministic and refuses overwrites',async()=>{
  const a=join(root,'Keel-a.tar.gz'),b=join(root,'Keel-b.tar.gz');
  const ra=await buildPortableArchive(a),rb=await buildPortableArchive(b);
  const bytes=await readFile(a);assert.deepEqual(bytes,await readFile(b));assert.equal(ra.sha256,rb.sha256);
  assert.equal(bytes.readUInt32LE(4),0); // gzip mtime
  const entries=parse(bytes);assert.deepEqual(entries.map(e=>e.name),entries.map(e=>e.name).sort());
  assert.ok(entries.some(e=>e.name==='Keel/bin/keel.mjs'&&e.mode===0o755));
  assert.ok(entries.some(e=>e.name==='Keel/templates/catalog.json'));
  assert.ok(entries.every(e=>!e.name.endsWith('.ts')&&!e.name.includes('/.git/')));
  await assert.rejects(buildPortableArchive(a),{code:'EEXIST'});assert.deepEqual(bytes,await readFile(a));
});
test('compiled portable CLI works from clean extraction, no npm install or source tree',async()=>{
  const archive=join(root,'compiled.tar.gz');await buildPortableArchive(archive);
  const extracted=join(root,'unpacked folder');await extract(await readFile(archive),extracted);
  const entry=join(extracted,'Keel','bin','keel.mjs');
  assert.equal((await cli(entry,root,'--help')).code,0);
  const project=join(root,'synthetic project');await mkdir(project);await writeFile(join(project,'main.py'),'print("fixture")\n');
  const init=await cli(entry,root,'--root',project,'--json','init');assert.equal(init.code,0);
  const verify=await cli(entry,root,'--root',project,'--json','verify');assert.equal(verify.code,0);assert.equal(JSON.parse(verify.stdout).ok,true);
  await writeFile(join(project,'new.py'),'print("fixture2")\n');assert.equal((await cli(entry,root,'--root',project,'verify')).code,1);
  assert.equal((await cli(entry,root,'--root',project,'update')).code,0);
  assert.equal((await cli(entry,root,'--root',project,'verify')).code,0);
  const starter=join(root,'starter');await mkdir(starter);
  assert.equal((await cli(entry,root,'--root',starter,'init','--template','cli','--yes')).code,0);
  assert.equal((await cli(entry,root,'--root',starter,'verify')).code,0);
  assert.equal((await cli(entry,root,'--root',starter,'hub','list')).code,0);
  if(process.platform!=='win32'){
    assert.ok(((await stat(entry)).mode&0o111)>0);
    const direct=await exec(entry,['--help'],{cwd:root,timeout:10_000});assert.match(direct.stdout,/Keel/);
  }
});
