# Local scratch-candidate evidence — not a container qualification

- Verified exact immutable official OCI index and both native-platform manifest
  bytes; hashed all five layers for each target, verified image config.
- Static ELF graph resolved on both architectures from exact binary/library
  bytes and original image paths; no unresolved DT_NEEDED or RPATH/RUNPATH.
  PT_INTERP includes /lib64/ld-linux-x86-64.so.2 or /lib/ld-linux-aarch64.so.1.
  Copied Node and nine library/loader destinations per architecture (including
  duplicate loader bytes in the interpreter and SONAME paths and libnss_files),
  UTC data and notices. Only libc6, libgcc-s1, libstdc++6 and tzdata are copied
  Debian runtime packages; common license texts from base-files are also
  included. All selected source package versions have verified source
  archives in the existing public Debian/Node source bundle.
- Exact source fixture staging passed for both architectures: 33 runtime
  files each, AMD64 133,201,141 bytes; ARM64 129,239,149 bytes, before the
  portable Keel archive and synthesized files. No Yarn, npm, Corepack,
  shell or package-manager files copied. Actual compressed image sizes
  have not been measured.
- AMD64 direct local ELF loader --list, with its own staged library paths
  and inhibited cache, resolved only those staged shared libraries and
  kernel vDSO. Executed official native Node 24.24.0: architecture x64,
  UID 1000, UTC and Unicode smoke passed. Exact Keel CLI help, init,
  verify, query, resume, semantic drift exit 1, update, reverify and outside
  sentinel all passed on an isolated synthetic Unicode fixture. These
  were not chroot or Docker runs: host /etc, /proc and network namespaces
  were not isolated. ARM64 executable not run locally.
- Four deliberately invalid manifest copies (wrong content hash, outside
  source, unexpected npm destination, missing DT_NEEDED library) rejected
  before any output root creation.
- Synthetic saved-image verifier (not Docker) passed 73 expected regular
  files / 29 directories, one synthetic layer, exact synthetic config and
  raw diffID, and rejected an injected unexpected npm file. Root ownership
  in that synthetic tar was modeled, not observed in actual Docker.
- JavaScript, Python and Bash syntax checked. The actual scratch image
  docker build, runtime filesystem metadata, UID/passwd/NSS, namespace
  isolation, both native Docker runs, actual compressed image size, registry
  publication and independent legal or security qualification remain unverified.

No external workflow was created or run, no public branch or release changed,
and no container or additional asset published during this candidate work.
