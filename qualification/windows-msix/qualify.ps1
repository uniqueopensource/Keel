[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][ValidateSet('x64','arm64')][string]$Architecture
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$PSNativeCommandUseErrorActionPreference=$false
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REPOSITORY -ne 'uniqueopensource/Keel' -or $env:GITHUB_REF -ne 'refs/heads/keel-msix-native-qualification'){
 throw 'Only the approved disposable GitHub-hosted qualification job may run this harness.'
}
if($env:RUNNER_ARCH.ToLowerInvariant() -ne $Architecture){throw "Native runner mismatch: $env:RUNNER_ARCH"}
if([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant() -ne $Architecture){throw 'Native OS architecture mismatch'}
$archMachine=@{x64=0x8664;arm64=0xaa64}[$Architecture]
$nodeSha=@{x64='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e';arm64='d195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096'}[$Architecture]
$name='UniqueOSS.Keel.Qualification'
$subject='CN=Keel Qualification Only'
$work=Join-Path $env:RUNNER_TEMP ('keel-msix-'+[guid]::NewGuid().ToString('N'))
$stage=Join-Path $work 'stage'
New-Item -ItemType Directory -Path $stage | Out-Null
$installed=$null
$installAttempted=$false
$cert=$null
$trusted=$false
function Assert-Hash([string]$Path,[string]$Expected){
 if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Expected){throw "Hash mismatch: $Path"}
}
function Assert-Machine([string]$Path){
 $fs=[IO.File]::OpenRead($Path)
 try{$br=[IO.BinaryReader]::new($fs);if($br.ReadUInt16() -ne 0x5a4d){throw 'Not PE MZ'};$fs.Position=0x3c;$offset=$br.ReadInt32();$fs.Position=$offset;if($br.ReadUInt32() -ne 0x00004550){throw 'Not PE signature'};if($br.ReadUInt16() -ne $archMachine){throw "Wrong PE machine: $Path"}}finally{$fs.Dispose()}
}
function Invoke-Native([string]$Exe,[string[]]$Arguments,[int]$Expected=0){
  $output=@(& $Exe @Arguments 2>&1)
  $code=$LASTEXITCODE
  $text=($output|ForEach-Object{ "$_" }) -join "`n"
  if($code -ne $Expected){ Write-Host $text; throw "Unexpected exit $code expected $Expected ($Exe, $($Arguments -join ' '))" }
  return $text
}
function Exercise([string]$Exe,[string]$Phase){
 $root=Join-Path $work ("fixture $Phase "+[char]0x393+' snow')
 New-Item -ItemType Directory -Path $root | Out-Null
 $sentinel=Join-Path $root 'sentinel.txt'
 [IO.File]::WriteAllText($sentinel,'untouched',[Text.UTF8Encoding]::new($false))
 $pkg=Join-Path $root 'package.json'
 [IO.File]::WriteAllText($pkg,'{"name":"qualification-fixture","version":"1.0.0","scripts":{"test":"echo never-execute"},"dependencies":{"alpha":"1.0.0"}}',[Text.UTF8Encoding]::new($false))
 $oldOptions=$env:NODE_OPTIONS
 try{
  $env:NODE_OPTIONS='--require=does-not-exist-keel-qualification'
  $help=Invoke-Native $Exe @('--root',$root,'--help'); if($help -notmatch 'Keel'){throw 'Wrong help output'}
  $null=Invoke-Native $Exe @('--root',$root,'init')
  $v=Invoke-Native $Exe @('--root',$root,'verify','--json'); if(-not ($v|ConvertFrom-Json).ok){throw 'Verify did not pass'}
  $q=Invoke-Native $Exe @('--root',$root,'query','dependencies');if($q -notmatch 'alpha'){throw 'Dependency observation missing'}
  $null=Invoke-Native $Exe @('--root',$root,'resume')
  $plan=Invoke-Native $Exe @('--root',$root,'run','--json') 1
  if(($plan|ConvertFrom-Json).executed -ne $false){throw 'Plan not review-only'}
  [IO.File]::WriteAllText($pkg,'{"name":"qualification-fixture","version":"1.0.0","scripts":{"test":"echo never-execute"},"dependencies":{"alpha":"2.0.0"}}',[Text.UTF8Encoding]::new($false))
  $drift=Invoke-Native $Exe @('--root',$root,'verify','--json') 1;if(($drift|ConvertFrom-Json).ok -ne $false){throw 'Drift not detected'}
  $null=Invoke-Native $Exe @('--root',$root,'update')
  $v=Invoke-Native $Exe @('--root',$root,'verify','--json');if(-not ($v|ConvertFrom-Json).ok){throw 'Reverification failed'}
  if((Get-Content -Raw -LiteralPath $sentinel) -ne 'untouched'){throw 'Sentinel changed'}
  if(-not (Test-Path -LiteralPath (Join-Path $root '.keel'))){throw 'Metadata missing'}
  Write-Host "QUALIFIED $Phase : 9 native calls, Unicode root, help/init/verify/query/resume/review-only, drift exit 1, update/reverify, sentinel unchanged"
 }finally{$env:NODE_OPTIONS=$oldOptions}
}
try {
 if(Get-AppxPackage -Name $name){throw 'Test identity already exists; refusing overwrite'}
 if(Get-Command keel.exe -ErrorAction SilentlyContinue){throw 'Existing keel command; refusing alias interference'}
 $tar=Join-Path $work 'keel.tar.gz'
 $node=Join-Path $stage 'node.exe'
 $nodeArchive=Join-Path $work 'node-linux-x64.tar.xz'
 Invoke-WebRequest -Uri 'https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz' -OutFile $tar -TimeoutSec 120
 Assert-Hash $tar '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78'
 Invoke-WebRequest -Uri "https://nodejs.org/dist/v24.24.0/win-$Architecture/node.exe" -OutFile $node -TimeoutSec 180
 Assert-Hash $node $nodeSha
 Assert-Machine $node
 $sig=Get-AuthenticodeSignature -LiteralPath $node
 if($sig.Status -ne 'Valid'){throw "Node Authenticode status $($sig.Status)"}
 $actualNode=Invoke-Native $node @('-p','process.version+" "+process.arch');if($actualNode -ne "v24.24.0 $Architecture"){throw "Node version/architecture mismatch: $actualNode"}
 Invoke-WebRequest -Uri 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz' -OutFile $nodeArchive -TimeoutSec 180
 Assert-Hash $nodeArchive 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17'
 & tar.exe -xf $nodeArchive -C $work 'node-v24.24.0-linux-x64/LICENSE'; if($LASTEXITCODE -ne 0){throw 'Node notice extraction failed'}
 Copy-Item -LiteralPath (Join-Path $work 'node-v24.24.0-linux-x64/LICENSE') -Destination (Join-Path $stage 'NODE-LICENSE')
 & tar.exe -xf $tar -C $stage;if($LASTEXITCODE -ne 0){throw 'Keel extraction failed'}
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Assets') -Destination $stage -Recurse
 [IO.File]::WriteAllText((Join-Path $stage 'SOURCE-NOTICE.txt'),"TEST ONLY. Keel 0.1.0: https://github.com/uniqueopensource/Keel/releases/tag/v0.1.0`r`nNode 24.24.0 corresponding source: https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-0.1.0-debian-node-source-and-notices.zip`r`n",[Text.UTF8Encoding]::new($false))
 $vswhere=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
 if(-not (Test-Path -LiteralPath $vswhere)){throw 'Official VS installation locator unavailable'}
 $target=if($Architecture -eq 'arm64'){'arm64'}else{'amd64'}
 $vs=@(& $vswhere -latest -products '*' -property installationPath)|Select-Object -First 1
 if(-not $vs){throw 'Visual Studio installation unavailable'}
 $launch=Join-Path $vs 'Common7\Tools\Launch-VsDevShell.ps1'
 if(-not (Test-Path -LiteralPath $launch)){throw 'Developer shell unavailable'}
 & $launch -Arch $target -HostArch $target -SkipAutomaticLocation
 $cl=(Get-Command cl.exe -ErrorAction Stop).Source
 Push-Location $work
 try{
  & $cl /nologo /W4 /WX /EHsc /utf-8 /std:c++17 /MT (Join-Path $PSScriptRoot 'keel-launcher.cpp') "/Fe:$(Join-Path $stage 'keel.exe')"
  if($LASTEXITCODE -ne 0){throw 'Native launcher compilation failed'}
  & $cl /nologo /W4 /WX /EHsc /utf-8 /std:c++17 /MT (Join-Path $PSScriptRoot 'quote-test.cpp') "/Fe:$(Join-Path $work 'quote-test.exe')"
  if($LASTEXITCODE -ne 0){throw 'Quote test compilation failed'}
 }finally{Pop-Location}
 Assert-Machine (Join-Path $stage 'keel.exe')
 Assert-Machine (Join-Path $work 'quote-test.exe')
 $q=Invoke-Native (Join-Path $work 'quote-test.exe') @()
 Write-Host "Native $Architecture quote tests passed: $q"
 Exercise (Join-Path $stage 'keel.exe') 'unpacked'
 [xml]$manifest=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AppxManifest.template.xml') -Raw
 $manifest.Package.Identity.SetAttribute('Name',$name)
 $manifest.Package.Identity.SetAttribute('Publisher',$subject)
 $manifest.Package.Identity.SetAttribute('ProcessorArchitecture',$Architecture)
 $manifest.Package.Properties.PublisherDisplayName='Keel Qualification Only'
 # Use Microsoft's documented classic-desktop console subsystem to preserve console semantics.
 $xmlns='http://www.w3.org/2000/xmlns/'
 $desktop4='http://schemas.microsoft.com/appx/manifest/desktop/windows10/4'
 $nsAttr=$manifest.CreateAttribute('xmlns','desktop4',$xmlns);$nsAttr.Value=$desktop4
 $null=$manifest.DocumentElement.Attributes.Append($nsAttr)
 $manifest.DocumentElement.SetAttribute('IgnorableNamespaces','uap uap5 rescap desktop4')
 $alias=$manifest.GetElementsByTagName('AppExecutionAlias','http://schemas.microsoft.com/appx/manifest/uap/windows10/5').Item(0)
 $consoleAttr=$manifest.CreateAttribute('desktop4','Subsystem',$desktop4);$consoleAttr.Value='console'
 $null=$alias.Attributes.Append($consoleAttr)
 $multiAttr=$manifest.CreateAttribute('desktop4','SupportsMultipleInstances',$desktop4);$multiAttr.Value='true'
 $null=$manifest.Package.Applications.Application.Attributes.Append($multiAttr)
 $manifest.Save((Join-Path $stage 'AppxManifest.xml'))
 $sdkBin=Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
 $tools=$null
 foreach($dir in @(Get-ChildItem -LiteralPath $sdkBin -Directory|Sort-Object Name -Descending)){
  foreach($toolArch in (@($Architecture,'x64')|Select-Object -Unique)){
   $candidate=Join-Path $dir.FullName $toolArch
   if((Test-Path -LiteralPath (Join-Path $candidate 'makeappx.exe')) -and (Test-Path -LiteralPath (Join-Path $candidate 'signtool.exe'))){$tools=$candidate;break}
  }
  if($tools){break}
 }
 if(-not $tools){throw 'Windows SDK MakeAppx/SignTool unavailable'}
 $msix=Join-Path $work 'test-only.msix'
 $makeAppx=Join-Path $tools 'makeappx.exe';$signTool=Join-Path $tools 'signtool.exe'
 & $makeAppx pack /d $stage /p $msix;if($LASTEXITCODE -ne 0){throw 'Actual Windows SDK package validation/pack failed'}
 Write-Host "MSIX build passed $Architecture"
 # Test-only ephemeral cert; non-exportable private key. Trust only in disposable runner.
 $cert=New-SelfSignedCertificate -Type Custom -KeyUsage DigitalSignature -KeyExportPolicy NonExportable -CertStoreLocation 'Cert:\CurrentUser\My' -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}') -Subject $subject -FriendlyName 'Keel disposable qualification' -NotAfter (Get-Date).AddDays(1)
 $cer=Join-Path $work 'test-public.cer'
 Export-Certificate -Cert $cert -FilePath $cer | Out-Null
 if(Test-Path -LiteralPath "Cert:\LocalMachine\TrustedPeople\$($cert.Thumbprint)"){throw 'Unexpected existing cert; refusing trust mutation'}
 Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople'|Out-Null
 $trusted=$true
 & $signTool sign /fd SHA256 /s My /sha1 $cert.Thumbprint $msix;if($LASTEXITCODE -ne 0){throw 'Ephemeral test signing failed'}
 & $signTool verify /pa $msix;if($LASTEXITCODE -ne 0){throw 'Signature verification failed'}
 $installAttempted=$true
 Add-AppxPackage -Path $msix -ErrorAction Stop
 $installed=Get-AppxPackage -Name $name -ErrorAction Stop
 if(-not $installed){throw 'Package install not registered'}
 if($installed.Architecture.ToString().ToLowerInvariant() -ne $Architecture){throw 'Installed package architecture mismatch'}
 Write-Host "MSIX native install registered: $($installed.PackageFullName)"
 $aliasPath=Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\keel.exe'
 for($n=0;$n -lt 10 -and -not(Test-Path -LiteralPath $aliasPath);$n++){Start-Sleep -Seconds 1}
 if(-not(Test-Path -LiteralPath $aliasPath)){throw 'App execution alias unavailable on native runner'}
 Exercise $aliasPath 'installed-alias'
 Remove-AppxPackage -Package $installed.PackageFullName -ErrorAction Stop
 $installed=$null
 if(Get-AppxPackage -Name $name){throw 'MSIX uninstall failed'}
 Write-Host "QUALIFIED $Architecture test-only MSIX build/signature/install/alias/native CLI/uninstall"
}finally{
 try{
  if($installAttempted){
   $left=Get-AppxPackage -Name $name -ErrorAction SilentlyContinue
   if($left){Remove-AppxPackage -Package $left.PackageFullName -ErrorAction Stop}
  }
 }finally{
 if($cert){
  if($trusted){Remove-Item -LiteralPath "Cert:\LocalMachine\TrustedPeople\$($cert.Thumbprint)" -ErrorAction Stop}
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction Stop
  Write-Host 'Ephemeral qualification certificate removed'
 }
 }
}
