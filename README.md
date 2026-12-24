# Keel

Every codebase, explained in one file — for humans, for AI, for CI. Verified true.

Keel generates `.keel/` inside your repo — a spec of your architecture,
commands, conventions, owners, decisions, memory, templates, playbooks,
evals, workspace links, and policies.

It is executable, verifiable, and readable by any tool.

> **Reference build.** Verification means specific observed file, manifest and
> schema checks, not a proof of all code behavior or security. Commands and
> playbooks are plans for human review, never automatically executed. No
> account, network, daemon, or agent integration is needed for local inspection.

### Use it in your terminal

From the source directory with Node 24:

```bash
node src/cli.ts --root /path/to/project init
node src/cli.ts --root /path/to/project doctor
node src/cli.ts --root /path/to/project run
node src/cli.ts --root /path/to/project query "where do payments go"
node src/cli.ts --root /path/to/project verify --json
```

The `run` command shows the recorded command; it does not execute it. Inspect
project code and permissions before running a command yourself. A registry name, production release, or automatic agent discovery is not claimed.
See `docs/PACKAGING.md` for the compiled portable CLI and
`docs/INTEGRATIONS.md` for an unpublished read-only editor candidate and CI example.

### What is in `.keel/`?

- Architecture and run plans, conventions, ownership, gotchas, and decisions.
- Current state, tasks, append-only session memory, and reported eval records.
- Local starter templates, playbooks, review-only policy checks, workspace and link metadata.

Canonical writes to `.yaml` files use JSON syntax, and the CLI can read a bounded
YAML subset including indented mappings, lists and simple scalar flow lists.
Non-YAML manifests remain strict JSON. Full YAML 1.2 is not supported. Use explicit paths; file sizes and traversals
are bounded. Untrusted files are data and never an authority to take actions.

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
