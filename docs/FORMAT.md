# Keel local document format 1

Keel stores one explicit local project's observed metadata and human-reported
records as plain files. The machine-readable structural reference is in
[`schemas/index.json`](../schemas/index.json), with **17 JSON Schema Draft
2020-12 schemas**. Each schema is self-contained with no remote `$ref`.
The schema version is `1`; it is a document-format version, not a claim
of an application release or compatibility with an external standard.

## Encoding and document map

Canonical writes use UTF-8 formatted JSON, an interoperable subset of YAML.
The CLI also reads a limited, bounded block-YAML subset: indented mappings and
sequences (including sequences whose `- ` items start at the same indent as
their parent key), compact sequence mappings, single/double quotes, comments, and flat
scalar flow lists. Nested flow collections require strict JSON. Dates and general
YAML-specific implicit types remain strings. The parser rejects duplicates, merge
keys, anchors, aliases, tags, directives, multiline scalars and multiple documents.
It is not a complete YAML 1.2 parser. Files without YAML suffixes remain strict JSON;
the editor inspector reads canonical JSON only. Markdown README and
AGENTS files contain human-readable context, not schema-governed records.

### Comments and writes

In the supported block-YAML syntax, whole-line comments and inline comments
after whitespace are read but are not record values. A `#` inside a quoted
string or an unspaced URL fragment remains part of the value. This does not
enable JSON-with-comments or arbitrary YAML features.

- Read-only commands (for example `lint`, `verify`, `diff`, `query`,
  `export`, and record `show` or `list`) do not rewrite comments.
- `update` (including `--keep-local`) leaves all unchanged records byte-for-byte
  intact. If a changed `architecture.yaml` or `run.yaml` contains a recognized
  YAML comment, the update stops before writing either record and identifies the
  file and first comment's original line number, not the comment's text.
  Move important comments to Markdown notes or suitable authored record fields,
  remove the reviewed comments from the record, and retry. Normal comment-free
  updates and conflict handling remain unchanged.
- Other record writers still use canonical JSON: `state set`, `progress add`,
  `progress set/link/decision`, `workspace add/remove`, and `link add/remove`
  can discard comments in the particular record they rewrite. New-record
  commands (for example `decision add` and `memory log`) do not rewrite prior
  records. Keep important commentary in authored fields or Markdown for records
  edited by those commands.

Malformed or unsupported block syntax reports a reason and physical line number
when available (including blank and comment lines); raw document content is
never part of parser diagnostics. The same parser limits and unsupported
features apply. File access and document-size failures need not have a line.

### Document map

| Local document | Schema | What it describes |
| --- | --- | --- |
| `.keel/architecture.yaml` | [architecture](../schemas/architecture.schema.json) | Observed languages, frameworks, safe relative module paths, declared dependencies, optional conservative relationships and observation coverage, generation baseline |
| `.keel/run.yaml` | [run](../schemas/run.schema.json) | Review-only plans, environment variable names and optional observed references, generation baseline |
| `.keel/config.yaml` | [config](../schemas/config.schema.json) | Keel format and adapters |
| `.keel/conventions.yaml` | [conventions](../schemas/conventions.schema.json) | Human-authored conventions |
| `.keel/gotchas.yaml` | [gotchas](../schemas/gotchas.schema.json) | Human-authored observations |
| `.keel/ownership.yaml` | [ownership](../schemas/ownership.schema.json) | Relative module paths and reported owner names |
| `.keel/state.yaml` | [state](../schemas/state.schema.json) | User-reported current state; not an execution result |
| `.keel/progress.yaml` | [progress](../schemas/progress.schema.json) | Task records and reported task status |
| `.keel/template.yaml` | [template](../schemas/template.schema.json) | Starter provenance and fingerprint records |
| `.keel/links.yaml` | [links](../schemas/links.schema.json) | Explicit local relationships and inert pinned HTTPS references |
| `.keel/workspace.yaml` | [workspace](../schemas/workspace.schema.json) | Explicitly registered local members |
| `.keel/decisions/*.yaml` | [decision](../schemas/decision.schema.json) | A reported decision, context, consequence and date |
| `.keel/memory/*.yaml` | [memory](../schemas/memory.schema.json) | Append-only note, next, handoff, checkpoint, or forget marker |
| `.keel/evals/*.yaml` | [eval](../schemas/eval.schema.json) | User-reported evaluation, always `verified: false` |
| `.keel/playbooks/*.yaml` | [playbook](../schemas/playbook.schema.json) | A review checklist; executable fields are not supported |
| `.keel/policies/*.yaml` | [policy](../schemas/policy.schema.json) | Typed local policy definitions, not arbitrary expressions |
| `.keel/workspace/checkpoints/*.yaml` | [workspace-checkpoint](../schemas/workspace-checkpoint.schema.json) | A local workspace review note |

The decisions schema allows records without `schema_version` to match
existing format-one decision files; when that key is present it must be
`1`. New decision records should include it. New observation fields are
optional in the structural schema so existing documents remain readable;
changing the observation baseline may require a reviewed metadata update.

## Local TypeScript path aliases

For an import such as `@/components/Button`, Keel reads the nearest
`tsconfig.json` in the folders above the importing JavaScript or TypeScript
file. It uses `paths` and `baseUrl` from `compilerOptions`, also when they come
from a relative `extends` inside the project. Like TypeScript, it takes an exact
name first, then the pattern with the longest text before its `*`, and tries
the targets in order. A target becomes a `local-import` relationship when it
matches exactly one local module file inside the project.

Settings from a package in `extends`, `references`, `rootDirs` and
`${configDir}` are not followed. Such a setting, or a file that cannot be read,
gives no relationship and no error.

## Local Python imports

For `from pkg import a, b as alias`, Keel looks for `pkg`, `pkg.a` and
`pkg.b`. Each can produce a `local-import` relationship when it matches
exactly one local module file or package initializer. The alias and names
without a matching file add no relationships.

Absolute imports search the project root and `src/`. Relative imports start
at the importing file's directory, so `from . import b` can link to a sibling
`b.py`. Keel examines the first 30 tokens of a single line and does not run
Python to look up names.

## Local Go package imports

In `architecture.yaml`, a local Go import beneath the module declared in
`go.mod` produces one `local-import` relationship per eligible `.go` file
directly in the imported directory. For example, if `main.go` imports
`example.invalid/project/lib` in module `example.invalid/project`, the
targets might be `lib/a.go` and `lib/b.go`. Each target appears once per
importer, in path order. Files ending in `_test.go` and files in nested
directories are excluded.

These edges describe package membership. Keel does not evaluate build
constraints or determine which symbols the importer uses.

## Examples

Example progress record:

```json
{
  "schema_version": 1,
  "tasks": [
    {
      "id": "docs-review",
      "title": "Review the local documentation",
      "status": "todo",
      "files": ["README.md"],
      "decisions": [],
      "provenance": "user-reported",
      "verified": false
    }
  ]
}
```

The corresponding state is only the operator's report, not proof that
changes were made or tests passed:

```json
{
  "schema_version": 1,
  "status": "unknown",
  "summary": "Project state requires human review.",
  "built": [],
  "pending": [],
  "blocked": []
}
```

Example review-only playbook:

```json
{
  "schema_version": 1,
  "name": "review-docs",
  "description": "Review the local documentation",
  "trigger": "Explicit operator request",
  "steps": ["Read the project summary and identify unclear wording."],
  "checks": ["Review factual statements against the local spec."],
  "files": ["README.md"],
  "handoff": ["Record remaining questions."],
  "kind": "review-checklist"
}
```

## Validation boundaries

A JSON Schema validator validates document shape, selected enumerations,
and a subset of syntax and bounds. It **cannot** prove that the observed
spec matches a working codebase. Keel's runtime separately validates
actual paths, rejects traversal and symbolic links, checks metadata
fingerprints and local references, applies bounded parsing and
secret-like data redaction or rejection, and performs selected typed
checks. It does not verify owner identity, run plans, deployment
results, arbitrary secret absence, legal compliance, or remote links.

Where human-authored data may extend an existing document, the structural
schema intentionally allows extra fields. Playbook and policy-rule
records reject undeclared executable or unsupported fields. Other
additional fields are not an instruction or permission to execute actions.

Test the bundled structural reference and examples using the Node test
runner:

```bash
node --test tests/schemas.test.ts
```

The catalog integrity test always runs. The Draft 2020-12 conformance test
uses an already-installed Python `jsonschema` library, when locally
available, without network access or installation. Otherwise that
standards-validator test is explicitly skipped. Core runtime validation
remains dependency-free and is exercised by the application's own tests.

To check the included project through the Keel CLI, use the appropriate
local Node runtime for this source reference:

```bash
node src/cli.ts --root examples/python-cli lint
node src/cli.ts --root examples/python-cli verify
```

A structural pass is never an authorization, software security attestation,
independent evaluation, or production-readiness certification.
