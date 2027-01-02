# Keel qualification status

Expanded local source reference, not a production release. Source tests passed with Node 24.24.0 on six native hosts; see the run evidence below. Generated `.yaml` records are JSON; the CLI accepts a bounded block-YAML subset. No account,
network, runtime dependencies, build process, or service is required for the
local reference CLI. The CLI has a public GitHub 0.1.0 pre-release and a public npm package. Six native editor host tests passed; native folder-picker and packaged marketplace installation remain unqualified.

## Requested 150 features: scope ledger

| Feature IDs | Current scope | Qualification |
|---|---|---|
| F001–F003 | Bounded Python, Node, Go file/manifest observations and heuristics | Repository observation skips ignored directories such as `vendor` and `build` before applying the 2,000-file limit; inspected directory entries remain bounded at 20,000. Locally tested; explicit Go `// indirect` requirements carry an optional `indirect: true` flag; not universal detection. From `pyproject.toml` the names and versions in `project.dependencies`, `project.optional-dependencies` and `dependency-groups` are read, a URL is never recorded and a path is left out; elsewhere in that file, such as in Poetry tables, only six known names are found |
| F004–F005 | Declared test/build command plans | Locally tested; explicit supported packageManager (npm, pnpm, yarn or bun) takes priority, otherwise bun.lock/bun.lockb select Bun with a frozen install flag when present; conflicts reported and unsupported declarations omit Node plans; Yarn locks use a frozen install flag from the declared major or lockfile format, with a compatibility flag when unknown; bun is among the fixed executable names doctor checks; no command execution |
| F006–F008 | Literal environment names and local import relationships for supported Python/JS/TS/Go forms | Tested bounded lexical observations, including multiline static JS/TS imports and re-exports, bare literal CommonJS require calls, [path aliases from `tsconfig.json`](FORMAT.md#local-typescript-path-aliases), [Python import lists and relative submodules](FORMAT.md#local-python-imports) with aliases, and [multi-file Go packages](FORMAT.md#local-go-package-imports), in JS/TS files with divisions, regular expressions, templates and JSX; no external service inference, values, or semantic parser |
| F009–F012 | Architecture, run, conventions, owner metadata | Local generation; `init` validates generated records before writes and allows a retry after correcting invalid metadata; filesystem interruptions remain non-transactional; no Git blame identity verification |
| F013 | Decisions inferred from PR/commit history | Not implemented |
| F014–F025 | Plain local notes/spec directories, state, progress, links, config | Tested; explicit state/task and decision records now editable |
| F026–F030 | Paths, schemas, declared metadata drift, JSON result | `verify` lists up to three names per group of added or removed modules or packages and counts the rest. Regression tests added, coordinator run pending. |
| F031–F035 | Reviewable local run/test/build/deploy plans | Deliberately non-executing; no environment injection |
| F036–F039 | Deterministic factual query and source attribution | Tested for supported questions; no general LLM |
| F040–F044 | Conservative update with generated markers and conflict preservation | Tested. After reviewing all conflicts, use `keel update --keep-local` to retain manual plans and fields, refresh generated snapshots, then run `keel verify`. |
| F045–F050 | JSON/Markdown export and context with best-effort masking, recent memory, resume | Tested locally; not model-specific optimization |
| F051–F061 | Append-only memory/checkpoint, next notes, handoffs, forget marks, merge review plan | Tested local records; no Git commit/tag, destructive deletion, automatic merge, or cross-agent guarantee |
| F062–F065 | Schema and cross-reference lint on bounded JSON/YAML data | Tested; 17 interoperable Draft 2020-12 schemas, not full YAML 1.2 |
| F066 | Metadata diff | Tested, not Git history diff |
| F067–F068 | Prerequisite plan and fixed-tool presence check via doctor | Tested; no version probe, launch or auto-install |
| F069 | Supported local import edges, declared dependencies and path graph data | Tested; no semantic graph proof or graphical UI |
| F070–F071 | Watch/guard | Not implemented; no automatic hooks or daemon |
| F072–F074 | Local template list/show/search | Tested |
| F075–F076 | Remote import/publication | Not implemented |
| F077–F083 | Ten local starters, initialization, diff/update preview | Tested schema generation; no overwrite/merge, dependency installation or universal framework build claim |
| F084–F088 | Review-only playbooks, list/show/run/add/new | Tested; no step execution |
| F089 | Playbook publication | Not implemented |
| F090–F092 | Search, validated checklist format, thirteen built-ins | Tested |
| F093–F098 | Eval records, list/show/compare/report | Tested; provenance user-reported, not independent evidence |
| F099–F106 | Explicit local workspace and member verification/checkpoint/resume | Tested three-repo drift; local notes only |
| F107–F112 | Local and pinned inert remote reference metadata, graph | Tested local validation, no remote fetch/cache |
| F113–F117 | Typed policy listing, definition, validation | Tested; no unrestricted rule runtime |
| F118 | Ownership, paths, drift, explicit synthetic marker detection | Partial; no general secret/license audit or compliance certification |
| F119–F123 | Bundled catalog browse and explicit local install | 23 local entries; copy bundled starter or review-only playbook, no remote Hub/publish/HTTP |
| F124–F127 | Built-in heuristic Python/Node/Go observations | Tested; extensible adapter interface/tree-sitter not implemented |
| F128–F135 | Local read-only CI script and inactive reviewed workflow sample | Local verify passes; no hosted Action/App/badge publication |
| F136 | Plain Markdown reference guidance | Generated and tested |
| F137–F139 | Automatic agent loading, MCP/HTTP | Not implemented or verified |
| F140–F144 | Command help, JSON, quiet/verbose, explicit template confirmation, statuses | CLI smoke-tested, including bounded suggestions for close command typos; not every interactive/usage shape meets original requirements |
| F145–F149 | Native portability and direct use | Six native hosts verified for source Node 24 and portable Node 24/22/20; registry and editor installations remain unqualified |
| F150 | Template guidance | Recommends reviewed starters only when the operator requests them; no coercion or forced agent behavior |

## Definition-of-done evidence

- Python, Node and Go fixtures initialize and verify locally; ten starters all initialize.
- Node import observation resolves explicit `.js`, `.mjs` and `.cjs` paths to a unique compatible TypeScript source when the exact file is absent; ambiguous matches are omitted.
- Synthetic Node manifests verify Angular, Nuxt, Astro, Remix, SolidStart and Hono framework labels, including sorted and deduplicated output from multiple dependency groups; this does not install or run those frameworks.
- Actual CLI tests verify metadata drift, preserve authored records, and check that a command plan does not execute a test script.
- Plain terminal initialization reports observed languages, frameworks, source count, warnings and next commands. Redirected output and `--json` retain the structured result; `--quiet`, `--verbose` and template initialization retain their existing output behavior.
- Three workspace members tested with one deliberately drifted member.
- Built-in catalog has ten starters and thirteen review-only playbooks. Catalog browsing and copying exact bundled entries work offline.
- Portable compiled CLI extracts and runs from a clean folder, with repeated archive hashes matching. Tests check that `keel --version` prints the same version in the source and extracted CLIs. Removed runtime TypeScript requirement; Node 20/22 compatibility smoke tested on all six hosted native platforms.
- 17 JSON schemas validated with an existing local standards validator (44 good/32 invalid fixtures). Restricted YAML parser and actual CLI document reads tested.
- Read-only VS Code inspector candidate passes mock command, genuine filesystem and six native editor host tests; see below. Local CI entry point verifies the updated example.
- Example Python CLI executed separately against synthetic data; project memory and a local checkpoint were recorded and resumed. No claim of three model sessions or context reduction.
- Local eval records distinguish user reports from independent verification. No command execution, deployment, package install, Git hook, Git write, external networking, remote imports or agent orchestration.

## Release gates still open

Independent review, full YAML and parser qualification, native desktop editor checks,
documented agent integrations, reproducible published
artifacts, registry rights/name checks, package-manager and GitHub Actions acceptance,
public project showcase, measured real-agent context savings, and all external
hosting/publication. Any additional execution feature requires explicit user control
and a separate security design/review; do not treat local data as permission.

## Qualification continuation (24 December 2026)

- Native Linux x64, Node 24.24.0: **94 source tests passed, zero skips**. The strict
  host probe confirmed file and directory symbolic links and hardlinks.
- Final compiled portable archive: SHA-256
  `7d6eed37b862c9275f3346d86257ba9ee4a47bda877e011054cbc7bce704ccff`;
  deterministic repeated build and actual extracted CLI boundary smoke both passed.
- Two editor-host *staging* tests passed. No genuine desktop editor was available.
- Independent local boundary review added canonical read/write checks, temp-file
  cleanup tests and malformed-record handling. No independent security certification;
  concurrent changes and multi-document crash recovery remain limitations.
- At this earlier local checkpoint, the six-host candidate had not run yet. See the subsequent hosted results below.

## Hosted test evidence (24 December 2026)

The first [six-host run](https://github.com/uniqueopensource/Keel/actions/runs/51497875632)
completed against source commit `07f567a08ad0934c0c1da0c914f5c516109690b1` (only the
workflow trigger differed on the test branch). All six hosts built identical
portable archives twice within each host, and the actual compiled CLI passed
Node 24.24.0, 22.24.0 and 20.20.0 smoke and file-boundary checks on each host.

| Host | Source suite (Node 24) | Portable CLI on Node 24, 22 and 20 |
|---|---|---|
| Linux x64 | 94 pass, 0 skip | PASS |
| Linux ARM64 | 94 pass, 0 skip | PASS |
| Windows x64 | 93 pass, 1 skip | PASS |
| Windows ARM64 | 93 pass, 1 skip | PASS |
| macOS Intel | 93 pass, 1 skip | PASS |
| macOS Apple Silicon | 93 pass, 1 skip | PASS |

The four jobs with an unavailable independent Python JSON Schema validator
remain incomplete, not passed. The workflow now includes a pinned isolated
validator provisioning candidate; a new hosted test is required to verify
that it works on every host. Node 20 is legacy compatibility evidence, not a
recommendation to deploy an unsupported runtime. Native desktop editor testing,
independent review, external registry installations, and other production gates
remain outstanding. This is source availability, not a versioned release or a
production certification.

## Hosted validator retest

[Run 51499431153](https://github.com/uniqueopensource/Keel/actions/runs/51499431153)
passed all 94 source tests on Linux x64, Linux ARM64 and Windows x64.
All six portable builds and all 18 host/runtime smoke checks passed again.
Windows ARM64 failed during CPython setup after the runner's cached native
3.13.17 was removed while selecting 3.13.11. Both macOS jobs stopped at the
validator's interpreter preflight; the likely cause is its universal2
platform tag. No source-suite results were obtained for those three jobs.
The next candidate will use the exact observed Windows ARM64 cache and
allow a Darwin universal2 tag only when native machine and 64-bit checks
also pass. The interpreter version check and wheel hash lock remain strict.
A targeted three-host retest is needed; no production certification claimed.

## Native CLI verification completed

[Targeted run 51500235805](https://github.com/uniqueopensource/Keel/actions/runs/51500235805)
passed all three remaining native source suites (exact branch commit
`063e56673be44fe4669ae5783f9c9626515e5438`). Together with the earlier successful
jobs in run 51499431153, the unchanged CLI implementation achieved:

| Target | Node 24 source suite | Portable Node 24, 22 and 20 |
|---|---|---|
| Linux x64 | 94 pass, 0 skip | All pass |
| Linux ARM64 | 94 pass, 0 skip | All pass |
| Windows x64 | 94 pass, 0 skip | All pass |
| Windows ARM64 | 94 pass, 0 skip | All pass |
| macOS Intel | 94 pass, 0 skip | All pass |
| macOS Apple Silicon | 94 pass, 0 skip | All pass |

Total: 564 passing source test instances across six hosts, zero failures or
skips in these successful suites, and 18 passing host/runtime portable
smokes. Actual native link probes and the independent schema test passed on
every host. These are combined results from two separate workflow runs,
not a claim that the earlier full-matrix workflow itself passed.
The later changes are confined to validator setup and documentation; the
Keel application implementation and source test files were unchanged.
No native editor, package registry, broad agent integration, or independent
production security certification is implied. The GitHub source is public;
no versioned package release has been made.

## Offline npm install and native editor evidence

A temporary versionless private package was copied into a clean local npm
project with offline installs and lifecycle scripts disabled. On Linux x64,
Node 24.24.0/npm 11.21.3, the copied installed `keel` command passed help,
init, verify, query, detected deliberate metadata drift, updated and verified,
and uninstalled cleanly. This does not qualify a registry tarball. npm pack
correctly rejected the versionless package; no release version was assigned.

[Editor run 51504736068](https://github.com/uniqueopensource/Keel/actions/runs/51504736068)
used the stock VS Code 1.151.1 editor at official commit
`5333c1dd678257d8b3d71cbd683e0923ad2d3d0d` and exact per-platform archive hashes.
Windows x64 and ARM64, macOS Intel and Apple Silicon all produced actual
native host PASS records for extension discovery, activation, registered command,
production callback through the native command service, and output channel.
Linux x64/ARM64 stock portable archives failed at the editor's own sandbox
preflight before the extension ran. No sandbox was disabled. Windows checkout
CRLF line endings account for the observed differences from the macOS source
file hashes; the original Git blobs and CRLF transforms both matched.
The test chose a synthetic temporary folder instead of opening the native
picker. No marketplace install, native picker or production certification
is implied. The two Linux stock archive jobs remained incomplete at that checkpoint; the signed package retests below complete the native host checks.

## All six native editor hosts verified

[Linux retest 51506640616](https://github.com/uniqueopensource/Keel/actions/runs/51506640616)
passed Linux x64 using the exact Microsoft Code Debian package authenticated
against the signed repository index and independently matching the official
update metadata, with its normal sandbox intact. ARM64 stopped before
installation when APT proposed an additional package. A read-only
[diagnostic run 51506920133](https://github.com/uniqueopensource/Keel/actions/runs/51506920133)
identified only Ubuntu noble `xdg-utils` 1.1.3-4.1ubuntu3. The owner approved
that specific dependency on the disposable ARM64 runner. The
[final ARM64 run 51507331594](https://github.com/uniqueopensource/Keel/actions/runs/51507331594)
verified the exact Ubuntu package SHA-256, the authenticated Microsoft Code
package, and actual native extension-host PASS evidence. No sandbox controls
were disabled; editor tests ran as an ordinary user.

| Native VS Code 1.151.1 host | Actual extension host evidence |
|---|---|
| Windows x64 | PASS |
| Windows ARM64 | PASS |
| macOS Intel | PASS |
| macOS Apple Silicon | PASS |
| Linux x64 | PASS |
| Linux ARM64 | PASS |

Six hosts passed across three execution runs, not a single six-row workflow.
Exact unchanged extension source at `9aab9af103d558e22ae7e709d0ca4c6830eeca10`
was tested; Windows files differed only by verified CRLF normalization.
All six tests used the actual desktop extension host, command registration,
production callback through the native command service, and real output
channel with a synthetic folder selection. Native folder picker, packaged
VSIX installation, registry publication and independent production security
review remain separate gates. No Keel version or release tag was assigned.

## First public CLI release

[Keel 0.1.0](https://github.com/uniqueopensource/Keel/releases/tag/v0.1.0) is
published as a GitHub pre-release at tested source commit
`dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc`.
The exact npm tarball, portable archive, build recipe with 34 verified input
blob hashes, and SHA256SUMS are attached. GitHub's asset SHA-256 digests match
the local release candidates. The exact npm tarball passed clean offline
installation, CLI smoke operations, drift detection, update and uninstall on
Linux x64 Node 24.24.0/npm 11.21.3. Two builds were byte-identical. The editor marketplaces are separate publication gates, not claimed live. No independent production security certification is implied.

## Public npm publication verified

[@uniqueoss/keel 0.1.0](https://www.npmjs.com/package/@uniqueoss/keel) is
public on npm. The registry reports the exact released tarball integrity
and SHA-1. An unauthenticated registry download matched SHA-256
`bdc779b5d260f5bddcb20a41fd396c7b8b19c0c7b4e7a6ce0187646d2eaf2394`.
A clean local `npm install @uniqueoss/keel@0.1.0 --ignore-scripts` and
installed CLI help succeeded. This verifies the published local CLI, not
marketplace VSIX installation or independent production security.
