"""Bounded one-shot installed VSIX test. Execute only on reviewed disposable hosted runner."""
import os,sys,platform,pathlib,tempfile,subprocess,urllib.request,hashlib,zipfile,shutil,json,stat,plistlib
from pathlib import PurePosixPath
PIN='b958da1c3a38928defc11ff605141fd3524c0d281c63cf095557ca03b10a3073'
SOURCE='dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc'
COMMIT='5333c1dd678257d8b3d71cbd683e0923ad2d3d0d'
TARGETS={
 'win32':('Windows','X64','x64','VSCode-win32-x64-1.151.1.zip','4e6ab3d7468ea9c0aeb743c81a38af44031605be9e410f62d6f830ed5e46d75a'),
 'darwin':('macOS','ARM64','arm64','VSCode-darwin-arm64.zip','c802ae7f615d363eb5c1b7e69618b8abf5d7423be6cf513966054431a018e643')}
CANARY='SYNTHETIC_PRIVATE_CANARY_DO_NOT_DISPLAY'
sha=lambda b:hashlib.sha256(b).hexdigest()
def dump(path,obj):path.write_text(json.dumps(obj,indent=2)+'\n',encoding='utf8')
def main(source,packager,driver):
 assert os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('GITHUB_REPOSITORY')=='uniqueopensource/Keel'
 assert os.getenv('RUNNER_ENVIRONMENT')=='github-hosted'
 assert subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'],text=True).strip()==SOURCE
 runner,runnerarch,nodearch,archive_name,archive_hash=TARGETS[sys.platform]
 assert os.environ['RUNNER_OS']==runner and os.environ['RUNNER_ARCH']==runnerarch
 assert platform.machine().lower() in ({'amd64','x86_64'} if nodearch=='x64' else {'arm64','aarch64'})
 with tempfile.TemporaryDirectory(prefix='keel-installed-host-',dir=os.environ['RUNNER_TEMP']) as temp:
  root=pathlib.Path(temp); candidate=root/'candidate';candidate.mkdir()
  # Build from exact raw Git blobs, avoiding platform-specific checkout CRLF transformations.
  canonical=root/'source-blobs';canonical.mkdir()
  for name in ('extension.cjs','inspector.cjs','LICENSE','manifest.template.json'):
   b=subprocess.check_output(['git','-C',str(source),'show',SOURCE+':integrations/vscode/'+name],timeout=30)
   assert 0<len(b)<=1024*1024
   (canonical/name).write_bytes(b)
  original=canonical/'manifest.template.json'; b=original.read_bytes(); assert sha(b)=='484f5d0fdd24eae53378ed040752d2ee0684de317862f42141d411c8d18cad6d'; marker=b'  "engines":'; assert b.count(marker)==1; original.write_bytes(b.replace(marker,b'  "icon": "icon.png",\n'+marker))
  branding=packager.with_name('icon.png').read_bytes(); assert len(branding)==4855 and sha(branding)=='5b477ee73613be951eff7fe1b6eb9e809ccfe5c1ea091f9c127a190b83b253a5'; (canonical/'icon.png').write_bytes(branding)
  subprocess.run([sys.executable,str(packager),str(canonical),str(candidate)],check=True,timeout=30)
  vsix=candidate/'uniqueoss.keel-0.1.1.vsix';assert vsix.stat().st_size==30558 and sha(vsix.read_bytes())==PIN
  payload={}
  with zipfile.ZipFile(vsix) as z:
   assert z.testzip() is None
   allowed={'[Content_Types].xml','extension.vsixmanifest','extension/package.json','extension/extension.cjs','extension/inspector.cjs','extension/LICENSE.txt','extension/readme.md','extension/icon.png'}
   assert len(z.namelist())==8 and set(z.namelist())==allowed
   payload={n.removeprefix('extension/'):sha(z.read(n)) for n in z.namelist() if n.startswith('extension/')}
   original_vsix_manifest_sha=sha(z.read('extension.vsixmanifest'))
   man=json.loads(z.read('extension/package.json'))
  assert man['publisher']=='uniqueoss' and man['name']=='keel' and man['version']=='0.1.1' and man['icon']=='icon.png'
  url=f'https://vscode.download.prss.microsoft.com/dbazure/download/stable/{COMMIT}/{archive_name}'
  archive=root/archive_name; h=hashlib.sha256(); total=0
  with urllib.request.urlopen(url,timeout=120) as r,archive.open('xb') as f:
   assert r.url==url
   while b:=r.read(1024*1024):
    total+=len(b);assert total<=1024**3;h.update(b);f.write(b)
  assert h.hexdigest()==archive_hash
  unpack=root/'editor';unpack.mkdir()
  if sys.platform=='win32':
   with zipfile.ZipFile(archive) as z:
    names=z.namelist();assert all(not PurePosixPath(n).is_absolute() and '..' not in PurePosixPath(n).parts and '\\' not in n and ':' not in n for n in names)
    z.extractall(unpack)
   exe=unpack/'Code.exe';metadata=unpack/'resources/app'
   if not metadata.is_dir(): metadata=unpack/COMMIT[:10]/'resources/app'
  else:
   subprocess.run(['/usr/bin/ditto','-x','-k',str(archive),str(unpack)],check=True,timeout=120)
   app=unpack/'Visual Studio Code.app';subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(app)],check=True,timeout=120)
   plist=plistlib.loads((app/'Contents/Info.plist').read_bytes());exe=app/'Contents/MacOS'/plist['CFBundleExecutable'];metadata=app/'Contents/Resources/app'
  assert exe.is_file() and (metadata/'out/cli.js').is_file()
  assert json.loads((metadata/'product.json').read_text(encoding='utf8'))['commit']==COMMIT
  assert json.loads((metadata/'package.json').read_text(encoding='utf8'))['version']=='1.151.1'
  profile=root/'profile';extensions=root/'extensions';driver_dir=root/'driver';fixture=root/'fixture'/'.keel'
  for p in (profile,extensions,driver_dir,fixture):p.mkdir(parents=True)
  # Explicit allowlist only. No credentials or arbitrary environment from CI inherited.
  keys={'PATH','HOME','USERPROFILE','SYSTEMROOT','WINDIR','COMSPEC','TEMP','TMP','TMPDIR','LOCALAPPDATA','APPDATA','PROGRAMDATA','LANG','LC_ALL','USER','LOGNAME','USERNAME','SHELL','XDG_RUNTIME_DIR','DISPLAY','WAYLAND_DISPLAY','HOMEDRIVE','HOMEPATH','SYSTEMDRIVE','OS','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','PROCESSOR_IDENTIFIER'}
  env={k:v for k,v in os.environ.items() if k.upper() in keys}
  common=['--user-data-dir='+str(profile),'--extensions-dir='+str(extensions),'--disable-telemetry']
  # The stock VS Code CLI wrapper uses Electron's Node mode to invoke its bundled cli.js.
  # Only for CLI installer/listing, not for native graphical host.
  cli_env=dict(env,ELECTRON_RUN_AS_NODE='1')
  cli=[str(exe),str(metadata/'out/cli.js'),*common]
  subprocess.run([*cli,'--install-extension',str(vsix)],env=cli_env,check=True,timeout=120)
  listing=subprocess.check_output([*cli,'--list-extensions','--show-versions'],env=cli_env,text=True,timeout=60).strip().splitlines()
  assert listing==['uniqueoss.keel@0.1.1'],listing
  dump(driver_dir/'package.json',{'name':'installed-host-driver','publisher':'keel-local-qualification','version':'0.0.0-qualification.0','private':True,'engines':{'vscode':'^1.151.1'},'main':'./driver.cjs','activationEvents':[]})
  (driver_dir/'driver.cjs').write_text("'use strict';\nmodule.exports={activate(){},deactivate(){}};\n",encoding='utf8')
  shutil.copyfile(driver,driver_dir/'installed-host-tests.cjs')
  docs={
   'config.yaml':{'format':'json-compatible-yaml'},
   'architecture.yaml':{'project':{'languages':['Python','Go',CANARY]},'modules':[{'path':CANARY}],'dependencies':[{'name':CANARY}],'observation':{'complete':True}},
   'run.yaml':{'commands':{'test':{'command':CANARY}},'environment':{'required':[CANARY],'values':{'secret':CANARY}}},
   'state.yaml':{'status':'blocked','built':[CANARY],'pending':[],'blocked':[],'summary':CANARY},
   'progress.yaml':{'tasks':[{'status':'done','title':CANARY},{'status':'blocked','title':CANARY},{'status':CANARY,'title':CANARY}]}}
  for name,data in docs.items():dump(fixture/name,{'schema_version':1,**data})
  (fixture/'AGENTS.md').write_text(CANARY,encoding='utf8');(fixture/'memory').mkdir();(fixture/'memory/synthetic.yaml').write_text(CANARY,encoding='utf8')
  hashes={p.relative_to(fixture).as_posix():sha(p.read_bytes()) for p in fixture.rglob('*') if p.is_file()}
  dump(root/'stage.json',{'vsixSha':PIN,'payload':payload,'originalVSIXManifestSha':original_vsix_manifest_sha,'manifest':man,'fixture':hashes,'platform':sys.platform,'arch':nodearch})
  launch=subprocess.run([str(exe),*common,'--extensionDevelopmentPath='+str(driver_dir),'--extensionTestsPath='+str(driver_dir/'installed-host-tests.cjs'),'--skip-welcome','--skip-release-notes'],env=env,check=False,timeout=240)
  if launch.returncode:
   failure=root/'host-failure.json'
   if failure.is_file() and not failure.is_symlink() and failure.stat().st_size<=2048:
    record=json.loads(failure.read_text(encoding='utf8'))
    phases={'start','desktop-host','installed-extension-discovery','installed-manifest-identity','installed-file-set','stock-vsixmanifest','installed-manifest-file','installed-payload-hashes','installed-manifest-content','synthetic-fixture-hashes','real-activation','installed-callback','synthetic-output','pass-evidence'}
    assert set(record)=={'outcome','phase','reason','detail'} and record['outcome']=='FAIL' and record['phase'] in phases and record['reason'] in {'ASSERTION_FAILED','UNEXPECTED_ERROR'}
    detail=record['detail']
    assert detail=={} or (record['phase']=='installed-file-set' and set(detail)=={'expectedCount','actualCount','hasStockVSIXManifest'} and type(detail['expectedCount']) is int and detail['expectedCount']==7 and type(detail['actualCount']) is int and 0<=detail['actualCount']<=10000 and type(detail['hasStockVSIXManifest']) is bool)
    print('KEEL_INSTALLED_VSIX_FAILURE '+json.dumps(record,separators=(',',':')))
   raise RuntimeError(f'Native Code exited with status {launch.returncode}; installed qualification incomplete')
  result=json.loads((root/'host-evidence.json').read_text(encoding='utf8'))
  assert result['outcome']=='PASS' and result['installedVSIX'] is True and result['candidateSha256']==PIN
  assert result['platform']==sys.platform and result['arch']==nodearch and result['hostVersion']=='1.151.1'
  assert all(result[k] is True for k in ('desktop','extensionDiscovered','productionModuleActivated','productionCommandRegistered','nativeCommandServiceCallbackPassed','nativeOutputChannelExercised'))
  assert not result['nativePickerQualified'] and not result['releaseQualified'] and not result['initiallyActive']
  print('KEEL_INSTALLED_VSIX_EVIDENCE '+json.dumps({'source':SOURCE,'archiveSHA256':archive_hash,'officialEditorCommit':COMMIT,'host':result},separators=(',',':')))
if __name__=='__main__':
 assert len(sys.argv)==4
 main(*(pathlib.Path(p).resolve() for p in sys.argv[1:]))
