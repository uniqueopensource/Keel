# Local portable packaging

Build the versionless, local portable archive using the available Node 24
compiler. The build requires no npm dependencies, credentials, network access,
registry login or project version change.

```bash
node packaging/build.mjs --output /path/to/Keel-portable.tar.gz
```

The parent directory must already exist and a destination archive must not
exist: the builder refuses to overwrite it. The archive is deterministic for
identical source, documents, Node/zlib build and compression options. Its
ordered USTAR paths, normalized permissions, owner IDs, timestamps and gzip
header are fixed. The build returns archive byte count, entry count and SHA-256
for comparison. This is a local unsigned archive, not a signed public release.

Extract it into an empty directory and invoke the actual compiled entry point
with an installed Node runtime:

```bash
tar -xzf Keel-portable.tar.gz
cd Keel
node bin/keel.mjs --help
node bin/keel.mjs --root /absolute/path/to/a/project verify
```

For PowerShell, use a local unzip/tar utility that supports tar.gz and run
`node bin/keel.mjs --root C:\path\to\project verify`. No installer or elevated
permission is required. The archive does not alter PATH or create global
commands. On POSIX the archive gives bin/keel.mjs executable mode so a direct
invocation is possible when its Node interpreter is on PATH.

## Qualification boundaries

The builder uses Node 24's built-in TypeScript stripping, then rewrites
supported relative TypeScript module import specifiers to ESM .mjs. The
wrapper calls the compiled main directly and does not require native
TypeScript or import.meta.main support at runtime. The portable JavaScript CLI was smoke-tested on Node 24.24.0, 22.24.0 and 20.20.0 across six native hosts; see docs/STATUS.md for the exact runs. Node 20 evidence is legacy compatibility, not a deployment recommendation. No npm
dependencies are bundled; the user's Node installation is still required.

The private root package.json intentionally does not assign a version. npm
registry packages require a valid package name and semver package version;
therefore this archive is not a registry tarball and must not be labelled as a registry package or published. No registration, release, version bump,
Python wheel, Homebrew listing, Docker distribution, OS installer or
signing is included.

The six-host native tests cover Windows extraction and supported file boundaries.
Repository-specific integration, package-manager installation, and signed
release artifacts remain separate gates. Check the verification evidence
rather than assuming support for every environment. The code executes only explicit local review
operations; command plans are not automatically run.

## Offline local npm folder installation

A versionless private staging manifest for the compiled portable CLI was
installed by copy into an empty local project on Linux x64 using Node
24.24.0/npm 11.21.3 with offline mode and lifecycle scripts disabled. The
installed command worked after removing its staging source, including help,
init, verify, query, metadata drift, update and verify again; uninstall
removed both command and package. `npm pack --dry-run --ignore-scripts`
returned `Invalid package, must have name and version` for the versionless
candidate. A proper registry package needs an approved name, version,
packaging and separate install tests; no registry publish occurred.

## Keel 0.1.0 release assets

The [first GitHub CLI release](https://github.com/uniqueopensource/Keel/releases/tag/v0.1.0)
contains `uniqueoss-keel-0.1.0.tgz`, `Keel-portable-0.1.0.tar.gz`,
`Keel-0.1.0-build-recipe.zip`, and `SHA256SUMS`. Unlike the previous versionless
staging candidate, the exact tarball contains the versioned manifest
`@uniqueoss/keel` 0.1.0, zero runtime dependencies or lifecycle scripts,
and an explicit executable `keel` entry. The actual tarball passed offline
install, CLI operations, drift detection, update and uninstall. It remains
available directly from GitHub and is published as [@uniqueoss/keel 0.1.0](https://www.npmjs.com/package/@uniqueoss/keel). The public registry download matched the tested SHA-256 and a clean registry install and CLI help succeeded.
