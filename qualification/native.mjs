// Private hosted qualification harness. Own-source/synthetic local inputs only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, link, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const SHA=/^[a-f0-9]{64}$/;
const platformSet=new Set(['linux','darwin','win32']);
const archSet=new Set(['x64','arm64']);
const runtimeSet=new Set(['24.24.0','22.24.0','20.20.0']);
const limit=16*1024*1024;
function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function run(args,options={}){
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,...options});
  if(r.error)throw new Error('Own-source subprocess failed or timed out: '+r.error.message);
  if(r.signal)throw new Error('Own-source subprocess terminated: '+r.signal);
  return r;
}
function runtime(platform,arch,version){
  assert.ok(platformSet.has(platform)&&archSet.has(arch)&&runtimeSet.has(version),'Unsupported matrix identity');
  assert.equal(process.platform,platform,'Actual OS differs from expected OS');
  assert.equal(process.arch,arch,'Actual Node process architecture differs from native runner target');
  assert.equal(process.versions.node,version,'Unexpected Node binary version');
}
async function summary(kind,result,details){
  const row=JSON.stringify({kind,result,os:process.platform,arch:process.arch,node:process.versions.node,...details});
  console.log('KEEL_QUALIFICATION '+row);
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,'\n- `'+row.replaceAll('`','')+'`\n','utf8');
}
async function tempFixture(fn){
  const parent=resolve(tmpdir());const folder=await mkdtemp(join(parent,'keel-qualification-'));
  try{return await fn(folder);}finally{
    const absolute=resolve(folder);
    assert.ok(absolute.startsWith(parent+sep)&&basename(absolute).startsWith('keel-qualification-')&&absolute!==parent);
    await rm(absolute,{recursive:true,force:true});
  }
}
async function nativeLinks(){
  return tempFixture(async f=>{
    const source=join(f,'source');await mkdir(source);
    const file=join(source,'sample.txt');await writeFile(file,'fictional fixture');
    const result={fileSymlink:false,directorySymlink:false,hardlink:false,windowsJunction:process.platform==='win32'?false:'not-applicable',errors:[]};
    const probe=async(name,action,verify)=>{
      try{await action();assert.ok(await verify());result[name]=true;}
      catch(e){result.errors.push({probe:name,code:e?.code??'CHECK_FAILED'});}
    };
    await probe('fileSymlink',()=>symlink(file,join(f,'file-link'),'file'),async()=>(await lstat(join(f,'file-link'))).isSymbolicLink());
    await probe('directorySymlink',()=>symlink(source,join(f,'dir-link'),'dir'),async()=>(await lstat(join(f,'dir-link'))).isSymbolicLink());
    await probe('hardlink',()=>link(file,join(f,'hard-link')),async()=>(await lstat(join(f,'hard-link'))).nlink===2);
    if(process.platform==='win32')await probe('windowsJunction',()=>symlink(source,join(f,'junction'),'junction'),async()=>(await lstat(join(f,'junction'))).isSymbolicLink());
    return result;
  });
}
function counts(tap,key){
  const m=Array.from(tap.matchAll(new RegExp('^# '+key+' (\\d+)\\s*$','gm')));
  return m.length===1?Number(m[0][1]):-1;
}
async function sourceCheck(){
  const probes=await nativeLinks();const native=probes.errors.length===0;
  // Don't skip whole test suites or modify the host to circumvent permissions.
  await summary('native-link-probe',native?'PASS':'INCOMPLETE',probes);
  const testDir=join(root,'tests');
  const files=(await readdir(testDir,{withFileTypes:true})).filter(x=>x.isFile()&&/^[a-z][a-z0-9-]*\.test\.ts$/.test(x.name)).map(x=>join(testDir,x.name)).sort();
  assert.ok(files.length>=10,'Unexpectedly incomplete source suite');
  const r=run(['--test','--test-reporter=tap',...files]);
  console.log(r.stdout);if(r.stderr)console.error(r.stderr);
  const report=Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(k=>[k,counts(r.stdout,k)]));
  const complete=r.status===0&&report.tests>0&&report.tests===report.pass&&report.fail===0&&report.cancelled===0&&report.skipped===0&&report.todo===0&&native;
  await summary('source-suite',complete?'PASS':'INCOMPLETE_OR_FAILED',{testFiles:files.length,...report,status:r.status});
  assert.ok(complete,'Native source qualification incomplete or failed');
}
function archivePath(){
  // Hosted VM is ephemeral; standalone callers must supply RUNNER_TEMP explicitly.
  assert.ok(process.env.RUNNER_TEMP,'Set RUNNER_TEMP to a fresh qualification directory');
  return join(resolve(process.env.RUNNER_TEMP),'keel-qualification.tar.gz');
}
async function buildCheck(){
  const path=archivePath();
  const r=run([join(root,'packaging','build.mjs'),'--output',path]);
  console.log(r.stdout);if(r.stderr)console.error(r.stderr);assert.equal(r.status,0);
  const bytes=await readFile(path);assert.ok(bytes.length>0&&bytes.length<limit);
  const hash=sha(bytes);assert.equal(JSON.parse(r.stdout).sha256,hash);
  // Verify deterministic repeat through the actual build entry.
  const second=path+'.repeat.tar.gz';const rr=run([join(root,'packaging','build.mjs'),'--output',second]);
  assert.equal(rr.status,0);assert.deepEqual(await readFile(second),bytes);
  await writeFile(path+'.sha256',hash+'\n',{flag:'wx',mode:0o600});
  await summary('portable-build','PASS',{sha256:hash,bytes:bytes.length});
}
function field(h,offset,len){return h.subarray(offset,offset+len).toString('utf8').split('\0')[0].trim();}
async function unpack(bytes,target){
  assert.ok(bytes.length<limit);
  const tar=gunzipSync(bytes,{maxOutputLength:limit});
  assert.equal(tar.length%512,0);
  let at=0;const files=new Set();
  while(at+512<=tar.length){
    const h=tar.subarray(at,at+512);if(h.every(x=>x===0))break;
    const name=field(h,0,100),size=parseInt(field(h,124,12),8),mode=parseInt(field(h,100,8),8),cs=parseInt(field(h,148,8),8);
    const c=Buffer.from(h);c.fill(32,148,156);assert.equal(c.reduce((sum,b)=>sum+b,0),cs);
    assert.equal(field(h,257,6),'ustar');assert.equal(field(h,156,1),'0');
    assert.ok(/^Keel\/[a-zA-Z0-9_./-]+$/.test(name)&&name.split('/').every(s=>s&&s!=='.'&&s!=='..'));
    assert.ok(!files.has(name));files.add(name);
    assert.ok(Number.isSafeInteger(size)&&size>=0&&at+512+size<=tar.length);
    assert.ok(mode===0o644||mode===0o755);
    const dest=join(target,...name.split('/'));assert.ok(resolve(dest).startsWith(resolve(target)+sep));
    await mkdir(dirname(dest),{recursive:true});await writeFile(dest,tar.subarray(at+512,at+512+size),{flag:'wx',mode});
    at+=512+Math.ceil(size/512)*512;
  }
  assert.ok(files.has('Keel/bin/keel.mjs')&&files.has('Keel/src/safeio.mjs')&&files.has('Keel/templates/catalog.json'));
  assert.ok(tar.subarray(at).length>=1024&&tar.subarray(at).every(b=>b===0));
  return files.size;
}
async function portableCheck(){
  const archive=archivePath();const bytes=await readFile(archive);
  const expected=(await readFile(archive+'.sha256','utf8')).trim();
  assert.ok(SHA.test(expected));assert.equal(sha(bytes),expected);
  await tempFixture(async f=>{
    const unpacked=join(f,'extracted bundle');const count=await unpack(bytes,unpacked);
    const entry=join(unpacked,'Keel','bin','keel.mjs');
    const cli=(project,args,status=0)=>{
      const out=run([entry,'--root',project,...args],{cwd:f});
      assert.equal(out.status,status,'Unexpected CLI status for synthetic '+args[0]+': '+out.stderr);
      return out.stdout;
    };
    const project=join(f,'synthetic project');await mkdir(project);
    await writeFile(join(project,'main.py'),'print("synthetic")\n');
    assert.match(cli(project,['--help']),/Keel/);
    cli(project,['--json','init']);
    assert.equal(JSON.parse(cli(project,['--json','verify'])).ok,true);
    await writeFile(join(project,'extra.py'),'print("synthetic drift")\n');
    cli(project,['verify'],1);cli(project,['update']);cli(project,['verify']);
    cli(project,['memory','log','Synthetic portable check']);
    assert.match(cli(project,['memory','show']),/Synthetic portable check/);
    const fresh=join(f,'synthetic starter');await mkdir(fresh);
    cli(fresh,['init','--template','cli','--yes']);cli(fresh,['verify']);cli(fresh,['hub','list']);
    // Exercise the compiled file-system guard against temporary synthetic links,
    // independently of any per-test skip in the source suite.
    const probes=await nativeLinks();await summary('portable-link-probe',probes.errors.length?'INCOMPLETE':'PASS',probes);
    assert.deepEqual(probes.errors,[],'Native link creation unavailable: cannot certify link handling');
    const io=await import(pathToFileURL(join(unpacked,'Keel','src','safeio.mjs')).href);
    const outside=join(f,'outside fixture');const selected=join(f,'selected fixture');
    await mkdir(outside);await mkdir(selected);
    const fixture=join(outside,'text.txt');await writeFile(fixture,'synthetic sentinel');
    await symlink(fixture,join(selected,'file-link.txt'),'file');
    await symlink(outside,join(selected,'directory-link'),'dir');
    await link(fixture,join(selected,'hardlink.txt'));
    await assert.rejects(io.readText(selected,'file-link.txt'));
    await assert.rejects(io.writeText(selected,'file-link.txt','not-written',{overwrite:true}));
    await assert.rejects(io.readText(selected,'directory-link/text.txt'));
    await assert.rejects(io.writeText(selected,'directory-link/new.txt','not-written'));
    await assert.rejects(io.readText(selected,'hardlink.txt'));
    await assert.rejects(io.writeText(selected,'hardlink.txt','not-written',{overwrite:true}));
    if(process.platform==='win32'){
      await symlink(outside,join(selected,'junction'),'junction');
      await assert.rejects(io.readText(selected,'junction/text.txt'));
    }
    assert.equal(await readFile(fixture,'utf8'),'synthetic sentinel');
    await summary('portable-cli-and-boundaries','PASS',{sha256:expected,archiveEntries:count,externalFixtureUnchanged:true});
  });
}
try{
  const [kind,platform,arch,version,...extra]=process.argv.slice(2);
  assert.ok(extra.length===0&&['source','build','portable'].includes(kind),'Usage: native.mjs source|build|portable platform arch version');
  runtime(platform,arch,version);
  if(kind==='source'||kind==='build')assert.equal(version,'24.24.0','Source compiler requires pinned Node24');
  if(kind==='source')await sourceCheck();else if(kind==='build')await buildCheck();else await portableCheck();
}catch(e){
  await summary('qualification-error','FAILED',{reason:e?.message??'Unknown error'});
  process.exitCode=1;
}
