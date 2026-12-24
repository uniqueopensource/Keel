param(
    [Parameter(Mandatory=$true)][ValidateSet('x64','arm64')][string]$Expected,
    [Parameter(Mandatory=$true)][string]$Manifest
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or -not $env:RUNNER_TEMP) { throw 'INCOMPLETE: disposable authorized hosted runner required' }
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant() -ne $Expected) { throw 'INCOMPLETE: unexpected OS architecture' }
if ([Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture.ToString().ToLowerInvariant() -ne $Expected) { throw 'INCOMPLETE: PowerShell process is not native' }
if ((Get-ExecutionPolicy).ToString() -notin @('RemoteSigned','Unrestricted')) { throw 'INCOMPLETE: current PowerShell execution policy does not permit the supported normal Scoop bootstrap' }
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'INCOMPLETE: restricted PowerShell language mode' }
$Manifest = (Resolve-Path -LiteralPath $Manifest).Path
$actualManifestDigest = (Get-FileHash -LiteralPath $Manifest -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualManifestDigest -ne 'e060d11b6d9d2271e2c2731a9c86e6b980c1421900470257e141cd55fee7c30c') { throw "Manifest digest mismatch: observed $actualManifestDigest" }
$root = Join-Path $env:RUNNER_TEMP ('keel-scoop-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$env:SCOOP = Join-Path $root 'scoop'
$env:SCOOP_GLOBAL = Join-Path $root 'global-empty'
$env:SCOOP_CACHE = Join-Path $root 'cache'
$env:XDG_CONFIG_HOME = Join-Path $root 'config'
$env:SCOOP_NOINSTALL = 'true'
$corePin='e6aa3b366bdee8ed138c1e0f7b85192ebdd35d0f'
$mainPin='d161655c90ae4df731762b9a23a2973fe896267f'
$versionsPin='05a26177f3404a2a46b3a4dde246038060ca9fb5'
function Clone-Pinned([string]$Url,[string]$Commit,[string]$Path) {
    if (Test-Path -LiteralPath $Path) { throw 'Refusing existing checkout' }
    New-Item -ItemType Directory -Path $Path | Out-Null
    & git -C $Path init --quiet
    if ($LASTEXITCODE -ne 0) { throw 'git init failed' }
    & git -C $Path fetch --depth=1 --no-tags $Url $Commit
    if ($LASTEXITCODE -ne 0) { throw 'Pinned official git fetch failed' }
    & git -C $Path checkout --quiet -b pinned FETCH_HEAD
    if ($LASTEXITCODE -ne 0 -or (& git -C $Path rev-parse HEAD).Trim() -ne $Commit) { throw 'Pinned commit mismatch' }
}
$release = Join-Path $root 'release.tar.gz'
Invoke-WebRequest -Uri 'https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz' -OutFile $release
if ((Get-FileHash -LiteralPath $release -Algorithm SHA256).Hash.ToLowerInvariant() -ne '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78') { throw 'Release digest mismatch' }
$bootstrap = Join-Path $root 'official-install.ps1'
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/ScoopInstaller/Install/e983215f03f87e63e341337fe106fb5fc9c35bd1/install.ps1' -OutFile $bootstrap
if ((Get-FileHash -LiteralPath $bootstrap -Algorithm SHA256).Hash.ToLowerInvariant() -ne '4d2e09ddc6deba5268dc8125f5234c16327cc3f39b104172e91fe3838ac9c639') { throw 'Official installer digest mismatch' }
# Clone and verify the exact sources first. The official installer documents a
# dot-sourced function mode; it will clone only these verified local repositories.
$core = Join-Path $root 'pinned-core'
$main = Join-Path $root 'pinned-main'
Clone-Pinned 'https://github.com/ScoopInstaller/Scoop.git' $corePin $core
Clone-Pinned 'https://github.com/ScoopInstaller/Main.git' $mainPin $main
if ((& git -C $main rev-parse 'HEAD:bucket/7zip.json').Trim() -ne 'f2a91a57841c0fbaa79686a7893194bf9135455f') { throw '7zip manifest pin mismatch' }
. $bootstrap -ScoopDir $env:SCOOP -ScoopGlobalDir $env:SCOOP_GLOBAL -ScoopCacheDir $env:SCOOP_CACHE
# The installer loads functions only with SCOOP_NOINSTALL=true. Confirm it did not install yet.
if (Test-Path -LiteralPath (Join-Path $env:SCOOP 'apps/scoop/current')) { throw 'Unexpected automatic Scoop bootstrap' }
$SCOOP_PACKAGE_GIT_REPO=$core
$SCOOP_MAIN_BUCKET_GIT_REPO=$main
# Never permit a fallback to floating upstream master if local clone fails.
$SCOOP_PACKAGE_REPO='file:///keel-qualification-nonexistent-scoop.zip'
$SCOOP_MAIN_BUCKET_REPO='file:///keel-qualification-nonexistent-main.zip'
Install-Scoop
$installedCore=Join-Path $env:SCOOP 'apps/scoop/current'
$installedMain=Join-Path $env:SCOOP 'buckets/main'
if ((& git -C $installedCore rev-parse HEAD).Trim() -ne $corePin -or (& git -C $installedMain rev-parse HEAD).Trim() -ne $mainPin) { throw 'Installed Scoop or main bucket mismatch' }
$versions=Join-Path $env:SCOOP 'buckets/versions'
Clone-Pinned 'https://github.com/ScoopInstaller/Versions.git' $versionsPin $versions
if ((& git -C $versions rev-parse 'HEAD:bucket/nodejs24.json').Trim() -ne '234dd3f6fd2c1e4006495508961aa763f3d779ed') { throw 'Node24 manifest pin mismatch' }
$scoopScript=Join-Path $installedCore 'bin/scoop.ps1'
function Invoke-CheckedScoop {
    & $scoopScript @args
    if ($LASTEXITCODE -ne 0) { throw 'Scoop command failed' }
}
$Arch = if ($Expected -eq 'x64') { '64bit' } else { 'arm64' }
# Native per-user installation only, always honor checksum validation and never update pinned official repos.
Invoke-CheckedScoop install --no-update-scoop --arch $Arch 'main/7zip'
Invoke-CheckedScoop install --no-update-scoop --arch $Arch 'versions/nodejs24'
$nativeNode=Join-Path $env:SCOOP 'apps/nodejs24/current/node.exe'
if (-not (Test-Path -LiteralPath $nativeNode -PathType Leaf)) { throw 'Missing exact installed Node' }
if ((& $nativeNode --version).Trim() -ne 'v24.24.0' -or (& $nativeNode -p process.arch).Trim() -ne $Expected) { throw 'Non-native or incorrect installed Node' }
Invoke-CheckedScoop install --no-update-scoop --arch $Arch $Manifest
$prefix=Join-Path $env:SCOOP 'apps/keel/current'
$shim=Join-Path $env:SCOOP 'shims/keel.cmd'
if (-not (Test-Path -LiteralPath $shim -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $prefix 'bin/keel.mjs') -PathType Leaf)) { throw 'Scoop shim or package payload missing' }
# Assert the standard CMD shim does not invoke a changed PowerShell execution policy.
if ((Get-Content -LiteralPath $shim -Raw) -match '(?i)-executionpolicy|-ex\s+unrestricted|\bbypass\b') { throw 'Unexpected execution policy switch in shim' }
$fixture=Join-Path $root 'fixture with spaces'
New-Item -ItemType Directory -Path $fixture | Out-Null
$fixtureManifest=Join-Path $fixture 'package.json'
'{"name":"keel-scoop-hosted-fixture","scripts":{"test":"not-executed"}}' | Set-Content -LiteralPath $fixtureManifest -Encoding ASCII
function Invoke-CheckedKeel {
    & $shim @args
    if ($LASTEXITCODE -ne 0) { throw 'Keel command failed' }
}
Invoke-CheckedKeel --help
Invoke-CheckedKeel --root $fixture --json init
Invoke-CheckedKeel --root $fixture --json verify
Invoke-CheckedKeel --root $fixture --json query commands
Invoke-CheckedKeel --root $fixture --json resume
'{"name":"keel-scoop-hosted-fixture","scripts":{"test":"not-executed","build":"not-executed"}}' | Set-Content -LiteralPath $fixtureManifest -Encoding ASCII
$drift = & $shim --root $fixture --json verify
if ($LASTEXITCODE -ne 1 -or (($drift -join "`n") -notmatch 'observed-drift')) { throw 'FAIL: semantic drift not detected' }
Invoke-CheckedKeel --root $fixture --json update
Invoke-CheckedKeel --root $fixture --json verify
Invoke-CheckedScoop uninstall keel
if ((Test-Path -LiteralPath $shim) -or (Test-Path -LiteralPath $prefix)) { throw 'FAIL: Keel or its shim remains after uninstall' }
Write-Output "KEEL_CHANNEL_QUALIFICATION PASS scoop $Expected exact_release_sha256=33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78 native_install_drift_uninstall"
