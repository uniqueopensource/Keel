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
# Recognition is constrained to the visually identified Exit control's same row.
# No guessed click coordinate: require two independently preprocessed exact OCR
# readings of Continue / I Agree at a consistent coordinate to its right.
click_verified_continue() {
  python3 - "$WORK/current.png" "$RUNNER_TEMP/keel-gui-diagnostic" <<'PYCONSENT'
import csv,io,os,re,subprocess,sys
from pathlib import Path
src=Path(sys.argv[1])
def ocr(path,psm=11):
    result=subprocess.run(["tesseract",str(path),"stdout","--psm",str(psm),"tsv"],capture_output=True,text=True,check=True)
    return list(csv.DictReader(io.StringIO(result.stdout),delimiter="\t"))
rows=ocr(src)
exits=[r for r in rows if r.get("text","").strip().lower()=="exit" and float(r["conf"])>=25]
if len(exits)!=1:
    print("Cannot identify unique visible Exit control; no click and no diagnostic.");sys.exit(1)
e=exits[0]
x0=max(0,int(e["left"])-12); y0=max(0,int(e["top"])-22)
w=1440-x0; h=min(900-y0,int(e["height"])+44)
geometry=f"{w}x{h}+{x0}+{y0}"
crop=Path("agreement-controls.png")
subprocess.run(["convert",str(src),"-crop",geometry,"+repage",str(crop)],check=True)
# Font-rendering variants for small white button text on a blue background.
transforms=[
 ("scale-sharp",["-resize","300%","-unsharp","0x1"]),
 ("gray",["-colorspace","gray","-contrast-stretch","1%x1%","-resize","300%","-unsharp","0x1"]),
 ("gray-invert",["-colorspace","gray","-negate","-contrast-stretch","1%x1%","-resize","300%"]),
 ("red",["-channel","R","-separate","+channel","-contrast-stretch","1%x1%","-resize","300%"]),
 ("red-threshold",["-channel","R","-separate","+channel","-threshold","67%","-resize","300%"]),
 ("blue-threshold",["-channel","B","-separate","+channel","-threshold","87%","-resize","300%"]),
 ("gray-threshold",["-colorspace","gray","-threshold","72%","-resize","300%"]),
]
hits=[]
for name,args in transforms:
    variant=Path(f"ocr-{name}.png")
    subprocess.run(["convert",str(crop),*args,str(variant)],check=True)
    for psm in (6,7,11):
        rr=ocr(variant,psm)
        words=[r for r in rr if r.get("text","").strip()]
        groups={}
        for r in words:
            groups.setdefault((r["block_num"],r["par_num"],r["line_num"]),[]).append(r)
        for g in groups.values():
            for i,r in enumerate(g):
                label=r["text"].strip().lower()
                selected=None
                if label=="continue":
                    selected=[r]
                elif label=="i" and i+1<len(g) and g[i+1]["text"].strip().lower()=="agree":
                    selected=[r,g[i+1]]
                if selected is None: continue
                a=min(int(v["left"]) for v in selected); b=max(int(v["left"])+int(v["width"]) for v in selected)
                c=min(int(v["top"]) for v in selected); d=max(int(v["top"])+int(v["height"]) for v in selected)
                x=x0+(a+b)/6; y=y0+(c+d)/6
                if x<=int(e["left"])+int(e["width"])+12: continue
                if abs(y-(int(e["top"])+int(e["height"])/2))>18: continue
                if min(float(v["conf"]) for v in selected)<45: continue
                hits.append((name,x,y,label))
                print("Exact continuation label recognized:", name, psm, label)
clusters=[]
for hit in hits:
    for cluster in clusters:
        if abs(cluster[0][1]-hit[1])<=10 and abs(cluster[0][2]-hit[2])<=8:
            cluster.append(hit);break
    else: clusters.append([hit])
qualified=[c for c in clusters if len({x[0] for x in c})>=2]
if len(qualified)==1 and len(clusters)==1:
    c=qualified[0]
    x=round(sum(v[1] for v in c)/len(c)); y=round(sum(v[2] for v in c)/len(c))
    subprocess.run(["xdotool","mousemove",str(x),str(y),"click","1"],check=True)
    print("Clicked unambiguous visible owner-authorized continuation; did not click Exit")
    sys.exit(0)
# Diagnostic only: the exact control strip, cropped from below the agreement body.
# The synthetic isolated first-run screen contains no user credentials/files.
# Store only when OCR of the strip shows Exit (and contains no personal/account text).
control_rows=ocr(crop)
control_text=" ".join(r.get("text","") for r in control_rows)
if re.search(r"\bExit\b",control_text,re.I) and not re.search(r"@|account|email|password|sign in|https?://",control_text,re.I):
    out=Path(sys.argv[2]);out.mkdir(exist_ok=True)
    subprocess.run(["convert",str(crop),"-strip",str(out/"diagnostic-agreement-controls.png")],check=True)
    print("Saved safe agreement-controls diagnostic only (not a listing screenshot)")
print("Continuation was not unambiguously recognized; no click.")
sys.exit(1)
PYCONSENT
}
# Multi-variant recognition of exact decline labels on the already observed
# optional Data Sharing dialog. Never identify or click the affirmative button.
click_decline_telemetry() {
  python3 - "$WORK/current.png" <<'PYDECLINE'
import csv,io,re,subprocess,sys,hashlib
from pathlib import Path
src=Path(sys.argv[1])
def call(*cmd):
    return subprocess.check_output(cmd,text=True)
def ocr(path,psm):
    return list(csv.DictReader(io.StringIO(subprocess.run(["tesseract",str(path),"stdout","--psm",str(psm),"tsv"],capture_output=True,text=True,check=True).stdout),delimiter="\t"))
assert call("identify","-format","%wx%h",str(src)).strip()=="1440x900"
rows=ocr(src,11)
groups={}
for r in rows:
    if r.get("text","").strip(): groups.setdefault((r["block_num"],r["par_num"],r["line_num"]),[]).append(r)
heading=[]
for g in groups.values():
    if " ".join(r["text"] for r in g).strip().lower()=="data sharing":
        heading.append(g)
assert len(heading)==1,"No uniquely recognized fresh DATA SHARING heading"
# Parent visually reviewed genuine prior CI diagnostic at identical resolution:
# dialog x420..1020/y220..680, decline x694..790/y632..660,
# adjacent affirmative x802..1001/y632..660. Verify current active dialog
# geometry first; derive image offsets ONLY if real window matches.
wid=call("xdotool","getactivewindow").strip()
winname=call("xdotool","getwindowname",wid).strip()
info=call("xwininfo","-id",wid)
def field(label):
    m=re.search(re.escape(label)+r":\s*(-?\d+)",info)
    if not m: raise AssertionError("Missing X11 geometry "+label)
    return int(m.group(1))
x=field("Absolute upper-left X");y=field("Absolute upper-left Y")
w=field("Width");h=field("Height")
print("Fresh active window:",winname,"geometry:",x,y,w,h)
if (x,y,w,h)!=(421,240,598,435) or winname != 'Data Sharing':
    raise AssertionError("Fresh dialog geometry does not match visually reviewed reference")
dx=0;dy=0 # Verified original screenshot coordinates; client offset is not applied
def crop(name,box):
    xx,yy,ww,hh=box
    out=Path(name+".png")
    subprocess.run(["convert",str(src),"-crop",f"{ww}x{hh}+{xx+dx}+{yy+dy}","+repage",str(out)],check=True)
    return out
left=crop("fresh-decline-button",(690,628,104,36))
right=crop("fresh-affirmative-button",(798,628,207,36))
transforms=[
("original",[]),
("red-threshold",["-channel","R","-separate","+channel","-threshold","67%"]),
("gray-threshold",["-colorspace","gray","-threshold","72%"]),
("gray-contrast",["-colorspace","gray","-contrast-stretch","1%x1%"]),
("gray-inverse",["-colorspace","gray","-negate","-contrast-stretch","1%x1%"]),
("gray-threshold-50",["-colorspace","gray","-threshold","50%"]),
("gray-threshold-85",["-colorspace","gray","-threshold","85%"]),
("red-inverse",["-channel","R","-separate","+channel","-negate","-contrast-stretch","1%x1%"])
]
def recognize(path,wanted):
    matches=set()
    for name,args in transforms:
        for scale in (600,800):
            variant=Path(f"{path.stem}-{name}-{scale}.png")
            subprocess.run(["convert",str(path),*args,"-resize",f"{scale}%","-unsharp","0x1",str(variant)],check=True)
            for psm in (7,8,13):
                rr=ocr(variant,psm);words=[r for r in rr if r.get("text","").strip()]
                line=" ".join(r["text"] for r in words).strip().lower().replace("’","'")
                print("Crop OCR",path.stem,name,scale,psm,repr(line))
                if line in wanted and words and min(float(r["conf"]) for r in words)>=35:
                    matches.add(name)
                    if len(matches)>=2: return True
    return False
# Compare the exact row-major 8-bit RGB pixels against hashes measured
# from the parent's visually reviewed, hash-verified genuine diagnostic.
def pixel_hash(box):
    xx,yy,ww,hh=box
    raw=subprocess.check_output(["convert",str(src),"-crop",f"{ww}x{hh}+{xx}+{yy}","+repage","-alpha","off","-colorspace","sRGB","-depth","8","rgb:-"])
    assert len(raw)==ww*hh*3
    return hashlib.sha256(raw).hexdigest()
left_hash=pixel_hash((694,632,96,28))
right_hash=pixel_hash((802,632,199,28))
print("Fresh left RGB SHA256",left_hash)
print("Fresh right RGB SHA256",right_hash)
template_match=(left_hash=="7d4accbcd229e7e96a91d23763c3dc86b440196fdccf0cb1e3d95de57e016cc8"
    and right_hash=="4b14171e536f41f975c270313ddd40466305312d5c0750bd0c74f77d8b462909")
if template_match:
    print("Both fresh control pixel templates exactly match reviewed reference")
else:
    if not recognize(left,{"don't send","do not send"}):
        raise AssertionError("Exact decline label not independently confirmed; no click")
    if not recognize(right,{"send anonymous statistics"}):
        raise AssertionError("Adjacent affirmative label not independently confirmed; no click")
# Positively matched both buttons to prior observed geometry and fresh OCR.
# Click only the center of the identified left decline button.
subprocess.run(["xdotool","mousemove",str(742+dx),str(646+dy),"click","1"],check=True)
print("Verified fresh Data Sharing dialog and both exact button templates/labels; clicked ONLY Don't Send once.")
PYDECLINE
}
# On a safe failure, retain a separate synthetic UI diagnostic, never listing media.
# Do not export a new legal/credential/account/permission gate image or user data.
save_safe_diagnostic() {
  rc=$?
  if [ "$rc" -ne 0 ] && [ -n "${DISPLAY:-}" ]; then
    if capture "$WORK/diagnostic-full.png"; then
      ocr "$WORK/diagnostic-full.png" > "$WORK/diagnostic-ocr.txt" || true
      if ! grep -Eiq 'user agreement|license agreement|terms of service|sign in|password|email|authorize access|grant permission|@|https?://' "$WORK/diagnostic-ocr.txt"; then
        mkdir -p "$RUNNER_TEMP/keel-gui-diagnostic"
        convert "$WORK/diagnostic-full.png" -strip "$RUNNER_TEMP/keel-gui-diagnostic/diagnostic-synthetic-ui.png"
        echo "Saved safe synthetic UI failure diagnostic (not listing media)."
      fi
    fi
  fi
  kill "$IDE_PID" "$XVFB_PID" 2>/dev/null || true
  exit "$rc"
}
trap save_safe_diagnostic EXIT
# Authorised only for this exact controlled synthetic Keel-Demo fixture.
click_trust_demo() {
  sha256sum -c before.sha256
  python3 - "$WORK/current.png" "$WORK/Keel-Demo" <<'PYTRUST'
import hashlib,subprocess,sys,re
from pathlib import Path
src=Path(sys.argv[1]);root=Path(sys.argv[2]).resolve()
assert root.name=="Keel-Demo" and root.is_dir()
assert set(p.name for p in (root/".keel").iterdir())=={"config.yaml","architecture.yaml","run.yaml","state.yaml","progress.yaml"}
assert all(p.is_file() and not p.is_symlink() for p in (root/".keel").iterdir())
# No external project source, executable project files or symlinks.
# Allow only IDE-generated .idea settings and the five metadata records.
assert all(p.name in (".keel",".idea") for p in root.iterdir())
for p in root.rglob("*"):
    assert not p.is_symlink()
    if p.is_file(): assert p.suffix not in (".sh",".exe",".bat",".cmd",".ps1",".jar",".class",".so",".dll",".py",".js",".ts")
def call(*cmd):return subprocess.check_output(cmd,text=True)
assert call("identify","-format","%wx%h",str(src)).strip()=="1440x900"
wid=call("xdotool","getactivewindow").strip()
name=call("xdotool","getwindowname",wid).strip()
info=call("xwininfo","-id",wid)
def get(label):return int(re.search(re.escape(label)+r":\s*(-?\d+)",info).group(1))
x,y,w,h=(get(k) for k in ("Absolute upper-left X","Absolute upper-left Y","Width","Height"))
print("Fresh trust active window:",name,"geometry",x,y,w,h)
assert 380<=x<=430 and 330<=y<=390 and 600<=w<=670 and 140<=h<=230
# Every region is taken from the owner's visually reviewed verified diagnostic,
# at absolute 1440x900 coordinates; raw row-major RGB 8-bit exact hashes.
regions=[
 ("Trust Project",(620,503,113,29),"a2fae39ea7c2b11a3a765ea4a186a72e17c767f7bfa64e7c1e6a824e20c7b958"),
 ("Preview in Safe Mode",(743,504,165,27),"c677f6404c38ce06cd1e077422e0bb7a325195e25b61965ebf8791b8c5a2947e"),
 ("Don't Open",(920,504,99,27),"95d9aafdde8f36151603e4c8d43815646863097324a4ffb5cb01dd2aca592688"),
 ("Trust all projects checkbox UNCHECKED",(466,471,16,17),"8935b68f29d4c9c838ede0e754978f954b3869ffeb26f1f88edcc1af3dd230d9"),
 ("Trust and Open Project Keel-Demo heading",(466,375,247,25),"7593ce0c0fc3d587cacb49b95e84df78ebd7fa2accd31ebc5673e5e61e8a466a")
]
for label,(xx,yy,ww,hh),expected in regions:
    raw=subprocess.check_output(["convert",str(src),"-crop",f"{ww}x{hh}+{xx}+{yy}","+repage","-alpha","off","-colorspace","sRGB","-depth","8","rgb:-"])
    assert len(raw)==ww*hh*3
    observed=hashlib.sha256(raw).hexdigest()
    print("Fresh trust dialog pixel SHA",label,observed)
    assert observed==expected,"Mismatch in exact reviewed trust dialog region "+label
# All five regions match, including exact project name and unchecked broad-trust checkbox.
# Click only the singular approved project's Trust Project button, never checkbox or other buttons.
subprocess.run(["xdotool","mousemove","676","517","click","1"],check=True)
print("Verified all five exact trust dialog templates. Trusted only controlled Keel-Demo.")
PYTRUST
}
agreement_accepted=0
telemetry_declined=0
project_trusted=0
project_ready=0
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
    if ! click_verified_continue; then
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
    test "$telemetry_declined" -eq 0 || { cat screen.txt; echo "Data Sharing prompt did not dismiss after one verified decline"; exit 1; }
    click_decline_telemetry || { cat screen.txt; exit 1; }
    telemetry_declined=1
    sleep 5
    continue
  fi
  if grep -Eiq 'Import Settings|Import settings' screen.txt; then
    click_exact_line '(Do not import settings|Skip Import|Skip)' || { cat screen.txt; exit 1; }
    continue
  fi
  if grep -Eiq 'Trust (and Open )?(the )?Project|Trust Project' screen.txt; then
    test "$project_trusted" -eq 0 || { cat screen.txt; echo "Trust prompt did not dismiss"; exit 1; }
    click_trust_demo || { cat screen.txt; exit 1; }
    project_trusted=1
    sleep 8
    continue
  fi
  active_title=$(xdotool getactivewindow getwindowname 2>/dev/null || true)
  if [ "$project_trusted" -eq 1 ] && [[ "$active_title" == *Keel-Demo* ]] && [[ "$active_title" != *Trust* ]]; then
    echo "Active trusted synthetic project window: $active_title"
    xdotool getactivewindow windowsize 1440 900 || true
    xdotool getactivewindow windowmove 0 0 || true
    sleep 6
    project_ready=1
    break
  fi
done
echo "IDE current screen:"
cat screen.txt
test "$project_ready" -eq 1 || { echo "Actual trusted project window was not observed"; exit 1; }
# Polish the actual live GUI only: open an existing canonical fixture file
# and dismiss first-run transient notifications through ordinary Find Action.
# No pixel editing, no changes to feature settings or plugin/package, no AI
# promotion button, no sign-in/install. The original fixture hashes must match.
read_visible() {
  local target="$1" result="$2"
  ocr "$target" > "$result"
  convert "$target" -colorspace gray -negate -contrast-stretch 1%x1% -resize 150% "$WORK/polish-contrast.png"
  ocr "$WORK/polish-contrast.png" >> "$result"
}
# Let ordinary indexing settle, reasonably bounded; don't interact with promotions.
for i in {1..10}; do
  sleep 5
  capture "$WORK/current.png"
  read_visible "$WORK/current.png" "$WORK/polish.txt"
  if ! grep -Eiq 'Analyzing project|Indexing' "$WORK/polish.txt"; then break; fi
done
test -f "$WORK/Keel-Demo/.keel/architecture.yaml"
xdotool key ctrl+shift+n
sleep 2
capture "$WORK/current.png"
read_visible "$WORK/current.png" "$WORK/polish.txt"
if grep -Eiq 'Files|Enter file name' "$WORK/polish.txt"; then
  xdotool type --delay 80 'architecture.yaml'
  sleep 3
  capture "$WORK/current.png"
  read_visible "$WORK/current.png" "$WORK/polish.txt"
  cat "$WORK/polish.txt"
  if grep -Eiq 'architecture[.]yaml' "$WORK/polish.txt" && grep -Eiq '[.]keel|Keel-Demo' "$WORK/polish.txt"; then
    xdotool key Return
    sleep 5
    capture "$WORK/current.png"
    read_visible "$WORK/current.png" "$WORK/polish.txt"
    if grep -Eiq 'architecture[.]yaml' "$WORK/polish.txt" && grep -Eiq '"modules"|dependencies|observation_complete|language' "$WORK/polish.txt"; then
      echo "Actual synthetic architecture.yaml open in editor"
    else
      echo "Could not confirm actual fixture editor; best authentic UI retained"
      xdotool key Escape
    fi
  else
    echo "Fixture file result was not recognized; do not activate uncertain result"
    xdotool key Escape
  fi
else
  echo "File-search UI was not recognized; do not type"
  xdotool key Escape
fi
# Find the ordinary notification dismissal action. Don't modify settings
# or silence future notifications. Logs remain available for actual warnings.
xdotool key ctrl+shift+a
sleep 2
capture "$WORK/current.png"
read_visible "$WORK/current.png" "$WORK/polish.txt"
if grep -Eiq 'Actions|Find Action' "$WORK/polish.txt"; then
  xdotool type --delay 80 'Clear All Notifications'
  sleep 3
  capture "$WORK/current.png"
  read_visible "$WORK/current.png" "$WORK/polish.txt"
  cat "$WORK/polish.txt"
  # Require an action result (rather than merely typed query) with its exact
  # visible label; OCR duplicates across original/contrast views are not enough.
  ocr "$WORK/current.png" > "$WORK/notification-original.txt"
  if [ "$(grep -Eic 'Clear All Notifications' "$WORK/notification-original.txt" || true)" -ge 2 ]; then
    xdotool key Return
    sleep 3
    echo "Dismissed current notifications through verified UI action"
  else
    echo "Notification dismissal action not positively identified; leave notices intact"
    xdotool key Escape
  fi
else
  echo "Find Action UI not confirmed; leave notifications intact"
  xdotool key Escape
fi
# Ensure no unexpected user interaction gates before capture.
capture "$WORK/current.png"
read_visible "$WORK/current.png" "$WORK/polish.txt"
if grep -Eiq 'user agreement|license agreement|terms of service|sign in to|authorize access|grant permission' "$WORK/polish.txt"; then
  cat "$WORK/polish.txt"; echo "Unexpected gate after ordinary GUI actions"; exit 1
fi
# Use IntelliJ's real Find Action UI (not a screenshot mock).
xdotool key ctrl+shift+a
sleep 2
xdotool type --delay 75 'Keel: Inspect Local Metadata'
sleep 5
capture "$OUT/01-keel-find-action.png"
ocr "$OUT/01-keel-find-action.png" > action.txt
convert "$OUT/01-keel-find-action.png" -colorspace gray -negate -contrast-stretch 1%x1% -resize 150% "$WORK/action-contrast.png"
ocr "$WORK/action-contrast.png" >> action.txt
cat action.txt
grep -Eiq 'Keel.*Inspect|Inspect Local Metadata' action.txt
xdotool key Return
for i in {1..25}; do
  sleep 2
  capture "$WORK/current.png"
  ocr "$WORK/current.png" > dialog.txt
  convert "$WORK/current.png" -colorspace gray -negate -contrast-stretch 1%x1% -resize 150% "$WORK/dialog-contrast.png"
  ocr "$WORK/dialog-contrast.png" >> dialog.txt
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
