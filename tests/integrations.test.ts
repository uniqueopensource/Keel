import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, link, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { inspectMetadata, renderSummary } = require('../integrations/vscode/inspector.cjs');
const { activateWithApi } = require('../integrations/vscode/extension.cjs');
const manifest = require('../integrations/vscode/manifest.template.json');
const canary = 'SYNTHETIC_PRIVATE_CANARY_DO_NOT_DISPLAY';
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'keel-inspector-'));
  const keel = join(root, '.keel'); await mkdir(keel);
  const write = async (name:string, data:unknown) => writeFile(join(keel,name),JSON.stringify({schema_version:1,...data as object}));
  await write('config.yaml', {format:'json-compatible-yaml',extra:canary});
  await write('architecture.yaml',{project:{languages:['Python','Go',canary],frameworks:[canary]},modules:[{path:canary}],dependencies:[{name:canary}],observation:{complete:true}});
  await write('run.yaml',{commands:{install:{command:canary},test:{command:canary}},environment:{required:[canary],values:{secret:canary}}});
  await write('state.yaml',{status:'blocked',summary:canary,built:[canary],pending:[canary],blocked:[]});
  await write('progress.yaml',{tasks:[{status:'done',title:canary},{status:'todo',title:canary},{status:canary}]});
  await writeFile(join(keel,'AGENTS.md'),canary);
  await mkdir(join(keel,'memory')); await writeFile(join(keel,'memory','untrusted.yaml'),canary);
  return {root,keel,write};
}

test('only an explicit command activation is declared; no publication version assigned',()=>{
  assert.deepEqual(manifest.activationEvents,['onCommand:keel.inspectMetadata']);
  assert.equal(manifest.version,undefined);
  assert.deepEqual(manifest.contributes.commands.map((c:{command:string})=>c.command),['keel.inspectMetadata']);
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported,false);
  assert.equal(manifest.capabilities.virtualWorkspaces.supported,false);
});
test('metadata output contains known labels, counts, fixed enum statuses only',async t=>{
  const {root,keel}=await fixture();t.after(()=>rm(root,{recursive:true,force:true}));
  const summary=await inspectMetadata(keel);
  assert.deepEqual(summary.architecture,{languages:['Python','Go'],modules:1,dependencies:1,observationComplete:true});
  assert.deepEqual(summary.run,{documentedCommands:2,environmentNames:1});
  assert.deepEqual(summary.progress,{todo:1,doing:0,done:1,blocked:0,other:1});
  assert.equal(summary.state.status,'blocked');
  assert(!JSON.stringify(summary).includes(canary));
  assert(!renderSummary(summary).includes(canary));
  assert.match(renderSummary(summary),/No commands executed/);
});
test('the command callback selects exactly one local .keel directory and leaves fixture unchanged',async t=>{
  const {root,keel}=await fixture();t.after(()=>rm(root,{recursive:true,force:true}));
  const entries=await readdir(keel,{withFileTypes:true});
  const before=await Promise.all(entries.filter(x=>x.isFile()).map(x=>readFile(join(keel,x.name))));
  let callback:()=>Promise<void>=async()=>{throw new Error('No callback');};
  let output='';let chooserCalls=0;let channels=0;let warnings=0;let errors=0;
  let choice:unknown=[{scheme:'file',fsPath:keel}];
  const context={subscriptions:[] as unknown[]};
  const vscode={commands:{registerCommand:(name:string,handler:()=>Promise<void>)=>{assert.equal(name,'keel.inspectMetadata');callback=handler;return {dispose(){}};}},window:{
    showOpenDialog:async (opts:object)=>{chooserCalls++;assert.deepEqual(opts,{canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Inspect local .keel directory'});return choice;},
    createOutputChannel:()=>{channels++;return {appendLine:(line:string)=>{output+=line},show:()=>{},dispose:()=>{}};},
    showWarningMessage:()=>{warnings++;},showErrorMessage:()=>{errors++;}
  }};
  activateWithApi(vscode,context);
  assert.equal(chooserCalls,0);assert.equal(channels,0);
  choice=undefined;await callback();assert.equal(channels,0);
  choice=[{scheme:'vscode-remote',fsPath:keel}];await callback();assert.equal(warnings,1);assert.equal(channels,0);
  choice=[{scheme:'file',fsPath:keel}];await callback();
  assert.equal(errors,0);assert.equal(channels,1);assert.match(output,/Keel local metadata overview/);assert(!output.includes(canary));
  const after=await Promise.all(entries.filter(x=>x.isFile()).map(x=>readFile(join(keel,x.name))));
  assert.deepEqual(after,before);
  assert.deepEqual((await readdir(keel)).sort(),entries.map(x=>x.name).sort());
});
test('missing optional records are acknowledged, not silently treated as verified',async t=>{
  const root=await mkdtemp(join(tmpdir(),'keel-inspector-empty-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const keel=join(root,'.keel');await mkdir(keel);
  await assert.rejects(inspectMetadata(keel),/missing config/);
  await writeFile(join(keel,'config.yaml'),'{"schema_version":1}');
  const summary=await inspectMetadata(keel);assert.equal(summary.architecture,null);assert.match(renderSummary(summary),/Architecture metadata unavailable/);
  await assert.rejects(inspectMetadata(root),/explicit local/);
});
test('invalid schema, malformed JSON and oversized data fail without echoing raw input',async t=>{
  const {root,keel}=await fixture();t.after(()=>rm(root,{recursive:true,force:true}));
  for(const [text,pattern] of [['{"schema_version":99}',/Unsupported metadata schema/],[canary,/Invalid JSON-compatible/],['x'.repeat(1024*1024+1),/bounded ordinary/]] as const) {
    await writeFile(join(keel,'config.yaml'),text);
    await assert.rejects(inspectMetadata(keel),(e:unknown)=> e instanceof Error && pattern.test(e.message) && !e.message.includes(canary));
  }
});
test('symlinked metadata folder, symlinked file and hardlink are rejected',async t=>{
  const sibling=await mkdtemp(join(tmpdir(),'keel-inspector-link-'));t.after(()=>rm(sibling,{recursive:true,force:true}));
  const {root,keel}=await fixture();t.after(()=>rm(root,{recursive:true,force:true}));
  const config=join(keel,'config.yaml');
  await symlink(keel,join(sibling,'.keel'),'dir');
  await assert.rejects(inspectMetadata(join(sibling,'.keel')),/symbolic link/);
  await rm(config);const unrelated=join(sibling,'other.yaml');await writeFile(unrelated,'{"schema_version":1}');
  await symlink(unrelated,config);await assert.rejects(inspectMetadata(keel),/without links/);
  await rm(config);await link(unrelated,config);await assert.rejects(inspectMetadata(keel),/without links/);
});
test('inactive CI sample has manual trigger, read-only permissions and fixed local verification',async()=>{
  const text=await readFile(new URL('../integrations/ci/verify-example.yml',import.meta.url),'utf8');
  assert.match(text,/workflow_dispatch:/);
  assert.match(text,/contents: read/);
  assert.match(text,/persist-credentials: false/);
  assert.match(text,/actions\/checkout@REVIEWED_CHECKOUT_COMMIT/);
  assert.match(text,/sh integrations\/ci\/verify-local\.sh/);
  assert.doesNotMatch(text,/pull_request_target|contents: write|id-token: write|secrets\./);
});
