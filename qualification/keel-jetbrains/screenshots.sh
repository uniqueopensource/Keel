#!/usr/bin/env bash
set -euo pipefail
test "$(uname -s)" = Linux
test "$(uname -m)" = x86_64
BASE=$(cd "$(dirname "$0")" && pwd)
OUT="${RUNNER_TEMP:?}/keel-marketplace-screenshots"
WORK=$(mktemp -d "$RUNNER_TEMP/keel-gui.XXXXXXXX")
mkdir "$OUT"
cd "$WORK"
cp "$BASE/Keel-JetBrains-0.1.0.zip" .
printf '%s  %s\n' a6cbdf6b9fa0508881be1157157de46be1c55122019576ae3107202cde4fddd1 Keel-JetBrains-0.1.0.zip | sha256sum -c
curl -fLsS --max-time 600 -o idea.tar.gz https://download.jetbrains.com/idea/idea-2026.3.tar.gz
printf '%s  %s\n' 6a53ff71f4a06add4c97edc4efe86c83119ff82e5b5e9f1db62fc95995bd6b25 idea.tar.gz | sha256sum -c
tar --no-same-owner -xzf idea.tar.gz
SDK="$WORK/idea-IU-263.7307.200"
python3 - "$SDK/product-info.json" <<'PY'
import json,sys
j=json.load(open(sys.argv[1]))
assert j["version"]=="2026.3" and j["buildNumber"]=="263.7307.200"
assert "com.intellij.modules.arch.x86_64" in j["modules"] and "com.intellij.modules.os.linux" in j["modules"]
PY
mkdir sandbox-home sandbox-config sandbox-system sandbox-logs sandbox-plugins Keel-Demo
cp -R "$BASE/plugin/fixtures/example/.keel" Keel-Demo/
find Keel-Demo/.keel -type f -print0 | sort -z | xargs -0 sha256sum > before.sha256
python3 - <<'PY'
from pathlib import Path
import zipfile
with zipfile.ZipFile('Keel-JetBrains-0.1.0.zip') as z:
    assert set(z.namelist())=={'keel-local-metadata/lib/keel-local-metadata.jar','keel-local-metadata/LICENSE'}
    z.extractall(Path('sandbox-plugins'))
PY
cat > idea.properties <<EOF
idea.config.path=$WORK/sandbox-config
idea.system.path=$WORK/sandbox-system
idea.plugins.path=$WORK/sandbox-plugins
idea.log.path=$WORK/sandbox-logs
EOF
cp "$SDK/bin/idea64.vmoptions" idea.vmoptions
printf '%s\n' "-Duser.home=$WORK/sandbox-home" "-Dide.no.platform.update=true" "-Didea.no.launcher=true" >> idea.vmoptions
export DISPLAY=:99
Xvfb "$DISPLAY" -screen 0 1440x900x24 -nolisten tcp > xvfb.log 2>&1 &
XVFB_PID=$!
trap 'kill "$XVFB_PID" 2>/dev/null || true' EXIT
for i in {1..30}; do xdpyinfo >/dev/null 2>&1 && break; sleep 1; done
xdpyinfo >/dev/null
openbox > openbox.log 2>&1 &
HOME="$WORK/sandbox-home" XDG_CONFIG_HOME="$WORK/sandbox-config" XDG_CACHE_HOME="$WORK/sandbox-system" XDG_DATA_HOME="$WORK/sandbox-home" IDEA_PROPERTIES="$WORK/idea.properties" IDEA_VM_OPTIONS="$WORK/idea.vmoptions" "$SDK/bin/idea.sh" "$WORK/Keel-Demo" > idea.log 2>&1 &
IDE_PID=$!
trap 'kill "$IDE_PID" "$XVFB_PID" 2>/dev/null || true' EXIT
capture() { import -window root -strip "$1"; }
ocr() { tesseract "$1" stdout --psm 11 2>/dev/null; }
# The owner expressly authorized the one exact JetBrains User Agreement v2.0
# (effective April 10, 2025). Accept only the verified visible dialog.
# All other agreements, sign-in and permission gates remain stop conditions.
click_exact_line() {
  local pattern="$1"
  tesseract "$WORK/current.png" stdout --psm 11 tsv 2>/dev/null > screen.tsv
  python3 - "$pattern" <<'PYOCR'
import csv,re,subprocess,sys
rows=list(csv.DictReader(open("screen.tsv"),delimiter="\t"))
groups={}
for r in rows:
    if r["text"].strip():
        groups.setdefault((r["block_num"],r["par_num"],r["line_num"]),[]).append(r)
for g in groups.values():
    line=" ".join(r["text"] for r in g).strip()
    if re.fullmatch(sys.argv[1],line,re.I):
        x0=min(int(r["left"]) for r in g); x1=max(int(r["left"])+int(r["width"]) for r in g)
        y0=min(int(r["top"]) for r in g); y1=max(int(r["top"])+int(r["height"]) for r in g)
        subprocess.run(["xdotool","mousemove",str((x0+x1)//2),str((y0+y1)//2),"click","1"],check=True)
        print("Clicked visibly recognized:",line)
        sys.exit(0)
sys.exit(1)
PYOCR
}
agreement_accepted=0
for i in {1..70}; do
  sleep 3
  kill -0 "$IDE_PID" 2>/dev/null || { tail -50 idea.log; exit 1; }
  capture "$WORK/current.png"
  ocr "$WORK/current.png" > screen.txt
  if grep -Fiq 'JETBRAINS USER AGREEMENT' screen.txt; then
    test "$agreement_accepted" -eq 0 || { cat screen.txt; echo "Agreement did not dismiss or unexpected second gate"; exit 1; }
    grep -Eiq 'Version 2\.0, effective as of April 10, 2025' screen.txt
    grep -Eiq 'confirm that.*have read and accept the terms of this User Agreement' screen.txt
    click_exact_line '.*confirm that.*have read and accept the terms of this User Agreement'
    sleep 2
    capture "$WORK/current.png"
    ocr "$WORK/current.png" > accepted-screen.txt
    grep -Fiq 'JETBRAINS USER AGREEMENT' accepted-screen.txt
    grep -Eiq 'Version 2\.0, effective as of April 10, 2025' accepted-screen.txt
    if ! click_exact_line '(Continue|I Agree|Accept|Agree)'; then
       cat accepted-screen.txt; echo "Expected consent continuation button not recognized"; exit 1
    fi
    agreement_accepted=1
    echo "Owner-authorized JetBrains User Agreement v2.0 accepted in visible UI"
    sleep 4
    continue
  fi
  if grep -Eiq 'user agreement|license agreement|terms of service|privacy policy|sign in to|authorize access|grant permission' screen.txt; then
     cat screen.txt; echo "Unexpected additional agreement, permission or sign-in gate"; exit 1
  fi
  if grep -Eiq 'Data Sharing|Help improve JetBrains' screen.txt; then
    click_exact_line "(Don.t Send|Do not send|No, thanks|Decline)" || { cat screen.txt; exit 1; }
    continue
  fi
  if grep -Eiq 'Import Settings|Import settings' screen.txt; then
    click_exact_line '(Do not import settings|Skip Import|Skip)' || { cat screen.txt; exit 1; }
    continue
  fi
  if grep -Eiq 'Trust (and Open )?(the )?Project|Trust Project' screen.txt; then
    click_exact_line '(Trust Project|Trust and Open Project|Trust and Open)' || { cat screen.txt; exit 1; }
    echo "Trusted the synthetic demo project only"
    continue
  fi
  if grep -Eiq 'Keel.Demo' screen.txt && grep -Eiq 'Project|Search Everywhere|Navigation' screen.txt; then
    xdotool getactivewindow windowsize 1440 900 || true
    xdotool getactivewindow windowmove 0 0 || true
    sleep 3
    break
  fi
done
echo "IDE current screen:"
cat screen.txt
# Use IntelliJ's real Find Action UI (not a screenshot mock).
xdotool key ctrl+shift+a
sleep 2
xdotool type --delay 75 'Keel: Inspect Local Metadata'
sleep 4
capture "$OUT/01-keel-find-action.png"
ocr "$OUT/01-keel-find-action.png" | tee action.txt
grep -Eiq 'Keel.*Inspect|Inspect Local Metadata' action.txt
xdotool key Return
for i in {1..25}; do
  sleep 2
  capture "$WORK/current.png"
  ocr "$WORK/current.png" > dialog.txt
  if grep -Eiq 'architecture.*1.*module' dialog.txt && grep -Eiq 'review.only command plan|recorded review' dialog.txt; then
     cp "$WORK/current.png" "$OUT/02-keel-local-metadata.png"
     break
  fi
done
cat dialog.txt
test -s "$OUT/02-keel-local-metadata.png"
sha256sum -c before.sha256
for f in "$OUT"/*.png; do
  test "$(identify -format '%wx%h' "$f")" = '1440x900'
  sha256sum "$f"
done
test "$(find "$OUT" -name '*.png' -type f | wc -l)" -eq 2
echo 'GUI SCREENSHOT QUALIFICATION PASSED'
