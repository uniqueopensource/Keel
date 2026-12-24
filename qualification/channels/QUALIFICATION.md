# Keel 0.1.0 package manager candidates — not submitted

The candidates use the existing public v0.1.0 prerelease portable artifact:
https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz

SHA-256: `33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78`
(57,552 bytes; exact GitHub metadata and local archive digest matched).
Source revision dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc.
No new release version, source changes, registry writes, or publication.

## Homebrew candidate

`Formula/keel.rb` uses a versioned Node 24 prerequisite because the npm
release's supported runtime includes that line, and Node 26 is not tested.
It installs the complete verified portable layout to `libexec` and exposes
one launcher rooted to Homebrew's `node@24` executable rather than whichever
`node` is first on PATH. It checks Node >=24.24 within major 24. The formula's
functional test exercises init, verify, drift error, update and verify on a
synthetic project. No project scripts run.

Verified locally: the exact release digest; same install layout and launcher
logic using Node 24.24.0 on Linux x64 (help/init/verify/drift/update/verify).
This is **not an actual brew install/test/uninstall or Ruby formula audit**;
brew and Ruby are unavailable in the attached Linux cloud environment.

Reference: https://docs.brew.sh/Formula-Cookbook
https://docs.brew.sh/Language-Specific-Formulae
https://docs.brew.sh/Checksum-Requirements

### Pinned, bounded hosted qualification plan (not dispatched)

Use approved free standard hosted Ubuntu 24.04 x64/ARM64 and macOS 15 Apple
Silicon, one manual test per target, max parallel 2, max job duration 12
minutes. Existing official Homebrew installation only; do not bootstrap using
unreviewed scripts. Checkout action if needed: `actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd` (v6.0.2).
Read-only repository permissions, no package write access or secrets. Capture
native host architecture, `brew --version`, `brew --repo` revision, and
exact formula versions before installation. Disable automatic update during
the test; do not remove pre-existing Homebrew or Node installations.
Verify official release digest again before installation. Reject changed
artifact, mismatched release, or missing supported prerequisites.

The official Node24 metadata observed on 2026-12-24 at
https://formulae.brew.sh/api/formula/node@24.json lists:
- stable 24.24.0 (revision 1), tap commit `8b0bcc0f5d4978701ff5f87edaad2933a287d980`;
- formula source SHA-256 `196d6f2d4dc75de5957dfbd9e8930e2d46d6b653491b34fce198596ed1a8174c`;
- bottle manifest digest `26f199a58ef262117f35bbeb7f424c52c1cf078e2ae91cb55640f71c5c53dd11`;
- Apple Silicon Sequoia bottle digest `98b6287511f32699c92ecc748b53fa979a595fee32aef57d94740a5c1f67e8bc`;
- Linux x64 bottle digest `900d64bef4c22db2f31434f0ed4941e1e8560606b999909fca08048e7d05ccee`;
- Linux ARM64 bottle digest `c91e6bba9f4fd027b944df923af8f089c0dee25eed973a04761cc4fd94819341`.
If the official metadata changed, review and pin the new dependency separately;
never silently use another major. Install/test in a disposable runner with an
explicit local tap containing exactly Formula/keel.rb. Check `brew fetch`
checksum, `brew install` the fully qualified tap formula, `brew test` it,
invoke the exact installed bin via formula prefix, inspect actual node
version and architecture, and `brew uninstall` only Keel. Assert formula
prefix and Keel command no longer available (without removing unrelated apps).
**macOS Intel**: official Node24 *currently lacks an Intel macOS bottle*, so
clean short-budget Brew qualification is not established. Do not start a
potentially long source build or substitute an untested Node package. An
existing compatible Intel Node24 install may be tested separately, explicitly
not counting as a fresh dependency install. The previously tested standalone
portable archive remains an alternative.

## Scoop candidate

`bucket/keel.json` lists x64 and ARM64 architectures, release hash, archive
extraction directory `Keel`, and the official `versions/nodejs24` dependency.
Scoop's Main nodejs-lts is currently Node26.15.1; use the versioned prerequisite
instead. The installation checks Scoop's own `Get-AppFilePath`. A fixed
ASCII CMD launcher references Node24 in the same Scoop root or an explicit
standard global Scoop root, checks its supported version/platform/family,
invokes only `bin/keel.mjs` and returns its exit status. No project metadata
commands execute. The CMD form avoids Scoop's generated unrestricted-policy
PowerShell-from-CMD shim; no execution-policy switches are requested. Custom
global-only dependency locations without the matching environment variable
are not guaranteed. Do not claim 32-bit Windows support.

**Validated against actual official Scoop JSON schema** (Python jsonschema).
Schema file in `evidence/scoop-schema.json`: exact official Scoop v0.6.0 Git
blob `9457c391e7f418231ef8187fc12af663a42a4da5`. This is static validation;
PowerShell/Scoop absent in local Linux, so launcher/shim and actual install,
remove, and extraction are not yet qualified. 

Reference: https://github.com/ScoopInstaller/Scoop/wiki/App-Manifests
https://github.com/ScoopInstaller/Scoop/wiki/Dependencies

### Pinned, bounded hosted qualification plan (not dispatched)

Use approved free standard Windows 2025 x64 and Windows 11 ARM64, one manual
job each, max parallel 2 and max duration 12 minutes. Read-only checkout; no
registry writes or credentials. Official pinned inputs reviewed first:
- Scoop v0.6.0 tag resolves to `e6aa3b366bdee8ed138c1e0f7b85192ebdd35d0f`.
  `lib/core.ps1` Git blob `7ca74cebf15f6e01b66c8a1f501ad4b7f3b9b591`
  contains Get-AppFilePath. The schema blob above matches at this commit.
- Main bucket commit `d161655c90ae4df731762b9a23a2973fe896267f`, 7zip 26.06
  manifest Git blob `f2a91a57841c0fbaa79686a7893194bf9135455f`.
- Versions bucket commit `05a26177f3404a2a46b3a4dde246038060ca9fb5`,
  nodejs24 manifest Git blob `234dd3f6fd2c1e4006495508961aa763f3d779ed`
  version 24.24.0, official Node vendor SHA-256:
  x64 `4b537a99cf220926eb635672a387e2f999dff7209edc194eae7142789d528eeb`,
  ARM64 `8a861af8c2373c650aede186bad0c46bd87994cc36fe764be46aa17ac2c66f48`.

On ephemeral native runner, bootstrap from reviewed pinned official Scoop
source in an isolated per-user temporary root, not a remote script pipe.
Clone only the pinned Main/Versions snapshots into that root, do not auto
update them; verify installed Scoop core and manifests. Inspect official
installer steps first; if a safe, supported bootstrap is unavailable, stop
and report the blocker. Do not bypass PowerShell OS security policy or use
admin installation. Use local manifest `bucket/keel.json` after checking its
schema/hash. Verify archive SHA and real Scoop install, runtime dependency
actual `process.arch` and `--version`, and actual `keel` shim in native shell.
On a newly created synthetic fixture (including a path containing spaces),
run help/init/verify/query/resume, alter one declared script name without
executing it, confirm verify exit 1 and observed drift, run update then verify
exit 0. Ensure installed path includes expected 35 portable files and the
fixed generated launcher. Run `scoop uninstall keel`; confirm Keel and its
shim removed, don't remove unrelated apps or dependencies. Report any queue,
bootstrap, schema, dependency, launcher or archive issue rather than a false
pass. Do not submit the package until both native tests are successful.

## Namespace and collisions checked read-only

The organization has public `uniqueopensource/homebrew-ing` and
`uniqueopensource/scoop-ing`, and the connected account showed repository
write permission. Generic `homebrew-tap`/`scoop-bucket` and dedicated
`homebrew-keel`/`scoop-keel` were not found (404 via connector).
`keel` collision paths were 404 in the Homebrew Core formula API, Scoop
Main/Extras and the existing UniqueOSS tap/bucket. These checks are not an
exclusive name reservation; other third-party taps/buckets may exist.
Recommended separate project-specific taps/buckets, with their creation
and publishing authorized in the parent workflow; no upstream Homebrew Core
submission (current release is marked prerelease). Reusing ING-specific
repositories would be possible but produces confusing package names.

## Docker Hub and GHCR eligibility (assessment only)

No container engine exists in the local attached environment. Public Docker
Official Node image registry metadata, not an image pull, verified
`node:24.24.0-bookworm-slim` manifest index digest
`sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`.
Linux amd64 descriptor digest
`sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0`;
Linux arm64/v8 descriptor digest
`sha256:d7c0d0e26a08caae4633b9be54935402065f0fa12746fbeabc4ce29a2e19c365`.
No image built, no digest for a Keel image, and no published status claimed.
Anonymously checking ghcr.io/v2/uniqueopensource/keel/tags/list returned 401;
this does not establish whether the package exists or whether publishing is
authorized. A future container candidate can verify the released archive in
a narrow build context, extract only the fixed archive, use a digest-pinned
Node base, non-root user, and an array entry point for the compiled CLI; no
embedded secrets, shell from metadata, service capability, or unrestricted
host mounts. Isolated amd64 and arm64 builds should test help and a disposable
synthetic fixture, metadata drift and update, with no network needed at
runtime. Build, qualification, and publication are separate operations.
GHCR can publish repository-associated images using appropriately scoped
GitHub Actions token on approved workflow; first publication defaults private
and needs verified public visibility. No token permissions requested or
modified. Docker Hub namespace/ownership needs separately verified publishing
access. Do not claim image publication until anonymous pull by exact digest
and smoke testing succeed.

References: https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry
https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages
https://docs.docker.com/build/building/best-practices/

## Executable hosted test candidates (not dispatched)

`hosted/keel-package-manager-qualification.yml`, `hosted/brew-smoke.sh`, and
`hosted/scoop-smoke.ps1` implement the above tests. Place the `channels`
folder under `qualification/channels/` in an approved test checkout and put
the workflow YAML in `.github/workflows/`. These are manual-only, read-only
checkout jobs; actual test results are required. The official Scoop installer
is pinned to `e983215f03f87e63e341337fe106fb5fc9c35bd1` with SHA-256
`4d2e09ddc6deba5268dc8125f5234c16327cc3f39b104172e91fe3838ac9c639`.
It supports dot-sourcing in functions-only mode (`SCOOP_NOINSTALL=true`)
and invoking Install-Scoop downstream. The test supplies verified local
Git clones rather than its default floating master and refuses any fallback
to unpinned archives. Existing PowerShell execution policy must allow normal
script invocation; no policy override, administrator flag, or global package
installation. PowerShell AST parse runs before the actual script on Windows.
Local Bash syntax and YAML structure passed; PowerShell parser unavailable
locally. Failures or missing prerequisites are incomplete, never a pass.
