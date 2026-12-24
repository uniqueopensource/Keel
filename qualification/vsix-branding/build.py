import pathlib,hashlib,json,zipfile,io,xml.etree.ElementTree as ET,stat,sys
src=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2])
expected={'extension.cjs':'6b4c7580aa1e353c3d3fc6e84d767c68dd3869e402ad60050ea0e5dd5d9f3ad6','inspector.cjs':'a4bbcf95151e451880162b18344cad3627638bf23c1b598e8826e1d6db378240','LICENSE':'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30','manifest.template.json':'a052b17f5166dee89d34e7ff9cfeb23923b5ec7e405edfb07219a4f9d69a6597','icon.png':'5b477ee73613be951eff7fe1b6eb9e809ccfe5c1ea091f9c127a190b83b253a5'}
sha=lambda b:hashlib.sha256(b).hexdigest()
raw={}
for f,h in expected.items():
 p=src/f; assert p.is_file() and not p.is_symlink(); raw[f]=p.read_bytes(); assert sha(raw[f])==h
man=json.loads(raw['manifest.template.json']); assert man.pop('private') is True
man.update(name='keel',displayName='Keel',description='Read-only overview of explicitly selected local Keel metadata.',publisher='uniqueoss',version='0.1.1',engines={'vscode':'^1.151.1'},repository={'type':'git','url':'https://github.com/uniqueopensource/Keel.git'},homepage='https://github.com/uniqueopensource/Keel',bugs={'url':'https://github.com/uniqueopensource/Keel/issues'},keywords=['keel','codebase','metadata'])
manifest=json.dumps(man,ensure_ascii=True,indent=2).encode()+b'\n'
readme=b"""# Keel

Read-only overview of local codebase metadata.

Open the Command Palette and choose **Keel: Inspect Local Metadata**. Select one local `.keel` directory. The output shows known language labels, counts, documented command-plan counts, and fixed state/status labels. Metadata uses the supported JSON-compatible YAML format. `config.yaml` is required.

This overview displays declared metadata; it does not verify the source, execute project commands, scan the workspace, read raw notes or credentials, contact remote services, or change project files. It does not activate automatically. The local filesystem checks are not an operating-system sandbox against hostile concurrent changes.

For source and CLI documentation: https://github.com/uniqueopensource/Keel

Licensed Apache-2.0.
"""
# Minimal OPC/VSIX format modeled on official vscode-vsce package.ts and xml.ts.
# Independent offline packager; not official vsce validation or registry admission.
vxml=b"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="keel" Version="0.1.1" Publisher="uniqueoss"/>
    <DisplayName>Keel</DisplayName>
    <Description xml:space="preserve">Read-only overview of explicitly selected local Keel metadata.</Description>
    <Tags>keel,codebase,metadata</Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.151.1"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="https://github.com/uniqueopensource/Keel"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.GitHub" Value="https://github.com/uniqueopensource/Keel"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="https://github.com/uniqueopensource/Keel/issues"/>
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true"/>
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free"/>
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/readme.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
"""
ctxml=b"""<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".cjs" ContentType="application/javascript"/><Default Extension=".json" ContentType="application/json"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".png" ContentType="image/png"/><Default Extension=".txt" ContentType="text/plain"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>
"""
files={'[Content_Types].xml':ctxml,'extension.vsixmanifest':vxml,'extension/package.json':manifest,'extension/extension.cjs':raw['extension.cjs'],'extension/inspector.cjs':raw['inspector.cjs'],'extension/LICENSE.txt':raw['LICENSE'],'extension/readme.md':readme,'extension/icon.png':raw['icon.png']}
def build():
 buf=io.BytesIO()
 with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_STORED) as z:
  for name,data in sorted(files.items()):
   info=zipfile.ZipInfo(name,(2026,12,24,0,0,0)); info.create_system=3; info.external_attr=(stat.S_IFREG|0o644)<<16; info.compress_type=zipfile.ZIP_STORED; z.writestr(info,data)
 return buf.getvalue()
b=build(); assert b==build()
with zipfile.ZipFile(io.BytesIO(b)) as z:
 assert z.testzip() is None and set(z.namelist())==set(files) and len(z.namelist())==8
 assert all(z.read(n)==v for n,v in files.items())
 p=json.loads(z.read('extension/package.json')); assert p['publisher']=='uniqueoss' and p['name']=='keel' and p['version']=='0.1.1' and p['engines']=={'vscode':'^1.151.1'} and p['activationEvents']==['onCommand:keel.inspectMetadata'] and p['icon']=='icon.png'; assert not any(k in p for k in ['scripts','dependencies','extensionPack','extensionDependencies','enabledApiProposals','private']); assert p['capabilities']=={'untrustedWorkspaces':{'supported':False},'virtualWorkspaces':{'supported':False}}
 root=ET.fromstring(z.read('extension.vsixmanifest')); ns={'v':'http://schemas.microsoft.com/developer/vsx-schema/2011'}; identity=root.find('v:Metadata/v:Identity',ns); assert identity.attrib=={'Language':'en-US','Id':'keel','Version':'0.1.1','Publisher':'uniqueoss'}; assert all(a.attrib['Path'] in files for a in root.findall('v:Assets/v:Asset',ns)); assert root.find('v:Metadata/v:Icon',ns).text=='extension/icon.png'; assert any(a.attrib['Type']=='Microsoft.VisualStudio.Services.Icons.Default' and a.attrib['Path']=='extension/icon.png' for a in root.findall('v:Assets/v:Asset',ns)); assert z.read('extension/icon.png')[:8]==b'\x89PNG\r\n\x1a\n' and z.read('extension/icon.png')[16:24]==bytes.fromhex('0000010000000100'); ET.fromstring(z.read('[Content_Types].xml'))
(out/'uniqueoss.keel-0.1.1.vsix').write_bytes(b)
(out/'SHA256SUMS').write_text(sha(b)+'  uniqueoss.keel-0.1.1.vsix\n')
(out/'package-evidence.json').write_text(json.dumps({'baseSource':'dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc','brandingCandidate':True,'sourceFiles':expected,'candidateSHA256':sha(b),'size':len(b),'entries':{k:sha(v)for k,v in files.items()},'deterministicBuild':True,'zipIntegrity':True,'manifestChecked':True,'officialVsceUsed':False,'actualInstallation':False,'nativePickerQualified':False,'releaseQualified':False},indent=2)+'\n')
print(out,sha(b),len(b))
