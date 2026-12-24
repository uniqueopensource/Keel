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
TypeScript or import.meta.main support at runtime. This is a JavaScript
compatibility candidate intended for Node 20+; compiler/subprocess tests on
Node 24 do not constitute actual Node 20 or 22 qualification. No npm
dependencies are bundled; the user's Node installation is still required.

The private root package.json intentionally does not assign a version. npm
registry packages require a valid package name and semver package version;
therefore this archive is not a fake npm package and must not be labelled as
npm install-tested or published. No registration, release, version bump,
Python wheel, Homebrew listing, Docker distribution, OS installer or
signing is included.

Actual native Node 20 and 22 tests on Linux/macOS/Windows, Windows extraction
and path behavior, and repository-specific integration remain separate
release gates. Check the portable archive's test results rather than
assuming universal support. The code executes only explicit local review
operations; command plans are not automatically run.
