'use strict';
// Offline staging only; does not resolve, install, or launch any editor.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const source = path.resolve(__dirname, '../../integrations/vscode');
const payload = ['extension.cjs', 'inspector.cjs', 'LICENSE'];
const canary = 'SYNTHETIC_PRIVATE_CANARY_DO_NOT_DISPLAY';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function ordinaryBytes(file) {
  const st = await fs.lstat(file);
  if (!st.isFile() || st.isSymbolicLink() || st.size > 1024 * 1024) throw new Error('Expected a bounded ordinary source file.');
  return fs.readFile(file);
}
async function stage(parent, testVersion) {
  if (typeof parent !== 'string' || !path.isAbsolute(parent)) throw new Error('Select an absolute existing local staging parent.');
  const parentStat = await fs.lstat(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) throw new Error('Staging parent must be a plain directory.');
  // This string is a temporary private fixture identity, never a release version.
  // Require an explicit supplied value; there is no default or source rewrite.
  if (!/^0\.0\.0-qualification\.(?:0|[1-9][0-9]{0,5})$/.test(testVersion)) throw new Error('Provide a test-only 0.0.0-qualification.N manifest identity.');
  const raw = await ordinaryBytes(path.join(source,'manifest.template.json'));
  const manifest = JSON.parse(raw.toString('utf8'));
  if (manifest.name !== 'keel-reference-inspector' || manifest.private !== true || manifest.version !== undefined || manifest.publisher !== undefined || manifest.main !== './extension.cjs') throw new Error('Expected the unpublished source manifest template.');
  const bytes = await Promise.all(payload.map(file => ordinaryBytes(path.join(source,file))));
  const runner = await ordinaryBytes(path.join(__dirname,'host-tests.cjs'));
  const dir = await fs.mkdtemp(path.join(await fs.realpath(parent),'keel-editor-qualification-'));
  const extension = path.join(dir,'extension');
  const fixture = path.join(dir,'fixture','.keel');
  const profile = path.join(dir,'profile');
  const extensions = path.join(dir,'extensions');
  for (const child of [extension, fixture, profile, extensions]) await fs.mkdir(child,{recursive:true,mode:0o700});
  const exact = {};
  for (let i=0;i<payload.length;i++) {
    await fs.writeFile(path.join(extension,payload[i]),bytes[i],{flag:'wx',mode:0o600});
    exact[payload[i]] = hash(bytes[i]);
  }
  const stagedManifest=JSON.stringify({...manifest,publisher:'keel-local-qualification',version:testVersion},null,2)+'\n';
  await fs.writeFile(path.join(extension,'package.json'),stagedManifest,{flag:'wx',mode:0o600});
  await fs.writeFile(path.join(extension,'host-tests.cjs'),runner,{flag:'wx',mode:0o600});
  const docs = {
    'config.yaml': {format:'json-compatible-yaml'},
    'architecture.yaml': {project:{languages:['Python','Go',canary]},modules:[{path:canary}],dependencies:[{name:canary}],observation:{complete:true}},
    'run.yaml': {commands:{test:{command:canary}},environment:{required:[canary],values:{secret:canary}}},
    'state.yaml': {status:'blocked',built:[canary],pending:[],blocked:[],summary:canary},
    'progress.yaml': {tasks:[{status:'done',title:canary},{status:'blocked',title:canary},{status:canary,title:canary}]}
  };
  const fixtureHashes = {};
  for (const [file, data] of Object.entries(docs)) {
    const content = JSON.stringify({schema_version:1,...data},null,2)+'\n';
    await fs.writeFile(path.join(fixture,file),content,{flag:'wx',mode:0o600});
    fixtureHashes[file] = hash(content);
  }
  // Inputs that must not be read or rendered; not real secrets.
  await fs.writeFile(path.join(fixture,'AGENTS.md'),canary,{flag:'wx',mode:0o600});
  await fs.mkdir(path.join(fixture,'memory'),{mode:0o700});
  await fs.writeFile(path.join(fixture,'memory','synthetic.yaml'),canary,{flag:'wx',mode:0o600});
  fixtureHashes['AGENTS.md']=hash(canary);
  fixtureHashes['memory/synthetic.yaml']=hash(canary);
  const record = {
    qualificationOnly:true,
    stage:dir,
    extension,
    fixture,
    publisher:'keel-local-qualification',
    sourceFilesSha256:exact,
    sourceManifestSha256:hash(raw),
    stagedManifestSha256:hash(stagedManifest),
    testRunnerSha256:hash(runner),
    fixtureFilesSha256:fixtureHashes,
    launchArguments:[
      '--extensionDevelopmentPath='+extension,
      '--extensionTestsPath='+path.join(extension,'host-tests.cjs'),
      '--user-data-dir='+profile,
      '--extensions-dir='+extensions,
      '--disable-extensions',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-telemetry'
    ]
  };
  await fs.writeFile(path.join(dir,'stage-evidence.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
  return record;
}
module.exports = {stage};
if (require.main===module) {
  const args=process.argv.slice(2);
  if (args.length!==4 || args[0]!=='--stage-parent' || args[2]!=='--test-version') {
    process.stderr.write('Usage: node prepare-host.cjs --stage-parent /absolute/existing/directory --test-version 0.0.0-qualification.N\n');
    process.exitCode=2;
  } else {
    stage(args[1],args[3]).then(result=>process.stdout.write(JSON.stringify(result,null,2)+'\n')).catch(e=>{process.stderr.write('Local staging failed: '+e.message+'\n');process.exitCode=1;});
  }
}
