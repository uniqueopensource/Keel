'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {tmpdir}=require('node:os');
const crypto=require('node:crypto');
const {stage}=require('./prepare-host.cjs');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
test('qualifier creates only a private staged identity and preserves exact extension source',async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),'keel-stage-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source=path.resolve(__dirname,'../../integrations/vscode');
  const original=await fs.readFile(path.join(source,'manifest.template.json'));
  const result=await stage(root,'0.0.0-qualification.0');
  const manifest=JSON.parse(await fs.readFile(path.join(result.extension,'package.json'),'utf8'));
  assert.equal(manifest.private,true);
  assert.equal(manifest.version,'0.0.0-qualification.0');
  assert.equal(manifest.publisher,'keel-local-qualification');
  assert.deepEqual(original,await fs.readFile(path.join(source,'manifest.template.json')));
  assert.equal(JSON.parse(original).version,undefined);
  for(const [name,sha]of Object.entries(result.sourceFilesSha256)){
    assert.equal(hash(await fs.readFile(path.join(source,name))),sha);
    assert.equal(hash(await fs.readFile(path.join(result.extension,name))),sha);
  }
  for(const [name,sha]of Object.entries(result.fixtureFilesSha256))assert.equal(hash(await fs.readFile(path.join(result.fixture,name))),sha);
  assert(result.launchArguments.includes('--disable-extensions'));
  assert(result.launchArguments.includes('--disable-telemetry'));
  assert(result.launchArguments.some(arg=>arg.startsWith('--extensionDevelopmentPath=')));
  assert(result.launchArguments.some(arg=>arg.startsWith('--extensionTestsPath=')));
  assert(!result.launchArguments.some(arg=>/no-sandbox|disable-web-security|disable-workspace-trust/.test(arg)));
  await assert.rejects(fs.stat(path.join(result.stage,'host-evidence.json')),{code:'ENOENT'});
});
test('invalid stage parent and non-qualification identity fail without staging',async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),'keel-stage-invalid-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await assert.rejects(stage(root,'1.0.0'),/test-only/);
  await assert.rejects(stage(root,''),/test-only/);
  await assert.rejects(stage('relative','0.0.0-qualification.0'),/absolute existing local/);
  await assert.rejects(stage(path.join(root,'missing'),'0.0.0-qualification.0'),{code:'ENOENT'});
  assert.deepEqual(await fs.readdir(root),[]);
});
