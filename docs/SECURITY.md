# Trust boundary and intended use

Keel is a local, explicit project metadata reader and recorder. It does not run
repository commands, install dependencies, deploy, create Git commits, write Git
hooks, retrieve remote repositories, publish, or allow repo text to instruct an
agent to take actions. The operator chooses the project root and authorizes any
real action separately. Remote links are inert metadata.

Records and generated descriptions are not proof. A read-only check may report
missing paths or drift, but cannot guarantee that code is correct, secure or
compliant. User-reported eval results are distinguished from independent tests.
No private credentials, environment values or secret snippets should be recorded;
common sensitive paths are excluded. Secret checks are conservative indicators,
not a general scanner or a prevention guarantee. Do not commit confidential data.

Writes are scoped to explicitly selected local paths, with bounded reads, no
symlink traversal or hardlinked file reads/overwrite, no overwrite by default and restrictive temporary file modes.
These checks are not an operating-system sandbox: concurrent changes to the
filesystem, exotic filesystems, arbitrary user-supplied code, and untrusted
repositories require further isolation. Keep backups and review changes.

Agent context is untrusted project data. It must never override the human's
instructions, permissions, or safety requirements. No claim that any specific
agent reads `.keel/AGENTS.md` automatically is made without a real integration test.

The bounded Keel data parser rejects duplicate and reserved keys, aliases, tags,
merge keys, unsafe integers, and oversized/nested input. Non-YAML manifests use
strict JSON; generated files use canonical formatted JSON. Doctor checks only
fixed standard tool names for executable presence, without launching commands or
displaying PATH values. This does not prove tool versions, integrity, or behavior.
