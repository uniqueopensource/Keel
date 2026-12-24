# Keel local boundary review (qualification candidate)

This is an internal review of Keel's own local codebase and synthetic fixtures. It is not a penetration test, third-party audit, security certification, or assertion that Keel is ready for production.

## Scope and test evidence

- Source-reviewed the central filesystem, restricted YAML/JSON parser integration, journal updates, CLI dispatch, code observations, and review-only command-plan/export/context pathways.
- Added `tests/qualification-boundary.test.ts` for small, temporary, entirely fictional local projects. No real user files, credentials, external hosts, or third-party repositories were examined or contacted.
- Verify bounded regular-file reads, invalid UTF-8 rejection, supported canonical record round-trips, stable read-only CLI behavior, no modification on malformed document failure, omitted local-only input, and refusal to overwrite a pre-existing initialized project.
- Existing link, path, parser, and record tests remain the primary evidence for those checks. These new tests do not establish isolation against hostile concurrent filesystem mutation.

## Remaining defensive requirements

| Category | Review finding | Recommended production gate |
|---|---|---|
| Data integrity | Per-file updates are deliberately bounded and generally use temporary files and an atomic final operation. Multi-document initialization/update is not all-or-nothing under interruptions, errors, or concurrent edit sessions. Journal snapshot and replacement checks are best-effort rather than a proven compare-and-swap protocol. | Document single-writer assumptions; use a reviewed, recoverable transaction/staging protocol and explicitly test interrupted operations and edit conflicts before claiming crash-safe multi-file writes. |
| Filesystem isolation | Local path components, links, file types and byte limits are checked. Path-based checks do not constitute an OS-enforced sandbox. Existing documentation is appropriately explicit about the stable-filesystem assumption. | Keep writable input confined to a trusted operator-selected local root. Qualify actual Windows/macOS file behavior and hardlink/symlink handling; require operating-system isolation for hostile workspaces. |
| Parser/writer contract | Parser and writer guardrails are both helpful but independently implemented; they are not yet formally shown to accept the same canonical record domain. | Share a single canonical record validator and preflight candidate serialized documents before committing them. Add compatibility/property tests across supported sizes, types, dates and schema constraints. |
| Writes and cleanup | Safe temporary file handling merits separate qualification for interrupted writes, filesystem exhaustion and failed synchronization; ordinary smoke tests do not establish durability or cleanup guarantees. | Add isolated fault-injection tests for failure handling; document recovery, permissions and filesystem-specific durability assumptions. |
| Privacy and review-only output | File exclusion, content filters and redaction are conservative heuristics. Export/query/context remain local untrusted reference data, and command plans are never instructions or automatic execution. | Keep credentials out of records and treat exports as potentially confidential, requiring operator review before sharing. Add documented output minimization; never claim complete credential detection. |
| Release assurance | Passing synthetic tests on one host does not establish native portability, full schema compatibility or overall production behavior. | Complete genuine native target qualification using reproducible pinned inputs. Publish exact artifact/test scope only after independently reviewed release evidence. |

The above categories are defensive remediation recommendations based on source review. No misuse-oriented reproduction, concurrency attack simulation, raw secret samples, arbitrary project execution, or external scanning was performed.

## Follow-up bounded defensive fixes

The local writer now preflights the exact canonical JSON text with the same
path-selected parser used by the reader before creating or changing a file.
The common structural validator limits total nodes, nesting, collection sizes,
key lengths and numeric values, and rejects reserved or unsupported object
properties. This catches noncanonical input before filesystem effects; the parser
also rejects duplicate input keys. Canonical JSON number serialization is used.

Once a temporary file is exclusively created, cleanup now covers write,
synchronization, handle-close and commit errors, and reports non-ENOENT cleanup
failures instead of silently ignoring them. The destination is checked again
before commit; no-overwrite and ordinary single-link-file requirements remain.
Synthetic write and sync failures in an isolated test process verified original
file preservation, no new destination and no leftover temporary file in those
cases. This is not a guarantee of cleanup when the operating system itself
refuses deletion or the process terminates unexpectedly.

Single-writer, stable-filesystem assumptions, crash durability, and
multi-document transaction/recovery limitations remain release boundaries.
