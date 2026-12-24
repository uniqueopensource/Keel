# Desktop editor qualification candidate (unpublished)

This harness exercises the existing read-only Keel inspector in a genuine
Visual Studio Code Extension Test Host. It is not an editor installer and does
not publish a VSIX, register a publisher, or assign a release version. No
network fetch, package install, or external service is performed by the
harness itself.

## Local qualification ready; actual editor host pending

The current cloud executor has no `code`, `code-insiders`, `codium`,
`Xvfb`, or `xvfb-run` executable available. The offline staging tests pass;
the native host runner has not been executed. A separate authorized genuine
desktop/hosted environment with an official VS Code installation and supported
display is required.

Use the official [VS Code extension testing guide](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
for the two Extension Test Host CLI arguments. Work only in a disposable,
network-isolated test environment. Use an official already-installed editor
whose source/version/provenance the operator has verified. Do not bypass an
editor's sandbox, workspace trust, or an organization's controls if it cannot
launch. The short-lived profile starts empty; do not sign in, sync, add third-party
extensions, or choose another directory. No claims are made that the editor
itself cannot contact its own services unless the test environment isolates it.

## Stage the exact source and fictional fixture

Use the existing Node runtime. Explicitly select an ordinary, private,
existing absolute staging directory and an ephemeral fixture identity of the
form `0.0.0-qualification.N`. The harness requires this value because the
editor requires a manifest identity; it never sets a project/release version.

```
node qualification/editor/prepare-host.cjs --stage-parent /absolute/private/scratch --test-version 0.0.0-qualification.0
```

The command creates a **new** temporary stage under the chosen directory. It
copies the exact extension sources and license, derives a private staged
manifest, records input SHA-256 digests, and writes a small synthetic `.keel`
fixture. It prints a JSON record with the resulting absolute paths and
`launchArguments` array. It never modifies the original manifest template or
launches an executable. Do not package or release this test stage.

## Native host run

Open an ordinary terminal in the authorized isolated environment. Invoke the
reviewed official VS Code executable with the exact staged `launchArguments`
printed in the JSON record, preserving each argument as one argument (quote
paths when required). These include separate user-data and extension folders,
the extension development path, the extension tests path, disabled unrelated
extensions, and telemetry disabled. The test must run in a desktop test host
with normal workspace trust; the test does not change trust settings or use
sandbox-disabling flags. No real project is opened.

If the actual extension test runner passes, the stage will contain a
`host-evidence.json` record with the host version/platform/architecture and
these verified stages:

1. Discovery of the private staged extension at the expected path.
2. Actual activation of the production module and command registration.
3. Execution of the production callback through the actual native VS Code
   command service using a test-only command alias and a synthetic chooser
   response pointing to the fictional fixture.
4. Creation/use of an actual native output channel and assertions on fixed
   labels/counts, absence of fictional private text, and unchanged inputs.

The chooser response in step 3 is injected; this does **not** qualify opening a
native folder picker or using a packaged/marketplace artifact. This is recorded
explicitly as `nativePickerQualified: false`, `releaseQualified: false`.
An absent evidence file, host failure, missing display, or a security barrier
is not a pass; use a fresh separate stage for any approved future run.

## Manual picker check (separate)

In a new isolated test window, run only the exact staged development extension
with the normal host sandbox. Select **Keel: Inspect Local Metadata** from the
command palette and choose the stage's fictional `.keel` fixture directory. It
should show the declared Python and Go labels, counts and fixed statuses in an
output panel and no synthetic private canary. Canceling the picker should
perform no inspection. Record the actual outcome and verified environment; do
not claim a packaged installation or cross-platform result from this check.

## Offline staging tests (no editor)

```sh
node --test qualification/editor/stage.test.cjs
node --test tests/integrations.test.ts
```

These tests validate exact source staging, deliberate absence of a source
release version, rejection of invalid input, and the synthetic inspector command
boundary. They do not create native host evidence.
