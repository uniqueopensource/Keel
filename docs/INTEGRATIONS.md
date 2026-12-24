# Keel local integrations (reference candidates)

These are **unpublished source candidates**. They extend the local metadata
reference and do not grant an editor, CI job, or coding agent authority to
execute project instructions.

## Visual Studio Code: inspect local metadata

`integrations/vscode/` contains the source for an explicitly invoked,
read-only desktop extension command: **Keel: Inspect Local Metadata**.

- A folder chooser selects exactly one local (.keel) directory.
- The inspector reads only fixed, supported JSON-compatible metadata records:
  `config.yaml`, `architecture.yaml`, `run.yaml`, `state.yaml` and
  `progress.yaml`; configuration is required. The other four records can
  be absent.
- It outputs only known language labels, counts, fixed state/status labels,
  and whether the recorded observation marked itself complete. This is **not**
  proof that the underlying source is current, correct, or secure.
- It does not read memory, evals, playbooks, policies, links, agent instructions,
  environment files, credentials, or other project paths. It never displays
  command text, notes, filenames, raw environment names/values, other free text,
  or parse-error fragments.
- It rejects unsupported schemas, files over 1 MiB, non-regular files, symlinks
  and hardlinks in the files it reads, and nonlocal selections.
- No terminal, process, network request, repository-supplied callback execution, Git mutation,
  external write, workspace scan, or automatic startup activation.
- Manifest disables untrusted and virtual workspaces. The local path validation
  is a conservative application check, not an operating-system isolation
  boundary. Do not use it as a sandbox for hostile concurrent filesystem changes.

### Qualification

The extension's actual command callback is exercised with a deterministic mock
of VS Code's registration, folder-selection and output interfaces. The real
metadata inspector reads synthetic filesystem fixtures. These tests confirm
the local read path, bounded display, generic errors, no file changes in the
fixtures, and rejection of links, invalid schemas and oversized input. Run:

```sh
node --test tests/integrations.test.ts
```

[Actual Extension Development Host run](https://github.com/uniqueopensource/Keel/actions/runs/51504736068) verified extension discovery, activation, native command callback and native output channel on Windows x64/ARM64 and macOS Intel/Apple Silicon at pinned VS Code 1.151.1. The synthetic chooser is not a native picker test. The stock Linux archive runs stopped at the editor's own sandbox preflight. The later [Linux x64](https://github.com/uniqueopensource/Keel/actions/runs/51506640616) and [Linux ARM64](https://github.com/uniqueopensource/Keel/actions/runs/51507331594) signed-package retests both passed with the stock sandbox enabled. Combined, all six native hosts have actual PASS evidence. The approved disposable ARM64 installation required only one checksum-verified Ubuntu xdg-utils package in addition to Microsoft Code. Native-picker and VSIX install tests remain open. The manifest **template** deliberately omits the release version and
publisher identity. It is not installable or publishable as-is. Before any
distribution, select the approved publisher and version, prepare a manifest
with those explicit values, license and inspect the exact VSIX payload, then
test installation and the actual command in genuine desktop VS Code.
Marketplace admission and Open VSX are separate gates.

No auto-loading of agent instructions, MCP integration, VS Code publishing,
JetBrains plugin, or external service is implemented or implied.

## CI: local, read-only verification example

The reviewed local entry point is:

```sh
sh integrations/ci/verify-local.sh
```

It invokes the Keel CLI on its **bundled example only**, using the existing
Node runtime and no dependency installation. It propagates the real CLI result
and fails if observed metadata drift is detected.

`integrations/ci/verify-example.yml` is an inactive sample for the repository
that owns the reviewed Keel source—not an installed or hosted action. It uses
an explicit manual trigger, read-only contents permission, no checkout
credential persistence, and a fixed local verification command. Review and
replace the placeholder with an approved immutable checkout action revision,
confirm the target runner's runtime, and perform a hosted qualification before
installing it. Do not run modified/untrusted pull-request code with credentials
or repository write permissions. No PR generation, comment, badge, GitHub App,
deployment, publishing or organization automation is provided.

The sample intentionally does not claim verified PR enforcement or marketplace
distribution. Such integration would require a trusted verifier artifact,
independent qualification and the repository owner's specific configuration.
