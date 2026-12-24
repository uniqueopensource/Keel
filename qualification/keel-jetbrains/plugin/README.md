# Keel Local Metadata — IntelliJ IDEA plugin

This is a separate native JetBrains plugin candidate for the Keel 0.1.0
document format, not a replacement for the Keel CLI. From a trusted, ordinary
local IntelliJ IDEA project, choose Tools → **Keel: Inspect Local Metadata**.

It reads only five fixed metadata files under the project's own .keel
directory: config.yaml, architecture.yaml, run.yaml, state.yaml and
progress.yaml. Configuration is required. It reports known language names
and counts; never command arguments, module paths, names from arbitrary
metadata, environment names or values, task titles or other free text.
The records must be canonical JSON (JSON-compatible YAML) format 1; this
is not a full YAML parser or full schema validator. Counts are reported
metadata, not evidence that source is current, successful or secure.

No network, subprocess execution, file editing, project indexing, automatic
startup activity, account, external permission, or credential storage.
Untrusted projects are disabled; symbolic links, hardlinks, nonregular
files, invalid UTF-8, oversized files, duplicate keys and excessive JSON
depth are rejected. Link-count verification uses a local Unix filesystem
attribute and fails closed on unsupported providers (including standard
Windows NIO). Local checks are not an OS sandbox; do not attempt to inspect
a hostile concurrently changed filesystem.

Target: IntelliJ IDEA 2026.3 (263.*), Java 21 bytecode, Linux x64 qualification
host. Other IDE products, versions and operating systems are untested.
The plugin has no third-party packaged library dependencies. The Keel
source and the plugin candidate are Apache 2.0 licensed; see LICENSE.

Build using the official, checksum-verified IntelliJ IDEA 2026.3 SDK:
```sh
python3 build.py /path/to/unpacked/idea
```
This produces a standard plugin ZIP in build. Use Settings → Plugins →
Install Plugin from Disk to install a qualified archive. Do not download
the SDK from an unofficial source. Do not bypass an IDE/plugin verifier
error. No signing certificate or Marketplace credentials are included.

## Marketplace metadata
- Name: Keel Local Metadata
- ID: com.uniqueoss.keel
- Vendor: UniqueOSS (contact@uniqueoss.com)
- Website: https://uniqueoss.com/docs/keel
- Source: https://github.com/uniqueopensource/Keel (integration source must
  be made publicly accessible at the approved location before claiming the
  plugin itself is open-source on a listing).
- Pricing: free
- Category suggestion: Developer Tools
- Description: read-only Keel format-1 metadata counts from a trusted local
  project. Not an executable agent workflow or a drift/security checker.
