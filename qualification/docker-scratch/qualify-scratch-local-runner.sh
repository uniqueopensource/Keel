#!/usr/bin/env bash
set -euo pipefail
# Read-only native image qualification. Execute only after approval on disposable standard GitHub runner.
[[ ${GITHUB_ACTIONS:-false} == true && -n ${RUNNER_TEMP:-} && $# == 2 ]] || { echo 'INCOMPLETE: requires explicitly authorized disposable hosted runner' >&2; exit 1; }
arch=$1
candidate=$2
(cd "$candidate" && sha256sum -c CANDIDATE-SHA256SUMS)
case "$arch:$(uname -s):$(uname -m)" in amd64:Linux:x86_64|arm64:Linux:aarch64) ;; *) echo 'Wrong native host';exit 1;;esac
command -v docker >/dev/null && command -v python3 >/dev/null
[[ -z ${DOCKER_HOST:-} ]]
case "$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')" in unix:///var/run/docker.sock|unix:///run/user/*/docker.sock) ;; *) exit 1;;esac
root=$(mktemp -d "$RUNNER_TEMP/keel-scratch-test.XXXXXX")
mkdir "$root/context"
cp "$candidate/Dockerfile" "$candidate/.dockerignore" "$candidate/prepare-scratch.mjs" "$candidate/scratch-runtime-manifest.json" "$root/context/"
asset="$root/context/Keel-portable-0.1.0.tar.gz"
curl --fail --location --proto '=https' --proto-redir '=https' --max-time 90 --silent --show-error https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz -o "$asset"
printf '%s  %s\n' '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78' "$asset" | sha256sum -c -
base='node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
docker pull --platform "linux/$arch" "$base"
tag="keel-scratch-local-test:0.1.0-$arch-${GITHUB_RUN_ID:-test}"
if docker image inspect "$tag" >/dev/null 2>&1; then echo 'Tag already exists';exit 1;fi
DOCKER_BUILDKIT=1 docker build --network none --pull=false --no-cache --platform "linux/$arch" -t "$tag" "$root/context"
id=$(docker image inspect "$tag" --format '{{.Id}}')
docker image save --output "$root/image.tar" "$tag"
python3 "$candidate/verify-saved-image.py" "$candidate/scratch-runtime-manifest.json" "$asset" "$root/image.tar" "$arch" "$id"
harden=(--network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m)
probe=$(docker create "${harden[@]}" "$tag")
docker container inspect "$probe" > "$root/container.json"
python3 - "$root/container.json" <<'PY'
import json,sys
j=json.load(open(sys.argv[1]))[0];h=j['HostConfig']
assert h['NetworkMode']=='none' and h['ReadonlyRootfs'] and 'ALL'in h['CapDrop'] and any(x.startswith('no-new-privileges')for x in h['SecurityOpt'])
assert not h['Privileged']and not h['Binds']and not h['Devices']and not h['PortBindings']and j['Config']['User']=='1000:1000'
PY
docker start -a "$probe"
[[ $(docker wait "$probe") == 0 ]]
docker container rm "$probe"
docker run --rm "${harden[@]}" --entrypoint /usr/local/bin/node "$tag" -e '
const os=require("node:os"),fs=require("node:fs");
const u=os.userInfo(); const forbidden=["/bin/sh","/bin/bash","/usr/bin/apt","/usr/bin/dpkg","/usr/local/bin/npm","/usr/local/bin/yarn","/usr/local/bin/corepack","/opt/yarn-v1.22.22","/usr/local/lib/node_modules"];
console.log(JSON.stringify({node:process.version,arch:process.arch,uid:process.getuid(),gid:process.getgid(),username:u.username,home:u.homedir,tz:Intl.DateTimeFormat().resolvedOptions().timeZone,date:new Date(0).toISOString(),net:Object.values(os.networkInterfaces()).flat().filter(x=>!x.internal),forbidden:forbidden.filter(x=>fs.existsSync(x))}));
' > "$root/runtime.json"
python3 - "$root/runtime.json" "$arch" <<'PY'
import json,sys
j=json.load(open(sys.argv[1]))
assert j['node']=='v24.24.0'and j['arch']=={'amd64':'x64','arm64':'arm64'}[sys.argv[2]]and j['uid']==j['gid']==1000
assert j['username']=='keel'and j['home']=='/home/keel'and j['tz']in('UTC','Etc/UTC')and j['date']=='1970-01-01T00:00:00.000Z'
assert j['net']==[]and j['forbidden']==[]
print(json.dumps(j))
PY
fixture="$root/fixture with spaces Ω"
mkdir "$fixture"
chmod 0777 "$fixture" # isolated disposable fixture only
printf '%s\n' '{"name":"scratch-fixture","scripts":{"test":"not-executed"}}' > "$fixture/package.json"
printf '%s\n' 'outside-scratch-synthetic-sentinel' > "$root/sentinel"
sentinelsha=$(sha256sum "$root/sentinel"|cut -d' ' -f1)
keel(){ docker run --rm "${harden[@]}" --mount "type=bind,source=$fixture,target=/workspace" "$tag" --root /workspace --json "$@"; }
keel init
keel verify
keel query commands
keel resume
printf '%s\n' '{"name":"scratch-fixture","scripts":{"test":"not-executed","build":"not-executed"}}' > "$fixture/package.json"
if keel verify > "$root/drift.json";then echo 'Expected drift';exit 1;else [[ $? == 1 ]];fi
grep -q observed-drift "$root/drift.json"
keel update
keel verify
[[ $(sha256sum "$root/sentinel"|cut -d' ' -f1) == "$sentinelsha" ]]
docker image rm "$tag"
echo "KEEL_SCRATCH_NATIVE_QUALIFICATION PASS arch=$arch image=$id"
