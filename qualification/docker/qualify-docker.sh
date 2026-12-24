#!/usr/bin/env bash
set -euo pipefail
# Bounded first-party qualification only; no registry pushes, credentials or privileged containers.
[[ ${GITHUB_ACTIONS:-false} == true && -n ${RUNNER_TEMP:-} ]] || { echo 'INCOMPLETE: requires authorized disposable hosted runner' >&2; exit 1; }
[[ $# == 2 ]] || exit 2
arch=$1
candidate=$2
case "$arch:$(uname -m):$(uname -s)" in amd64:x86_64:Linux|arm64:aarch64:Linux) ;; *) echo 'INCOMPLETE: incorrect native host' >&2; exit 1;; esac
command -v docker >/dev/null || { echo 'INCOMPLETE: Docker engine/client unavailable; no bootstrap' >&2; exit 1; }
command -v python3 >/dev/null || exit 1
command -v curl >/dev/null || exit 1
# Only use the disposable runner's local Unix daemon; no user connection or remote daemon.
[[ -z ${DOCKER_HOST:-} ]] || { echo 'INCOMPLETE: preconfigured external Docker host' >&2; exit 1; }
endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
case "$endpoint" in unix:///var/run/docker.sock|unix:///run/user/*/docker.sock) ;; *) echo 'INCOMPLETE: Docker daemon is not a local Unix socket' >&2; exit 1;; esac
docker version --format 'Docker client {{.Client.Version}}, server {{.Server.Version}}'
engine=$(docker info --format '{{.OSType}}:{{.Architecture}}')
case "$arch:$engine" in amd64:linux:x86_64|amd64:linux:amd64|arm64:linux:aarch64|arm64:linux:arm64) ;; *) echo 'INCOMPLETE: Docker engine architecture mismatch' >&2; exit 1;; esac
root=$(mktemp -d "$RUNNER_TEMP/keel-docker.XXXXXX")
context="$root/context"
mkdir "$context"
cp "$candidate/Dockerfile" "$candidate/.dockerignore" "$context/"
base='node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
assetsha='33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78'
asset="$context/Keel-portable-0.1.0.tar.gz"
curl --fail --location --proto '=https' --max-time 90 --silent --show-error https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz -o "$asset"
python3 - "$asset" "$assetsha" <<'PY'
import hashlib,pathlib,sys,tarfile
p=pathlib.Path(sys.argv[1]); b=p.read_bytes()
if len(b)!=57552 or hashlib.sha256(b).hexdigest()!=sys.argv[2]: raise SystemExit('FAIL: exact release SHA or byte count mismatch')
with tarfile.open(p,'r:gz') as a:
    entries=a.getmembers(); names={m.name for m in entries}
    if len(entries)!=35 or len(names)!=35: raise SystemExit('FAIL: portable file count mismatch')
    if not all(m.isfile() and not m.issym() and not m.islnk() and m.name.startswith('Keel/') and '..' not in pathlib.PurePosixPath(m.name).parts and not pathlib.PurePosixPath(m.name).is_absolute() for m in entries): raise SystemExit('FAIL: unexpected portable archive member')
    roots={m.name.split('/')[1] for m in entries}; expected={'bin','src','templates','schemas','docs','README.md','LICENSE'}
    if roots!=expected or 'Keel/bin/keel.mjs' not in names: raise SystemExit('FAIL: unexpected portable payload')
print('Verified exact public asset and 35 ordinary archive members.')
PY
# Docker CLI representation is useful for diagnostics but may differ by client.
# The raw official index fetched by its exact digest is the mandatory verification.
if docker manifest inspect "$base" > "$root/base-index-cli.json"; then
    python3 - "$root/base-index-cli.json" <<'PY'
import json,pathlib,sys
j=json.loads(pathlib.Path(sys.argv[1]).read_text())
rows=[{'platform':m.get('platform',{}),'digest':m.get('digest')} for m in j.get('manifests',[]) if m.get('platform',{}).get('os')=='linux']
print(json.dumps({'docker_cli_manifest_mediaType':j.get('mediaType'),'docker_cli_linux_descriptors':rows},sort_keys=True),flush=True)
PY
else
    echo 'Docker CLI manifest representation unavailable; exact raw official registry verification remains mandatory.'
fi
python3 - "$arch" <<'PY'
import hashlib,json,sys,urllib.error,urllib.parse,urllib.request
index='sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
targets={'amd64':('sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0',None),'arm64':('sha256:d7c0d0e26a08caae4633b9be54935402065f0fa12746fbeabc4ce59a2e19c365','v8')}
arch=sys.argv[1]; expected,variant=targets[arch]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None
opener=urllib.request.build_opener(NoRedirect())
def bounded(response,limit):
    body=response.read(limit+1)
    if len(body)>limit: raise SystemExit('FAIL: official registry response exceeds bound')
    return body
# Public anonymous pull token, kept only in process memory. Never print, save or use any user credential.
query=urllib.parse.urlencode({'service':'registry.docker.io','scope':'repository:library/node:pull'})
try:
    with opener.open('https://auth.docker.io/token?'+query,timeout=30) as r:
        token=json.loads(bounded(r,65536))['token']
    if not isinstance(token,str) or not token or len(token)>32768: raise SystemExit('FAIL: invalid anonymous token response')
    request=urllib.request.Request('https://registry-1.docker.io/v2/library/node/manifests/'+index,headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json'})
    with opener.open(request,timeout=30) as r:
        raw=bounded(r,2097152)
        header=r.headers.get('Docker-Content-Digest')
except urllib.error.HTTPError as exc:
    raise SystemExit('INCOMPLETE: official public registry read HTTP '+str(exc.code))
except urllib.error.URLError:
    raise SystemExit('INCOMPLETE: official public registry read unavailable')
actual='sha256:'+hashlib.sha256(raw).hexdigest()
if actual!=index or header!=index: raise SystemExit('FAIL: official raw index digest does not equal immutable pin')
j=json.loads(raw)
if j.get('mediaType')!='application/vnd.oci.image.index.v1+json': raise SystemExit('FAIL: official pinned index media type mismatch')
rows=[{'platform':m.get('platform',{}),'digest':m.get('digest')} for m in j.get('manifests',[]) if m.get('platform',{}).get('os')=='linux']
print(json.dumps({'verified_official_raw_index':actual,'official_linux_descriptors':rows,'target':arch,'expected_descriptor':expected},sort_keys=True),flush=True)
selected=[m for m in rows if m['platform'].get('architecture')==arch]
if len(selected)!=1 or selected[0].get('digest')!=expected or selected[0]['platform'].get('variant')!=variant: raise SystemExit('FAIL: pinned official platform descriptor mismatch')
print('Verified official base platform descriptor: '+expected)
PY
docker pull --platform "linux/$arch" "$base"
# Checkout context contains only reviewed build file, ignore file and release archive.
# --network none prevents RUN steps from using a network; the pinned base pull above is explicit.
tag="keel-local-qualification:0.1.0-${arch}-${GITHUB_RUN_ID:-test}"
if docker image inspect "$tag" >/dev/null 2>&1; then echo 'INCOMPLETE: fixture image tag exists' >&2; exit 1; fi
docker build --network none --no-cache --pull=false --platform "linux/$arch" -t "$tag" "$context"
docker image inspect "$tag" > "$root/image.json"
python3 - "$root/image.json" "$arch" "$assetsha" <<'PY'
import json,pathlib,sys
j=json.loads(pathlib.Path(sys.argv[1]).read_text())[0]; c=j['Config']; l=c.get('Labels',{})
checks=[j['Architecture']==sys.argv[2],j['Os']=='linux',c['User']=='1000:1000',c['Entrypoint']==['/usr/local/bin/node','/opt/keel/bin/keel.mjs'],c['Cmd']==['--help'],c['WorkingDir']=='/workspace',not c.get('ExposedPorts'),not c.get('Volumes'),l.get('org.uniqueoss.keel.portable-sha256')==sys.argv[3],l.get('org.opencontainers.image.revision')=='dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc']
if not all(checks): raise SystemExit('FAIL: image configuration mismatch')
print(json.dumps({'image_id':j['Id'],'platform':j['Os']+'/'+j['Architecture'],'user':c['User'],'entrypoint':c['Entrypoint'],'release_sha256':l.get('org.uniqueoss.keel.portable-sha256')}))
PY
harden=(--network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m)
# Verify actual container configuration and default help through the fixed entry point.
probe=$(docker create "${harden[@]}" "$tag")
cleanup_probe() { docker container rm -f "$probe" >/dev/null 2>&1 || true; }
trap cleanup_probe EXIT
docker container inspect "$probe" > "$root/container.json"
python3 - "$root/container.json" <<'PY'
import json,pathlib,sys
j=json.loads(pathlib.Path(sys.argv[1]).read_text())[0]; h=j['HostConfig']
if h['NetworkMode']!='none' or not h['ReadonlyRootfs'] or 'ALL' not in h['CapDrop'] or not any(x.startswith('no-new-privileges') for x in h['SecurityOpt']) or h['Privileged'] or h['Binds'] or h['Devices'] or h['PortBindings'] or j['Config']['User']!='1000:1000': raise SystemExit('FAIL: container hardening mismatch')
print('Container hardening configuration verified.')
PY
docker start -a "$probe"
[[ $(docker wait "$probe") == 0 ]]
docker container rm "$probe" >/dev/null
trap - EXIT
# A fixed diagnostic confirms native runtime, non-root default, and no non-loopback networking.
docker run --rm "${harden[@]}" --entrypoint /usr/local/bin/node "$tag" -e 'const os=require("node:os"); console.log(JSON.stringify({node:process.version,arch:process.arch,uid:process.getuid(),gid:process.getgid(),network:Object.values(os.networkInterfaces()).flat().filter(x=>!x.internal)}))' > "$root/runtime.json"
python3 - "$root/runtime.json" "$arch" <<'PY'
import json,pathlib,sys
j=json.loads(pathlib.Path(sys.argv[1]).read_text())
if j!={'node':'v24.24.0','arch':{'amd64':'x64','arm64':'arm64'}[sys.argv[2]],'uid':1000,'gid':1000,'network':[]}: raise SystemExit('FAIL: wrong runtime or network isolation')
print(json.dumps(j))
PY
fixture="$root/fixture with spaces"
mkdir "$fixture"
# Permission applies only to this isolated empty synthetic mount, not a real project.
chmod 0777 "$fixture"
printf '%s\n' '{"name":"keel-container-fixture","scripts":{"test":"not-executed"}}' > "$fixture/package.json"
printf '%s\n' 'outside-synthetic-mount-sentinel' > "$root/sentinel"
sentinelsha=$(sha256sum "$root/sentinel" | cut -d ' ' -f1)
keel() { docker run --rm "${harden[@]}" --mount "type=bind,source=$fixture,target=/workspace" "$tag" --root /workspace --json "$@"; }
keel init
keel verify
keel query commands
keel resume
printf '%s\n' '{"name":"keel-container-fixture","scripts":{"test":"not-executed","build":"not-executed"}}' > "$fixture/package.json"
if keel verify > "$root/drift.json"; then echo 'FAIL: expected semantic drift'; exit 1; else [[ $? == 1 ]]; fi
grep -q observed-drift "$root/drift.json"
keel update
keel verify
[[ $(sha256sum "$root/sentinel" | cut -d ' ' -f1) == "$sentinelsha" ]]
# Remove only this test image tag. Do not prune, remove base images, or publish.
docker image rm "$tag"
if docker image inspect "$tag" >/dev/null 2>&1; then echo 'FAIL: local test image tag remains'; exit 1; fi
echo "KEEL_CONTAINER_QUALIFICATION PASS linux-$arch exact_release_sha256=$assetsha native_nonroot_offline_cli_drift"
