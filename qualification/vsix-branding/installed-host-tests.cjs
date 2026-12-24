'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const C='SYNTHETIC_PRIVATE_CANARY_DO_NOT_DISPLAY';
const alias='keel.qualification.inspectInstalledSynthetic';
async function runInner(diag){
 diag.phase='desktop-host';
 const vscode=require('vscode');
 const root=path.dirname(__dirname);
 const info=JSON.parse(await fs.readFile(path.join(root,'stage.json'),'utf8'));
 assert.equal(vscode.env.uiKind,vscode.UIKind.Desktop);
 assert.equal(vscode.workspace.isTrusted,true);
 assert.equal(vscode.version,'1.151.1');
 assert.equal(process.platform,info.platform);assert.equal(process.arch,info.arch);
 diag.phase='installed-extension-discovery';
 const ext=vscode.extensions.getExtension('uniqueoss.keel');
 assert(ext,'Installed Keel extension not discovered');
 const installed=await fs.realpath(ext.extensionPath), extRoot=await fs.realpath(path.join(root,'extensions'));
 const relative=path.relative(extRoot,installed);
 assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative),'Expected installed extension, not test driver');
 diag.phase='installed-manifest-identity';
 assert.equal(ext.packageJSON.publisher,'uniqueoss');assert.equal(ext.packageJSON.name,'keel');assert.equal(ext.packageJSON.version,'0.1.1');
 assert.deepEqual(ext.packageJSON.activationEvents,['onCommand:keel.inspectMetadata']);
 assert.equal(ext.packageJSON.capabilities.untrustedWorkspaces.supported,false);
 assert.equal(ext.packageJSON.capabilities.virtualWorkspaces.supported,false);
 const verify=async()=>{
  diag.phase='installed-file-set';
  const expectedFiles=[...Object.keys(info.payload),'.vsixmanifest'].sort();
  const actualFiles=(await fs.readdir(installed)).sort();
  diag.detail={expectedCount:expectedFiles.length,actualCount:actualFiles.length,hasStockVSIXManifest:actualFiles.includes('.vsixmanifest')};
  assert.deepEqual(actualFiles,expectedFiles,'Unexpected installed files');
  diag.detail={};
  diag.phase='stock-vsixmanifest';
  const stock=path.join(installed,'.vsixmanifest'), stockStat=await fs.lstat(stock);
  assert(stockStat.isFile()&&!stockStat.isSymbolicLink()&&stockStat.nlink===1&&stockStat.size<=65536);
  assert.equal(sha(await fs.readFile(stock)),info.originalVSIXManifestSha,'Stock VSIX manifest bytes differ');
  diag.phase='installed-manifest-file';
  const manifestStat=await fs.lstat(path.join(installed,'package.json'));
  assert(manifestStat.isFile()&&!manifestStat.isSymbolicLink());
  diag.phase='installed-payload-hashes';
  for(const [file,digest] of Object.entries(info.payload)){
   if(file==='package.json')continue;
   const p=path.join(installed,file);
   const st=await fs.lstat(p);assert(st.isFile()&&!st.isSymbolicLink());
   assert.equal(sha(await fs.readFile(p)),digest,'Unexpected installed payload: '+file);
  }
  diag.phase='installed-manifest-content';
  const observed=JSON.parse(await fs.readFile(path.join(installed,'package.json'),'utf8'));
  // Code may add internal installation metadata; no other manifest difference is allowed.
  delete observed.__metadata;
  assert.deepEqual(observed,info.manifest);
  diag.phase='synthetic-fixture-hashes';
  for(const [name,digest] of Object.entries(info.fixture))assert.equal(sha(await fs.readFile(path.join(root,'fixture','.keel',name))),digest);
 };
 await verify();
 diag.phase='real-activation';
 const initiallyActive=ext.isActive;assert.equal(initiallyActive,false);
 await ext.activate(); assert.equal(ext.isActive,true);
 assert((await vscode.commands.getCommands(true)).includes('keel.inspectMetadata'));
 diag.phase='installed-callback';
 const {activateWithApi}=require(path.join(installed,'extension.cjs'));
 const context={subscriptions:[]};
 let output='',chooser=0,shows=0,channels=0,errors=0,warnings=0;
 const api={
  commands:{registerCommand:(name,handler)=>{assert.equal(name,'keel.inspectMetadata');return vscode.commands.registerCommand(alias,handler)}},
  window:{
   showOpenDialog:async opts=>{chooser++;assert.equal(opts.canSelectFiles,false);assert.equal(opts.canSelectFolders,true);assert.equal(opts.canSelectMany,false);return[vscode.Uri.file(path.join(root,'fixture','.keel'))]},
   createOutputChannel:name=>{assert.equal(name,'Keel Metadata');channels++;const c=vscode.window.createOutputChannel('Keel Installed Qualification');return{appendLine:s=>{output+=s;c.appendLine(s)},show:p=>{shows++;c.show(p)},clear:()=>{output='';c.clear()},dispose:()=>c.dispose()}},
   showErrorMessage:()=>{errors++},showWarningMessage:()=>{warnings++}
  }
 };
 try{
  activateWithApi(api,context); assert.equal(chooser,0);assert.equal(channels,0);
  await vscode.commands.executeCommand(alias);
  assert.equal(chooser,1);assert.equal(channels,1);assert.equal(shows,1);assert.equal(errors,0);assert.equal(warnings,0);
  diag.phase='synthetic-output';
  assert.match(output,/Known language labels: Python, Go/);assert.match(output,/Declared module count: 1/);
  assert.match(output,/Recorded status: blocked/);assert.match(output,/Todo \/ doing \/ done \/ blocked \/ other: 0 \/ 0 \/ 1 \/ 1 \/ 1/);
  assert(!output.includes(C));
  await verify();
  diag.phase='pass-evidence';
  const result={outcome:'PASS',installedVSIX:true,candidateSha256:info.vsixSha,hostVersion:vscode.version,platform:process.platform,arch:process.arch,desktop:true,extensionDiscovered:true,initiallyActive,productionModuleActivated:true,productionCommandRegistered:true,nativeCommandServiceCallbackPassed:true,nativeOutputChannelExercised:true,chooser:'synthetic local folder response',nativePickerQualified:false,releaseQualified:false};
  await fs.writeFile(path.join(root,'host-evidence.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 }finally{for(const s of context.subscriptions)s.dispose()}
}
async function run(){
 const diag={phase:'start',detail:{}};
 try { await runInner(diag); }
 catch(err){
  const reason=err&&err.code==='ERR_ASSERTION'?'ASSERTION_FAILED':'UNEXPECTED_ERROR';
  const result={outcome:'FAIL',phase:diag.phase,reason,detail:diag.detail};
  // Only fixed phase names and bounded counts/boolean from an isolated synthetic install.
  // Do not serialize exception messages, stack, output, paths, manifest contents, or environment.
  await fs.writeFile(path.join(path.dirname(__dirname),'host-failure.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600}).catch(()=>{});
  throw new Error('Keel installed-host qualification failed: '+diag.phase+' / '+reason);
 }
}
module.exports={run};
