# Keel 0.1.0 scratch container candidate — local qualification only

This is a deliberately reduced-distribution **candidate** for the existing
Keel CLI release. It must not be called published or production-qualified.
The Keel CLI version and portable release remain unchanged.

The first stage derives runtime files from the exact public pinned official
Node 24.24.0 Bookworm slim index. The final stage is FROM scratch with one
filesystem COPY of **only** the selected staging root. This is not removing
Yarn/Corepack files in an overlay: the final image must have no inherited
official-base filesystem layers. The staging program verifies every file
by size, SHA-256, canonical source path and destination allowlist before writing.

## Exact provenance and content

- Existing Keel portable SHA-256:
  33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78.
- Official Node index:
  sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202.
- Exact Linux AMD64 and ARM64 manifest digests, ELF PT_INTERP and recursively
  resolved DT_NEEDED graph, every copied runtime file path/byte count/SHA-256,
  and Debian binary/source package owner/version are recorded in
  scratch-runtime-manifest.json. Both platform images' five raw layer
  hashes were checked. Static ELF inspection was done with readelf; no
  binary was executed during discovery. Package ownership comes
  from the image's installed status and dpkg package file lists.
- Each architecture staging manifest contains 33 selected files: Node
  executable, exact ELF loader and shared libraries (including local NSS
  files module), UTC timezone data, selected component notices and common
  license texts. The four actual Debian binary packages are libc6, libgcc-s1,
  libstdc++6 and tzdata; common license texts also come from the Debian base.
  Source package versions (glibc, gcc-12 and tzdata, plus base-files for common
  notices) exist in the previously verified public Debian/Node source bundle.
  Node executable uses its exact official source and matching license.
- [Corresponding Debian/Node source and notices](https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-0.1.0-debian-node-source-and-notices.zip),
  SHA-256 5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9.
  Its README describes original full-base Yarn/Corepack audit gaps. This
  candidate is a different image design: it aims not to distribute those
  binaries, npm, shell or package-manager layers at all. Native actual
  image verification must substantiate that property. This is not a
  legal audit or blanket redistribution compliance claim.

No runtime image binary, official layer, source archive mirror, or user data
is included in this candidate kit. The included small Keel portable archive
is the exact existing public first-party release. The rootfs and synthetic
verification fixtures were kept only in the private temporary workspace.

## Build candidate locally (Linux container engine)

Native Docker Engine on Linux AMD64/ARM64, or Docker Desktop using Linux
containers, can build this recipe. Cross-architecture Docker Desktop/Windows/
macOS are not specifically qualified. The builder runs a native Node check.

    sha256sum -c CANDIDATE-SHA256SUMS
    printf '%s  %s\n' '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78' 'Keel-portable-0.1.0.tar.gz' | sha256sum -c -
    docker pull node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
    DOCKER_BUILDKIT=1 docker build --network none --pull=false -t keel-scratch-local:0.1.0 .
    docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m keel-scratch-local:0.1.0 --help

The runtime is a fixed CLI Node entrypoint, user UID/GID1000, no shell and no
package manager. When needed, bind mount only an explicitly selected trusted
project directory at /workspace; write commands require suitable directory
access for UID/GID1000. Do not mount host Docker socket, home/credentials, or
unrelated files. Network and rootfs isolation flags are runtime options, not
an unalterable container policy. This is not a sandbox. No MCP server is
included in the unchanged Keel CLI archive.

## Verification still required before any remote publication

qualify-scratch-local-runner.sh is an inert, local candidate test recipe,
restricted to explicitly authorized disposable native GitHub Actions runners.
It is **not** a GitHub workflow, and nothing has been dispatched or published.
The owner must approve the exact reviewed files and native amd64/arm64 test
jobs separately before using them. No credentials, package-write permissions,
push, registry visibility changes or paid usage belong in this qualification.

Both actual native Linux Docker tests must build from the exact candidate
files and pinned base, then inspect the saved image: final filesystem layer
count, config identity and diffID, every expected file digest/mode/owner,
no inherited base diffIDs, no symlinks/devices/extra files, no Yarn/Corepack/npm
or shells, and exact runtime hardening options. Then execute actual Node
entrypoint, UID/GID/passwd/NSS, UTC, network-offline and read-only rootfs tests,
plus init/verify/query/resume/drift/update and sentinel on a disposable
Unicode mount. Local staging and direct-loader smoke do not substitute
for these actual native Docker checks. See LOCAL-RESULTS.md.

Before any later registry push: finish independent notice/source review for
the actual final image, qualify exact same-tested image provenance, verify
registry namespace/permissions/free storage (including Actions artifacts), and
confirm public visibility and anonymous digest pull/smoke before claiming live.

Rediscovery script discover-pinned.py is provided for provenance audit, not
the normal build. It makes bounded anonymous reads of exact public pinned
official layers, uses readelf on selected files without executing them, and
writes private analysis/base-fixtures plus the manifest. Run only in a fresh
isolated copy of the recipe directory with the exact verified existing source
bundle supplied as the sole argument; no external workflow or account
credentials are needed. The original discovery used byte-identical local
evidence; the portable source-bundle input equivalence was verified.
