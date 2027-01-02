import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp,writeFile,readFile,access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
const exec=promisify(execFile);const cli=fileURLToPath(new URL('../src/cli.ts',import.meta.url));
async function fixture(){return mkdtemp(join(tmpdir(),'keel-cli-'));}
async function invoke(...args:string[]){try {const r=await exec(process.execPath,[cli,...args],{timeout:10000});return {code:0,stdout:r.stdout,stderr:r.stderr};}catch(e:any){return {code:e.code,stdout:e.stdout??'',stderr:e.stderr??''};}}
function call(root:string,...args:string[]){return invoke('--root',root,'--json',...args);}
test('CLI --version prints a single version without requiring a project',async()=>{
  const version=await invoke('--version');
  assert.equal(version.code,0);
  assert.match(version.stdout,/^\d+\.\d+\.\d+\n$/);
  assert.equal(version.stderr,'');
  const missing=join(await fixture(),'missing');
  assert.deepEqual(await call(missing,'--quiet','--version'),version);
});
test('actual CLI init, verify, and observed file drift',async()=>{const root=await fixture();await writeFile(join(root,'main.py'),'print("hello")\n');assert.equal((await call(root,'init')).code,0);const result=await call(root,'verify');assert.equal(result.code,0);assert.equal(JSON.parse(result.stdout).ok,true);await writeFile(join(root,'new.py'),'print("new")\n');assert.equal((await call(root,'verify')).code,1);assert.equal((await call(root,'update')).code,0);assert.equal((await call(root,'verify')).code,0);});
test('CLI end-to-end build plan, memory, eval, and no program execution',async()=>{const root=await fixture();await writeFile(join(root,'package.json'),JSON.stringify({name:'example',scripts:{test:'node -e "require(\"node:fs\").writeFileSync(\"should-not-exist\",\"x\")"'}}));assert.equal((await call(root,'init')).code,0);const plan=await call(root,'test');assert.equal(plan.code,0);assert.equal(JSON.parse(plan.stdout).executed,false);await assert.rejects(access(join(root,'should-not-exist')));assert.equal((await call(root,'memory','log','Local synthetic test')).code,0);assert.match((await call(root,'memory','show')).stdout,/Local synthetic test/);assert.equal((await call(root,'eval','record','--target','fixture','--method','review','--input','demo','--expected','pass','--result','pass')).code,0);assert.match((await call(root,'eval','report')).stdout,/pass/);});
test('template creates a verifiable local starter and never overwrites it',async()=>{const root=await fixture();assert.equal((await call(root,'init','--template','cli','--yes')).code,0);assert.equal((await call(root,'verify')).code,0);const readme=await readFile(join(root,'.keel','README.md'),'utf8');assert.match(readme,/specification/);assert.equal((await call(root,'init','--template','cli','--yes')).code,1);assert.match((await call(root,'hub','list')).stdout,/template/);assert.equal((await call(root,'not-a-command')).code,2);});
test('actual CLI reads limited block YAML for state, reports valid progress and rejects malformed JSON manifests',async()=>{const root=await fixture();await writeFile(join(root,'main.py'),'print(1)');assert.equal((await call(root,'init')).code,0);await writeFile(join(root,'.keel','state.yaml'),'schema_version: 1\nstatus: review\nsummary: Human review pending\nbuilt: []\npending: [tests]\nblocked: []\n');const state=await call(root,'state','show');assert.equal(state.code,0);assert.equal(JSON.parse(state.stdout).state.status,'review');assert.equal((await call(root,'verify')).code,0);await writeFile(join(root,'package.json'),'name: invalid\n');assert.equal((await call(root,'verify')).code,1);});
test('a close command typo suggests only the known command and keeps usage exit status',async()=>{
  for(const [typo,expected] of [['verfy','verify'],['verfiy','verify'],['memroy','memory']]){
    const result=await invoke(typo);
    assert.equal(result.code,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,new RegExp('Did you mean "'+expected+'"\\?'));
    assert.ok(!result.stderr.includes(typo));
  }
});
test('unrelated and unsafe unknown commands retain a generic error without echoing input',async()=>{
  for(const unknown of ['unrelated-command','verfy\u001b[31m','verfy\n','verfy\u007f','x'.repeat(200)]){
    const result=await invoke(unknown);
    assert.equal(result.code,2);
    assert.equal(result.stdout,'');
    assert.equal(result.stderr,'Unknown or unavailable command. Use --help.\n');
  }
});
test('dependency records do not depend on the machine language',async()=>{
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({name:'locale-fixture',dependencies:{chalk:'5.0.0',commander:'12.0.0',dotenv:'16.0.0',express:'5.0.0'}}));
  const czech={...process.env,LC_ALL:'cs_CZ.UTF-8',LANG:'cs_CZ.UTF-8'};
  const english={...process.env,LC_ALL:'en_US.UTF-8',LANG:'en_US.UTF-8'};
  const init=await exec(process.execPath,[cli,'--root',root,'--json','init'],{timeout:10000,env:czech});
  assert.equal(JSON.parse(init.stdout).ok,true);
  const verify=await exec(process.execPath,[cli,'--root',root,'--json','verify'],{timeout:10000,env:english});
  assert.equal(JSON.parse(verify.stdout).ok,true);
});
