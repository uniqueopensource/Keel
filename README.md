<div align="center">

<h1><img src="assets/keel-logo.svg" width="34" alt=""> Keel</h1>

**Your codebase, explained in plain files for humans, AI, and CI.**

[Website](https://uniqueoss.com) · [Releases](https://github.com/uniqueopensource/Keel/releases) · [Issues](https://github.com/uniqueopensource/Keel/issues)

[![npm version](https://img.shields.io/npm/v/@uniqueoss/keel?logo=npm&logoColor=white&label=npm&color=CB3837)](https://www.npmjs.com/package/@uniqueoss/keel)
[![Docker pulls](https://img.shields.io/docker/pulls/uniqueoss/keel?logo=docker&logoColor=white&label=docker%20pulls&color=2496ED)](https://hub.docker.com/r/uniqueoss/keel)
[![License](https://img.shields.io/badge/license-Apache%202.0-2EA44F)](LICENSE)

</div>

**npx (Node.js)**

```sh
npx @uniqueoss/keel --help
```

**Windows (PowerShell)**

```powershell
irm https://raw.githubusercontent.com/uniqueopensource/Keel/main/install.ps1 | iex
```

**Windows (Command Prompt)**

```bat
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/uniqueopensource/Keel/main/install.ps1 | iex"
```

**macOS and Linux (Terminal)**

```sh
curl -fsSL https://raw.githubusercontent.com/uniqueopensource/Keel/main/install.sh | sh
```

Works on a computer without Node.js or Python. Everything it needs comes along. Run it again any time to update.

Then run it. If the command is not found, open a new terminal window first.

```sh
keel --help
```

Keel generates `.keel/` inside your repo — a spec of your architecture,
commands, conventions, owners, decisions, memory, templates, playbooks,
evals, workspace links, and policies.

People and tools can read its plain files. Keel verifies supported metadata against the local project.

If Keel helps your team or your coding agent understand a codebase, please [star the repository](https://github.com/uniqueopensource/Keel) so others can find it. Questions and ideas are welcome in [issues](https://github.com/uniqueopensource/Keel/issues), and [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build and test.

### Quick start

```bash
npm install -g @uniqueoss/keel
cd your-project
keel init      # writes .keel/ with starter records
keel doctor    # checks whether known tools are available; does not install them
keel verify --json  # checks supported project metadata and structural drift
```

After `keel init`, the folder looks like this (see the full examples: [Python](examples/python-cli/.keel), [TypeScript](examples/typescript-cli/.keel), and [Go](examples/go-cli/.keel)):

```text
.keel/
  AGENTS.md           instructions for coding agents
  architecture.yaml   components and how they connect
  run.yaml            recorded build, test and run commands
  conventions.yaml    code style and naming rules
  ownership.yaml      who owns which paths
  gotchas.yaml        known traps
  decisions/          architecture decision records
  memory/             append-only session notes and checkpoints
  playbooks/          step-by-step plans for common changes
  policies/           review-only policy checks
  evals/              reported evaluation records
```

> **Tested local release.** Verification means specific observed file, manifest and
> schema checks, not a proof of all code behavior or security. Commands and
> playbooks are plans for human review, never automatically executed. No
> account, network, daemon, or agent integration is needed for local inspection.

### Run with Docker

No Node.js needed. From your project folder:

```sh
docker run --rm -v "${PWD}:/workspace" uniqueoss/keel:0.1.0 init
docker run --rm -v "${PWD}:/workspace" uniqueoss/keel:0.1.0 verify
```

`doctor` checks for tools inside the container instead of on your computer, so `verify` is the useful follow-up command in Docker. The command is the same in Bash, zsh and PowerShell. The container runs as user 1000, so on Linux that user needs write access to the folder.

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

<!-- CONTRIBUTORS:START -->
<h2>Contributors <a href="https://github.com/uniqueopensource/Keel/graphs/contributors"><img src=".github/contributors/count.svg" alt="17" height="20" align="top"/></a></h2>
<p>
  <a href="https://github.com/KPhanindraReddy" title="KPhanindraReddy"><img src=".github/contributors/kphanindrareddy.svg" width="40" height="40" alt="KPhanindraReddy"/></a>
  <a href="https://github.com/Murtuza-Chawala" title="Murtuza-Chawala"><img src=".github/contributors/murtuza-chawala.svg" width="40" height="40" alt="Murtuza-Chawala"/></a>
  <a href="https://github.com/chenhuaicy" title="chenhuaicy"><img src=".github/contributors/chenhuaicy.svg" width="40" height="40" alt="chenhuaicy"/></a>
  <a href="https://github.com/Beehtrix" title="Beehtrix"><img src=".github/contributors/beehtrix.svg" width="40" height="40" alt="Beehtrix"/></a>
  <a href="https://github.com/SaltGardenia" title="SaltGardenia"><img src=".github/contributors/saltgardenia.svg" width="40" height="40" alt="SaltGardenia"/></a>
  <a href="https://github.com/4onv" title="4onv"><img src=".github/contributors/4onv.svg" width="40" height="40" alt="4onv"/></a>
  <a href="https://github.com/claude" title="claude"><img src=".github/contributors/claude.svg" width="40" height="40" alt="claude"/></a>
  <a href="https://github.com/Nitjsefnie" title="Nitjsefnie"><img src=".github/contributors/nitjsefnie.svg" width="40" height="40" alt="Nitjsefnie"/></a>
  <a href="https://github.com/Dileepreddy93" title="Dileepreddy93"><img src=".github/contributors/dileepreddy93.svg" width="40" height="40" alt="Dileepreddy93"/></a>
  <a href="https://github.com/durgeshmatam" title="durgeshmatam"><img src=".github/contributors/durgeshmatam.svg" width="40" height="40" alt="durgeshmatam"/></a>
  <a href="https://github.com/rickyjohndeluna-sys" title="rickyjohndeluna-sys"><img src=".github/contributors/rickyjohndeluna-sys.svg" width="40" height="40" alt="rickyjohndeluna-sys"/></a>
  <a href="https://github.com/Tushar7777op" title="Tushar7777op"><img src=".github/contributors/tushar7777op.svg" width="40" height="40" alt="Tushar7777op"/></a>
  <a href="https://github.com/uniplanck" title="uniplanck"><img src=".github/contributors/uniplanck.svg" width="40" height="40" alt="uniplanck"/></a>
  <a href="https://github.com/Luffyfan789" title="Luffyfan789"><img src=".github/contributors/luffyfan789.svg" width="40" height="40" alt="Luffyfan789"/></a>
  <a href="https://github.com/Phoenix0531-sudo" title="Phoenix0531-sudo"><img src=".github/contributors/phoenix0531-sudo.svg" width="40" height="40" alt="Phoenix0531-sudo"/></a>
  <a href="https://github.com/Sinchu-xD" title="Sinchu-xD"><img src=".github/contributors/sinchu-xd.svg" width="40" height="40" alt="Sinchu-xD"/></a>
  <a href="https://github.com/SuNeK9" title="SuNeK9"><img src=".github/contributors/sunek9.svg" width="40" height="40" alt="SuNeK9"/></a>
</p>
<!-- CONTRIBUTORS:END -->
