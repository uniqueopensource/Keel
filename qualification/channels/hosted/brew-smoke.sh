#!/usr/bin/env bash
set -euo pipefail
# Only disposable hosted qualification; no registry publication or bootstrap.
[[ ${GITHUB_ACTIONS:-false} == true && -n ${RUNNER_TEMP:-} ]] || { echo 'INCOMPLETE: requires a disposable authorized hosted runner' >&2; exit 1; }
[[ $# == 2 ]] || exit 2
expected=$1
formula_source=$2
if ! command -v brew >/dev/null; then
    # Existing default official prefixes only; no privileged install/bootstrap.
    for b in /home/linuxbrew/.linuxbrew/bin/brew /opt/homebrew/bin/brew; do
        if [[ -x "$b" ]]; then export PATH="$(dirname "$b"):$PATH"; break; fi
    done
fi
command -v brew >/dev/null || { echo 'INCOMPLETE: official Homebrew is not already installed' >&2; exit 1; }
command -v python3 >/dev/null || { echo 'INCOMPLETE: Python preflight unavailable' >&2; exit 1; }
command -v git >/dev/null || exit 1
case "$expected:$(uname -m):$(uname -s)" in linux-x64:x86_64:Linux|linux-arm64:aarch64:Linux|macos-arm64:arm64:Darwin) ;; *) echo 'INCOMPLETE: wrong native host' >&2; exit 1;; esac
[[ $(id -u) != 0 ]] || { echo 'INCOMPLETE: root Homebrew use is forbidden' >&2; exit 1; }
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_ANALYTICS=1 HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_ENV_HINTS=1
root=$(mktemp -d "$RUNNER_TEMP/keel-brew.XXXXXX")
export XDG_CONFIG_HOME="$root/config"
mkdir "$XDG_CONFIG_HOME"
python3 - "$formula_source" <<'PY'
import hashlib,pathlib,sys
p=pathlib.Path(sys.argv[1]);assert hashlib.sha256(p.read_bytes()).hexdigest()=='e9bc4648ef1d8ec9b3e464aa1ca960c54c5b599549f5d2ad13c7fda8ed921490'
PY
brew --version
repo=$(brew --repo)
origin=$(git -C "$repo" remote get-url origin)
case "$origin" in https://github.com/Homebrew/brew|https://github.com/Homebrew/brew.git|https://github.com/homebrew/brew|https://github.com/homebrew/brew.git) ;; *) echo 'INCOMPLETE: installed Homebrew origin is not the official one' >&2; exit 1;; esac
echo "Homebrew revision: $(git -C "$repo" rev-parse HEAD)"
if command -v keel >/dev/null || brew list --formula | grep -qx keel; then echo 'INCOMPLETE: Keel already exists; do not overwrite' >&2; exit 1; fi
curl --fail --location --proto '=https' --max-time 60 --silent --show-error https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz -o "$root/release.tar.gz"
python3 - "$root/release.tar.gz" <<'PY'
import hashlib,pathlib,sys
p=pathlib.Path(sys.argv[1]);assert hashlib.sha256(p.read_bytes()).hexdigest()=='33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78'
PY
check_node24_metadata() {
    python3 - "$1" "$expected" <<'PY'
import json,pathlib,sys
j=json.loads(pathlib.Path(sys.argv[1]).read_text())['formulae'][0]
targets={'linux-x64':('x86_64_linux','900d64bef4c22db2f31434f0ed4941e1e8560606b999909fca08048e7d05ccee'),'linux-arm64':('arm64_linux','c91e6bba9f4fd027b944df923af8f089c0dee25eed973a04761cc4fd94819341'),'macos-arm64':('arm64_sequoia','98b6287511f32699c92ecc748b53fa979a595fee32aef57d94740a5c1f67e8bc')}
arch,sha=targets[sys.argv[2]]
actual=j.get('bottle',{}).get('stable',{}).get('files',{}).get(arch,{}).get('sha256')
print(json.dumps({'node24_version':j.get('versions',{}).get('stable'),'revision':j.get('revision'),'tap_git_head':j.get('tap_git_head'),'bottle_tag':arch,'expected_bottle_sha256':sha,'observed_bottle_sha256':actual,'bottle_manifest_sha256':j.get('bottle',{}).get('stable',{}).get('manifest_sha256')},sort_keys=True),flush=True)
assert j['versions']['stable']=='24.24.0','INCOMPLETE: official Node24 version changed; re-review the dependency'
assert actual==sha,'INCOMPLETE: official Node24 bottle changed; re-review the dependency'
PY
}
brew info --json=v2 node@24 > "$root/node24.json"
if ! check_node24_metadata "$root/node24.json"; then
    if [[ $expected != macos-arm64 ]] || ! grep -Fq HOMEBREW_FORCE_API_AUTO_UPDATE "$repo/Library/Homebrew/env_config.rb"; then
        echo 'INCOMPLETE: metadata mismatch and reviewed API-only refresh is unavailable for this target' >&2
        exit 1
    fi
    # Official, isolated API refresh; never update the installed Homebrew checkout
    # or disable bottle checks. A new disposable cache leaves existing caches intact.
    export HOMEBREW_CACHE="$root/fresh-official-cache"
    export HOMEBREW_API_DOMAIN="https://formulae.brew.sh/api"
    mkdir "$HOMEBREW_CACHE"
    HOMEBREW_FORCE_API_AUTO_UPDATE=1 brew info --json=v2 node@24 > "$root/node24-refreshed.json"
    check_node24_metadata "$root/node24-refreshed.json"
fi
if ! brew list --versions node@24 | grep -q '^node@24 '; then brew install node@24; fi
runtime="$(brew --prefix node@24)/bin/node"
[[ -x "$runtime" && $("$runtime" --version) == v24.24.0 ]] || { echo 'INCOMPLETE: exact native Node prerequisite not present' >&2; exit 1; }
case "$expected:$("$runtime" -p process.arch)" in linux-x64:x64|linux-arm64:arm64|macos-arm64:arm64) ;; *) echo 'INCOMPLETE: Node architecture mismatch' >&2; exit 1;; esac
mkdir -p "$root/tap/Formula"
cp "$formula_source" "$root/tap/Formula/keel.rb"
git -C "$root/tap" init -q
git -C "$root/tap" add Formula/keel.rb
git -C "$root/tap" -c user.name='Keel local qualification' -c user.email='qualification@example.invalid' commit -q -m 'Reviewed local formula fixture'
tap=keel-qualification/fixture
qualified=$tap/keel
if brew tap | grep -Fxq "$tap"; then echo 'INCOMPLETE: temporary tap already present' >&2; exit 1; fi
brew tap "$tap" "file://$root/tap"
# Explicitly trust only our reviewed local formula if trust is supported. Never disable trust.
if brew help trust >/dev/null 2>&1; then brew trust --formula "$qualified"; fi
brew fetch "$qualified"
brew install "$qualified"
prefix=$(brew --prefix "$qualified")
[[ -x "$prefix/bin/keel" ]]
brew test "$qualified"
fixture="$root/fixture with spaces"
mkdir "$fixture"
printf '%s\n' '{"name":"keel-brew-hosted-fixture","scripts":{"test":"not-executed"}}' > "$fixture/package.json"
"$prefix/bin/keel" --help
"$prefix/bin/keel" --root "$fixture" --json init
"$prefix/bin/keel" --root "$fixture" --json verify
"$prefix/bin/keel" --root "$fixture" --json query commands
"$prefix/bin/keel" --root "$fixture" --json resume
printf '%s\n' '{"name":"keel-brew-hosted-fixture","scripts":{"test":"not-executed","build":"not-executed"}}' > "$fixture/package.json"
if "$prefix/bin/keel" --root "$fixture" --json verify > "$root/drift.json"; then echo 'FAIL: semantic drift did not fail'; exit 1; else [[ $? == 1 ]]; fi
grep -q observed-drift "$root/drift.json"
"$prefix/bin/keel" --root "$fixture" --json update
"$prefix/bin/keel" --root "$fixture" --json verify
brew uninstall "$qualified"
[[ ! -e "$prefix/bin/keel" ]] || { echo 'FAIL: Keel remains installed' >&2; exit 1; }
if brew list --formula | grep -qx keel; then echo 'FAIL: Keel remains listed' >&2; exit 1; fi
brew untap "$tap"
echo "KEEL_CHANNEL_QUALIFICATION PASS homebrew $expected exact_release_sha256=33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78 native_install_drift_uninstall"
