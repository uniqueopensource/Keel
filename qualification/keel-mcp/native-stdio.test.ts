import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, link, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const entry=process.env.KEEL_MCP_ENTRY??fileURLToPath(new URL('../src/mcp.ts',import.meta.url));
const cli=process.env.KEEL_SOURCE_CLI;
const msg=(id:number,method:string,params?:unknown)=>({jsonrpc:'2.0',id,method,...params===undefined?{}:{params}});
const init=()=>msg(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'stdio-test',version:'1'}});
const ready={jsonrpc:'2.0',method:'notifications/initialized'};
const call=(id:number,name:string,args:unknown={})=>msg(id,'tools/call',{name,arguments:args});
function invoke(root:string,requests:unknown[],opts:{raw?:string}={}){
 const input=opts.raw??requests.map(v=>JSON.stringify(v)).join('\n')+'\n';
 const proc=spawnSync(process.execPath,[entry,'--root',root],{encoding:'utf8',input,timeout:10000,maxBuffer:1024*1024});
 assert.equal(proc.error,undefined);
 const messages=proc.stdout.trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
 return {proc,messages};
}
const result=(m:any)=>JSON.parse(m.result.content[0].text);
async function fixture(t:any){
 const root=await realpath(await mkdtemp(join(tmpdir(),'keel-mcp-test-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 assert.ok(cli,'Set KEEL_SOURCE_CLI to the verified Keel source entry point');
 await writeFile(join(root,'package.json'),JSON.stringify({name:'keel-test',scripts:{test:'node example.js'},dependencies:{react:'^18.2.0'}}));
 await writeFile(join(root,'example.js'),'export const hello = 1;\n');
 const p=spawnSync(process.execPath,[cli!,'--root',root,'init'],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 return root;
}
test('actual Keel init documents pass summary and fixed metadata checks',async t=>{
 const root=await fixture(t);
 const {proc,messages}=invoke(root,[init(),ready,msg(2,'tools/list'),call(3,'keel_project_summary'),call(4,'keel_check_metadata'),msg(5,'ping')]);
 assert.equal(proc.status,0,proc.stderr);
 assert.equal(proc.stderr,'');
 assert.equal(messages.length,5);
 assert.equal(messages[0].result.protocolVersion,'2025-11-25');
 assert.equal(messages[0].result.serverInfo.version,'0.1.0');
 assert.deepEqual(messages[0].result.capabilities,{tools:{listChanged:false}});
 assert.deepEqual(messages[1].result.tools.map((x:any)=>x.name),['keel_project_summary','keel_check_metadata']);
 assert.equal(messages[1].result.tools.every((x:any)=>x.annotations.readOnlyHint),true);
 const data=result(messages[2]);
 assert.equal(data.architecture.moduleCount,1);
 assert.equal(data.architecture.dependencyCount,1);
 assert.ok(data.architecture.languages.includes('JavaScript'));
 assert.ok(data.architecture.frameworks.includes('React'));
 assert.ok(data.run.recordedPlans.includes('test'));
 assert.deepEqual(data.progress.taskCounts,{todo:0,doing:0,done:0,blocked:0});
 assert.equal(result(messages[3]).ok,true,JSON.stringify(result(messages[3])));
 assert.deepEqual(messages[4].result,{});
});
test('no free-form metadata, path, command argument, or identity is returned; source file stays unchanged',async t=>{
 const root=await fixture(t), path=join(root,'.keel','architecture.yaml');
 const a=JSON.parse(await readFile(path,'utf8'));const marker='PRIVATE_FIXTURE_MARKER';
 a.project.frameworks.push(marker);a.modules[0].path=marker;a.dependencies[0].name=marker;
 await writeFile(path,JSON.stringify(a));const before=await readFile(path,'utf8');
 const runPath=join(root,'.keel','run.yaml');const run=JSON.parse(await readFile(runPath,'utf8'));
 run.commands.test.argv=[marker];await writeFile(runPath,JSON.stringify(run));
 const {proc,messages}=invoke(root,[init(),ready,call(2,'keel_project_summary'),call(3,'keel_check_metadata')]);
 assert.equal(proc.status,0);
 assert.equal(proc.stdout.includes(marker),false);
 assert.equal(proc.stdout.includes(root),false);
 assert.equal(await readFile(path,'utf8'),before);
 assert.equal(result(messages[2]).ok,true);
});
test('invalid requests, unsupported methods and requests before handshake are not executed',async t=>{
 const root=await fixture(t);
 const {proc,messages}=invoke(root,[msg(0,'tools/list'),init(),msg(2,'tools/list'),ready,call(3,'keel_project_summary',{root:'/unused'}),call(4,'unknown'),msg(5,'resources/read'),msg(6,'tools/list')]);
 assert.equal(proc.status,0);
 assert.equal(messages[0].error.code,-32002);
 assert.equal(messages[2].error.code,-32002);
 assert.equal(messages[3].error.code,-32602);
 assert.equal(messages[4].error.code,-32602);
 assert.equal(messages[5].error.code,-32601);
 assert.equal(messages[6].result.tools.length,2);
});
test('missing or nonregular metadata is classified, not opened or returned',async t=>{
 const root=await fixture(t);
 const path=join(root,'.keel','architecture.yaml');
 const outside=join(root,'unrelated.json');await writeFile(outside,'{"marker":"OUTSIDE_FIXTURE"}');
 await rm(path);
 let linked=false;
 try{await symlink(outside,path);linked=true;}catch(e){if(process.platform!=='win32'||(e as NodeJS.ErrnoException).code!=='EPERM')throw e;t.diagnostic('Windows file symlink privilege unavailable; hardlink and junction tests still run.');}
 if(linked){const probe=invoke(root,[init(),ready,call(2,'keel_check_metadata')]);assert.equal(result(probe.messages[1]).documents.architecture,'invalid');assert.equal(probe.proc.stdout.includes('OUTSIDE_FIXTURE'),false);await rm(path);}
 await link(outside,path);
 let res=invoke(root,[init(),ready,call(2,'keel_project_summary')]);
 assert.equal(result(res.messages[1]).architecture.status,'invalid');
 await rm(path);
 res=invoke(root,[init(),ready,call(2,'keel_check_metadata')]);
 assert.equal(result(res.messages[1]).documents.architecture,'missing');
});
test('rejects malformed or oversized data and protocol input without raw echo',async t=>{
 const root=await fixture(t);
 const file=join(root,'.keel','progress.yaml');await writeFile(file,'not: [complete');
 let res=invoke(root,[init(),ready,call(2,'keel_project_summary')]);
 assert.equal(result(res.messages[1]).progress.status,'invalid');
 await writeFile(file,' '.repeat(1024*1024+1));
 res=invoke(root,[init(),ready,call(2,'keel_project_summary')]);
 assert.equal(result(res.messages[1]).progress.status,'invalid');
 res=invoke(root,[],{raw:'{\n'+JSON.stringify(msg(1,'ping'))+'\n'});
 assert.equal(res.messages[0].error.code,-32700);
 assert.deepEqual(res.messages[1].result,{});
 res=invoke(root,[],{raw:'x'.repeat(65537)+'\n'});
 assert.equal(res.proc.status,1);
 assert.equal(res.proc.stdout,'');
});
test('requires an explicitly fixed, existing project root and genuine metadata directory',async t=>{
 const root=await fixture(t);
 for(const args of [[],['--root','.'],['--root',join(root,'missing')]]){
  const p=spawnSync(process.execPath,[entry,...args],{encoding:'utf8',input:'',timeout:10000});
  assert.equal(p.status,1);
  assert.equal(p.stdout,'');
 }
 const linked=join(root,'linked');await symlink(root,linked,process.platform==='win32'?'junction':'dir');
 const p=spawnSync(process.execPath,[entry,'--root',linked],{encoding:'utf8',input:'',timeout:10000});
 assert.equal(p.status,1);
});
