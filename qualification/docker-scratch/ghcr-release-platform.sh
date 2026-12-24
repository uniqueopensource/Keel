#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REPOSITORY:-} == uniqueopensource/Keel && ${GITHUB_REF:-} == refs/heads/keel-scratch-native-qualification && ${GITHUB_RUN_ATTEMPT:-} == 1 && ${GITHUB_EVENT_NAME:-} == push ]]
[[ -n ${GHCR_JOB_TOKEN:-} && -n ${RUNNER_TEMP:-} && -n ${GITHUB_OUTPUT:-} ]]
case "$1" in amd64|arm64) arch=$1;; *) exit 1;; esac
candidate=qualification/docker-scratch
helper=qualification/docker-scratch/ghcr-release-guard.py
python3 "$helper" source
# The only execution difference from native qualification is retaining the
# already verified image rather than deleting it before this push.
(cd "$candidate" && sha256sum -c CANDIDATE-SHA256SUMS)
[[ $(grep -Fc 'docker image rm "$tag"' "$candidate/qualify-scratch-local-runner.sh") == 1 ]]
retained=$(mktemp "$RUNNER_TEMP/keel-verified-runner.XXXXXX")
sed '/^docker image rm "\$tag"$/d' "$candidate/qualify-scratch-local-runner.sh" > "$retained"
[[ $(wc -l < "$retained") == $(( $(wc -l < "$candidate/qualify-scratch-local-runner.sh") - 1 )) ]]
# Do not make the publication credential available to the build/test process.
env -u GHCR_JOB_TOKEN bash "$retained" "$arch" "$candidate" | tee "$RUNNER_TEMP/keel-native-result-$arch.log"
tag="keel-scratch-local-test:0.1.0-$arch-${GITHUB_RUN_ID}"
id=$(docker image inspect "$tag" --format '{{.Id}}')
[[ $id =~ ^sha256:[a-f0-9]{64}$ ]]
grep -Fxq "KEEL_SCRATCH_NATIVE_QUALIFICATION PASS arch=$arch image=$id" "$RUNNER_TEMP/keel-native-result-$arch.log"
ref="0.1.0-linux-$arch"
remote="ghcr.io/uniqueopensource/keel:$ref"
python3 "$helper" absent 0.1.0 "$ref"
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d "$RUNNER_TEMP/keel-ghcr-auth.XXXXXX")
trap 'docker logout ghcr.io >/dev/null 2>&1 || true; rm -rf -- "$DOCKER_CONFIG"' EXIT
printf '%s' "$GHCR_JOB_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
docker tag "$tag" "$remote"
[[ $(docker image inspect "$remote" --format '{{.Id}}') == "$id" ]]
docker push "$remote" | tee "$RUNNER_TEMP/keel-ghcr-push-$arch.log"
digest=$(sed -nE 's/.* digest: (sha256:[a-f0-9]{64}) size: [0-9]+$/\1/p' "$RUNNER_TEMP/keel-ghcr-push-$arch.log")
[[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
python3 "$helper" single "$ref" "$id" "$digest"
printf 'digest=%s\n' "$digest" >> "$GITHUB_OUTPUT"
docker image rm "$remote" "$tag"
