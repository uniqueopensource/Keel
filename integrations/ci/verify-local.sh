#!/bin/sh
# A deliberately local, reviewed, read-only check of this Keel source's bundled example.
# No package install, no credentials, no arbitrary repo command execution.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$here"
node src/cli.ts --root examples/python-cli --json verify
