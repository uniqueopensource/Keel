import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, mkdtemp, access } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const [platform,arch]=process.argv.slice(2);
assert.equal(process.platform,platform);
assert.equal(process.arch,arch);
assert.equal(process.version,'v24.24.0');
const dir=dirname(fileURLToPath(import.meta.url));
const mcp=join(dir,'uniqueoss-keel-mcp-0.1.0.tgz');
const keel=join(dir,'uniqueoss-keel-0.1.0.tgz');
for(const [path,digest] of [[mcp,'e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875'],[keel,'bdc779b5d260f5bddcb20a41fd396c7b8b19c0c7b4e7a6ce0187646d2eaf2394']]){
 assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),digest);
}
const node=process.execPath;
const npm=process.platform==='win32'?resolve(dirname(node),'node_modules/npm/bin/npm-cli.js'):resolve(dirname(node),'../lib/node_modules/npm/bin/npm-cli.js');
await access(npm);
const work=await mkdtemp(join(process.env.RUNNER_TEMP||tmpdir(),'keel-mcp-qualify-'));
const fixtures=join(work,'fixtures');await mkdir(fixtures);
const env={...process.env,TMPDIR:fixtures,TMP:fixtures,TEMP:fixtures,npm_config_cache:join(work,'cache')};
await writeFile(join(work,'package.json'),JSON.stringify({name:'keel-mcp-native-qualify',private:true}),{flag:'wx'});
function invoke(args,opts={}){
 const r=spawnSync(node,args,{cwd:work,env:{...env,...opts.env},encoding:'utf8',timeout:120000});
 if(r.stdout)process.stdout.write(r.stdout);
 if(r.stderr)process.stderr.write(r.stderr);
 if(r.error)throw r.error;
 if(r.status!==0)throw new Error('Qualification subprocess failed');
}
invoke([npm,'--version']);
invoke([npm,'install','--offline','--ignore-scripts','--no-audit','--no-fund','--save-exact',mcp,keel]);
const mdir=join(work,'node_modules','@uniqueoss','keel-mcp');
const kdir=join(work,'node_modules','@uniqueoss','keel');
try{
 const mp=JSON.parse(await readFile(join(mdir,'package.json'),'utf8'));
 const kp=JSON.parse(await readFile(join(kdir,'package.json'),'utf8'));
 assert.equal(mp.name,'@uniqueoss/keel-mcp');assert.equal(mp.version,'0.1.0');
 assert.equal(mp.mcpName,'io.github.uniqueopensource/keel');assert.equal(kp.version,'0.1.0');
 assert.equal(Object.keys(mp.dependencies||{}).length,0);assert.equal(Object.keys(mp.scripts||{}).length,0);
 const shim=join(work,'node_modules','.bin',platform==='win32'?'keel-mcp.cmd':'keel-mcp');
 await access(shim);
 const entry=join(mdir,mp.bin['keel-mcp']);
 const fixture=join(kdir,kp.bin.keel);
 invoke(['--test',join(dir,'native-stdio.test.ts')],{env:{KEEL_SOURCE_CLI:fixture,KEEL_MCP_ENTRY:entry}});
 console.log('Native package entry point tested:',platform,arch,process.version);
}finally{
 invoke([npm,'uninstall','--offline','--ignore-scripts','--no-audit','--no-fund','@uniqueoss/keel-mcp','@uniqueoss/keel']);
 for(const p of [mdir,join(work,'node_modules','.bin',platform==='win32'?'keel-mcp.cmd':'keel-mcp')]){
  await assert.rejects(access(p),e=>e.code==='ENOENT');
 }
 console.log('Local package and shim removed');
}
