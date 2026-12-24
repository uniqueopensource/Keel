'use strict';
// Invoked only by an actual Visual Studio Code Extension Test Host.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const CANARY='SYNTHETIC_PRIVATE_CANARY_DO_NOT_DISPLAY';
const TEST_ID='keel-local-qualification.keel-reference-inspector';
const QUALIFICATION_COMMAND='keel.qualification.inspectSynthetic';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function fileDigest(root,file) { return digest(await fs.readFile(path.join(root,file))); }
async function assertExact(root, expected) {
  for (const [file, hash] of Object.entries(expected)) assert.equal(await fileDigest(root,file),hash,'Qualification input changed: '+file);
}
async function run() {
  // No local Node mock is accepted for this runner.
  const vscode = require('vscode');
  const stageRoot=path.dirname(__dirname);
  const info = JSON.parse(await fs.readFile(path.join(stageRoot,'stage-evidence.json'),'utf8'));
  assert.equal(info.qualificationOnly,true);
  assert.equal(vscode.env.uiKind,vscode.UIKind.Desktop,'Desktop Extension Host required.');
  assert.equal(vscode.workspace.isTrusted,true,'Use only an ordinary trusted isolated test window. Do not disable trust controls.');
  const extPath=__dirname;
  const fixture=path.join(stageRoot,'fixture','.keel');
  await assertExact(extPath,info.sourceFilesSha256);
  assert.equal(await fileDigest(extPath,'package.json'),info.stagedManifestSha256);
  assert.equal(await fileDigest(extPath,'host-tests.cjs'),info.testRunnerSha256);
  await assertExact(fixture,info.fixtureFilesSha256);
  const extension=vscode.extensions.getExtension(TEST_ID);
  assert(extension,'Private staged extension not detected by the actual host.');
  assert.equal(await fs.realpath(extension.extensionPath),await fs.realpath(extPath));
  assert.equal(extension.packageJSON.private,true);
  assert.match(extension.packageJSON.version,/^0\.0\.0-qualification\.\d+$/);
  assert.deepEqual(extension.packageJSON.activationEvents,['onCommand:keel.inspectMetadata']);
  assert.equal(extension.packageJSON.capabilities.untrustedWorkspaces.supported,false);
  const initiallyActive=extension.isActive;
  await extension.activate();
  assert.equal(extension.isActive,true,'Actual production module did not activate.');
  assert((await vscode.commands.getCommands(true)).includes('keel.inspectMetadata'),'Actual extension command missing in VS Code.');
  // Run the exact production callback under the actual host command service.
  // The private test alias avoids colliding with the shipped command. An injected
  // choice substitutes for the native picker and is explicitly not a picker test.
  const {activateWithApi}=require(path.join(extPath,'extension.cjs'));
  const context={subscriptions:[]};
  let output='', chooserCalls=0, errors=0, warnings=0, outputCalls=0, showCalls=0;
  const api={
    commands:{registerCommand:(name,handler)=>{
      assert.equal(name,'keel.inspectMetadata');
      return vscode.commands.registerCommand(QUALIFICATION_COMMAND,handler);
    }},
    window:{
      showOpenDialog:async opts=>{
        chooserCalls++;
        assert.equal(opts.canSelectFiles,false);
        assert.equal(opts.canSelectFolders,true);
        assert.equal(opts.canSelectMany,false);
        return [vscode.Uri.file(fixture)];
      },
      createOutputChannel:name=>{
        assert.equal(name,'Keel Metadata');
        outputCalls++;
        const channel=vscode.window.createOutputChannel('Keel Metadata Qualification');
        return {
          appendLine:text=>{output+=text;channel.appendLine(text);},
          show:preserve=>{showCalls++;channel.show(preserve);},
          clear:()=>{output='';channel.clear();},
          dispose:()=>channel.dispose()
        };
      },
      showWarningMessage:()=>{warnings++;},
      showErrorMessage:()=>{errors++;}
    }
  };
  try {
    activateWithApi(api,context);
    assert.equal(chooserCalls,0);assert.equal(outputCalls,0);
    await vscode.commands.executeCommand(QUALIFICATION_COMMAND);
    assert.equal(chooserCalls,1);assert.equal(outputCalls,1);assert.equal(showCalls,1);
    assert.equal(errors,0);assert.equal(warnings,0);
    assert.match(output,/Known language labels: Python, Go/);
    assert.match(output,/Declared module count: 1/);
    assert.match(output,/Recorded status: blocked/);
    assert.match(output,/Todo \/ doing \/ done \/ blocked \/ other: 0 \/ 0 \/ 1 \/ 1 \/ 1/);
    assert(!output.includes(CANARY));
    await assertExact(fixture,info.fixtureFilesSha256);
    await assertExact(extPath,info.sourceFilesSha256);
    assert.equal(await fileDigest(extPath,'package.json'),info.stagedManifestSha256);
    const result={
      outcome:'PASS',
      hostVersion:vscode.version,
      platform:process.platform,
      arch:process.arch,
      desktop:true,
      extensionDiscovered:true,
      initiallyActive,
      productionModuleActivated:true,
      productionCommandRegistered:true,
      nativeCommandServiceCallbackPassed:true,
      nativeOutputChannelExercised:true,
      chooser:'synthetic local folder response',
      nativePickerQualified:false,
      releaseQualified:false
    };
    await fs.writeFile(path.join(stageRoot,'host-evidence.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
  } finally {
    for (const subscription of context.subscriptions) subscription.dispose();
  }
}
module.exports={run};
