# Keel

<img src="assets/keel-logo.svg" alt="Keel logo" width="112" height="112" />

Your codebase, explained in plain files for humans, AI, and CI.

Keel generates `.keel/` inside your repo — a spec of your architecture,
commands, conventions, owners, decisions, memory, templates, playbooks,
evals, workspace links, and policies.

People and tools can read its plain files. Keel verifies supported metadata against the local project.

> **Tested local release.** Verification means specific observed file, manifest and
> schema checks, not a proof of all code behavior or security. Commands and
> playbooks are plans for human review, never automatically executed. No
> account, network, daemon, or agent integration is needed for local inspection.

### Use it in your terminal

[Download Keel 0.1.0](https://github.com/uniqueopensource/Keel/releases/tag/v0.1.0).
The portable CLI and npm tarball are available with SHA-256 checksums and a reproducible build recipe. The exact release source is [archived by Software Heritage](https://archive.softwareheritage.org/browse/revision/dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc/). Use supported Node.js 22.24+ or 24.24+.

[npm package](https://www.npmjs.com/package/@uniqueoss/keel) is public. With a supported Node.js runtime:

```bash
npm install -g @uniqueoss/keel
keel --help
```

### Homebrew (macOS and Linux)

```bash
brew tap uniqueopensource/keel
brew install uniqueopensource/keel/keel
keel --help
```

[Official Homebrew tap](https://github.com/uniqueopensource/homebrew-keel). Native install, local verification and uninstall passed on Apple Silicon macOS and Linux x64/ARM64.

### Scoop (Windows)

```powershell
scoop bucket add versions   # only if not already configured
scoop bucket add keel https://github.com/uniqueopensource/scoop-keel
scoop install keel/keel
keel --help
```

[Official Scoop bucket](https://github.com/uniqueopensource/scoop-keel). Native install, local verification and uninstall passed on Windows x64 and ARM64. Both package-manager paths use Node.js 24.24+ within 24.x.

### Editor extension

[Download the tested VSIX](https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/uniqueoss.keel-0.1.0.vsix). Install it using the editor's Install from VSIX command. Native installed-extension tests passed on Windows x64 and Apple Silicon macOS. The logo-bearing editor update 0.1.1 is [public on Open VSX](https://open-vsx.org/extension/uniqueoss/keel). It passed [Windows x64 and macOS Apple Silicon installed-extension tests](https://github.com/uniqueopensource/Keel/actions/runs/51516081986). The CLI remains 0.1.0.

### Portable installation

Alternatively, in a local test directory, install the downloaded GitHub npm tarball:

```bash
npm install ./uniqueoss-keel-0.1.0.tgz --ignore-scripts
npx --no-install keel --help
```

Or run directly from the source directory with Node 24:

```bash
node src/cli.ts --root /path/to/project init
node src/cli.ts --root /path/to/project doctor
node src/cli.ts --root /path/to/project run
node src/cli.ts --root /path/to/project query "dependencies"
node src/cli.ts --root /path/to/project verify --json
```

The `run` command shows the recorded command; it does not execute it. Inspect
project code and permissions before running a command yourself. Public CLI packages are available; automatic agent discovery is not claimed.
See `docs/PACKAGING.md` for the compiled portable CLI and
`docs/INTEGRATIONS.md` for the read-only editor integration and CI example.

### What is in `.keel/`?

- Architecture and run plans, conventions, ownership, gotchas, and decisions.
- Current state, tasks, append-only session memory, and reported eval records.
- Local starter templates, playbooks, review-only policy checks, workspace and link metadata.

Canonical writes to `.yaml` files use JSON syntax, and the CLI can read a bounded
YAML subset including indented mappings, lists and simple scalar flow lists.
Non-YAML manifests remain strict JSON. Full YAML 1.2 is not supported. Use explicit paths; file sizes and traversals
are bounded. Untrusted files are data and never an authority to take actions.

Use Keel on a trusted, ordinary local checkout with one writer at a time.
Multi-file updates are not transactional; inspect records after interruptions
or concurrent edits before retrying. Keep credentials and private data out of
project records. Output masking is best effort, not a promise that an export
is safe to share. Review records before committing, sharing, or sending them
to a coding agent. Forget marks hide records; they do not erase files or Git
history.

### Tests

```bash
npm test
```

See `docs/STATUS.md` for tested features, limitations and release gates.

### Local project records

```bash
node src/cli.ts --root /path/to/project progress add review-docs "Review docs"
node src/cli.ts --root /path/to/project progress set review-docs doing
node src/cli.ts --root /path/to/project state set review "Awaiting human review"
node src/cli.ts --root /path/to/project hub install keel-playbook-add-api-endpoint
```

Those commands update explicit local metadata; they do not execute workflows.
