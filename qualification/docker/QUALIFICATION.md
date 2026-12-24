# Keel 0.1.0 container candidate (not published)

The build pins Docker Official Node 24.24.0 Debian Bookworm slim multi-platform
index `sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`.
The independently queried registry's Linux descriptors are:
- amd64: `sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0`;
- arm64/v8: `sha256:d7c0d0e26a08caae4633b9be54935402065f0fa12746fbeabc4ce59a2e19c365`.

Only the first-party public Keel 0.1.0 portable asset is used:
https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz
57,552 bytes, SHA-256 `33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78`.
Source revision `dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc`.
The separate unpack stage checks the digest before extracting and copies only
root-owned, non-writable application files to the runtime image. No package
installation, external scripts, command execution from project metadata, service,
port exposure, account credentials, or build secrets. Runtime entry point is the
fixed compiled Node CLI, UID/GID 1000, and default command is help. This is a
non-root-default image, not a sandbox or a guarantee that user-supplied Docker
options cannot override its settings. Network isolation is enforced by the
qualification run flags, not an immutable Dockerfile network policy; for local
use explicitly set `--network none`.

## Local evidence

Exact archive digest, file count/type, and archived CLI help/init/verify/query/
resume/drift/update/verify passed in an isolated Linux x64 Node24 layout with
application files read-only. Docker and Podman engines are not installed in
the attached computer. Dockerfile static constraints, Bash syntax and workflow
YAML checked locally. This is not an image build, actual container smoke,
security audit, registry publication or proof of all runtime platforms.

## Bounded hosted qualification

Place these reviewed candidate files under `qualification/docker/` in the
exact authorized public source repo, and the provided manual-only workflow in
`.github/workflows/`. The workflow has read-only checkout permission, official
pinned checkout action, standard native Ubuntu24.04 x64/ARM64 runners, 12-minute
job cap and no credentials or publish step. Use free standard runner capacity
only after parent authorization. It explicitly fails incomplete if Docker
is unavailable or not a native local Unix daemon; no privileged bootstrap.

The test checks candidate files, fetches exact first-party asset and compares
release SHA/byte count and archive members, verifies the pinned official base's
native descriptor from the exact immutable official raw OCI index (its raw SHA-256
and registry digest header must both match; the CLI manifest is diagnostic),
pulls only that base digest, creates a narrow build context
and builds with network-disabled RUN steps. It inspects image user/entrypoint/
labels and actual container security settings (network none, read-only rootfs,
capability drop, no-new-privileges, no host devices or bind mounts for the
configuration probe), checks actual native node version, non-root UID/GID, and
lack of non-loopback network interfaces. It then mounts only a new synthetic
fixture and exercises installed CLI help, init/verify/query/resume, semantic drift
exit 1, update and verification, checks an outside sentinel unchanged, and
removes only the locally created image tag. No image push or login is involved.

Runtime smoke options in the test: `--network none --read-only --cap-drop ALL
--security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs
/tmp:rw,nosuid,nodev,noexec,size=16m`. A writable mount is provided only for the
explicit disposable test fixture. Exact container build and both native run
markers are required before any publication can be considered. Do not claim
Windows/macOS container image support: this candidate uses Linux containers.

## Publication not included

GHCR and Docker Hub are distinct publishing steps after a tested container
artifact. Each requires separately verified account/namespace permissions,
registry visibility and user approval. Never request credentials in this test.
The container digest is unknown until actual build; no claimed published image.

Official references: https://docs.docker.com/build/building/best-practices/
https://docs.docker.com/engine/network/drivers/none/
https://docs.docker.com/reference/cli/docker/container/run/
https://docs.docker.com/reference/cli/docker/image/pull/
