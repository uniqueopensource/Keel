#!/usr/bin/env bash
set -euo pipefail
test "$(uname -s)" = Linux
test "$(uname -m)" = x86_64
BASE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d "${RUNNER_TEMP:?}/keel-jetbrains.XXXXXXXX")
cd "$WORK"
echo "Disposable test workspace created."
cp -R "$BASE/plugin" "$BASE/harness" "$BASE/Keel-JetBrains-0.1.0.zip" .
printf '%s  %s\n' a6cbdf6b9fa0508881be1157157de46be1c55122019576ae3107202cde4fddd1 Keel-JetBrains-0.1.0.zip | sha256sum -c
# Official JetBrains distribution and verifier, only exact expected hashes.
curl -fLsS --max-time 600 -o idea-2026.3.tar.gz https://download.jetbrains.com/idea/idea-2026.3.tar.gz
printf '%s  %s\n' 6a53ff71f4a06add4c97edc4efe86c83119ff82e5b5e9f1db62fc95995bd6b25 idea-2026.3.tar.gz | sha256sum -c
tar --no-same-owner -xzf idea-2026.3.tar.gz
SDK="$WORK/idea-IU-263.7307.200"
python3 - "$SDK/product-info.json" <<'PY'
import json,sys
j=json.load(open(sys.argv[1]))
assert j["version"]=="2026.3" and j["buildNumber"]=="263.7307.200"
assert "com.intellij.modules.arch.x86_64" in j["modules"]
assert "com.intellij.modules.os.linux" in j["modules"]
print("Exact native qualified target confirmed:",j["version"],j["buildNumber"])
PY
"$SDK/jbr/bin/java" -version
mkdir -p core-test/classes core-test/work
"$SDK/jbr/bin/java" --module jdk.compiler/com.sun.tools.javac.Main --release 21 -d core-test/classes plugin/src/main/java/com/uniqueoss/keel/{MetadataInspector,StrictJson}.java plugin/src/test/java/com/uniqueoss/keel/MetadataInspectorTest.java
"$SDK/jbr/bin/java" -cp core-test/classes com.uniqueoss.keel.MetadataInspectorTest core-test/work plugin/fixtures/example | tee core-tests.log
grep -Fx 'TOTAL 16/16 passed' core-tests.log
python3 plugin/build.py "$SDK" "$SDK/jbr/bin/java"
cmp Keel-JetBrains-0.1.0.zip plugin/build/Keel-JetBrains-0.1.0.zip
echo "Rebuilt archive matches exact upload candidate."
# Independent official bytecode verifier, no remote dependency fetching or suppressions.
curl -fLsS --max-time 180 -o verifier.jar https://github.com/JetBrains/intellij-plugin-verifier/releases/download/1.411/verifier-cli-1.411-all.jar
printf '%s  %s\n' d6cc1c1f17761bb5efff187f98b63fb792c7ef2a2fb9202bb5dbea05ebc02bfa verifier.jar | sha256sum -c
mkdir verifier-home verifier-results
HOME="$WORK/verifier-home" "$SDK/jbr/bin/java" -Duser.home="$WORK/verifier-home" -jar verifier.jar check-plugin "$WORK/Keel-JetBrains-0.1.0.zip" "$SDK" -offline -runtime-dir "$SDK/jbr" -verification-reports-dir "$WORK/verifier-results" | tee verifier.log
# Report and require successful compatibility. Never ignore missing plugin classes.
tail -45 verifier.log
python3 - <<'PYVER'
from pathlib import Path
reports=list(Path("verifier-results").rglob("verification-verdict.txt"))
assert len(reports)==1, "exact compatibility verdict missing or ambiguous"
verdict=reports[0].read_text()
print("Official verifier verdict:",verdict)
for name in ["invalid-plugin.txt","compatibility-problems.txt","compatibility-warnings.txt","internal-api-usages.txt","override-only-usages.txt","non-extendable-api-usages.txt","plugin-structure-warnings.txt"]:
    found=list(Path("verifier-results").rglob(name))
    if found:
        for f in found: print(f.read_text())
        raise SystemExit("Plugin verification requires review: "+name)
if "incompatible" in verdict.lower() or "invalid" in verdict.lower() or "failed" in verdict.lower() or ("compatible" not in verdict.lower() and "no problems" not in verdict.lower()):
    raise SystemExit("Unexpected or nonpassing compatibility verdict")
PYVER
# Install the exact release candidate on disk, with a separate test-only plugin.
mkdir -p harness/classes sandbox-home sandbox-config sandbox-system sandbox-logs sandbox-plugins sandbox-fixture
CP=$(find "$SDK/lib" -name '*.jar' -printf '%p:' | sed 's/:$//')
"$SDK/jbr/bin/java" --module jdk.compiler/com.sun.tools.javac.Main --release 21 -classpath "$CP" -d harness/classes harness/src/com/uniqueoss/keel/qualification/ProbeStarter.java
python3 - <<'PY'
from pathlib import Path
import zipfile
root=Path('.')
with zipfile.ZipFile('Keel-JetBrains-0.1.0.zip') as z:
 assert set(z.namelist())=={'keel-local-metadata/lib/keel-local-metadata.jar','keel-local-metadata/LICENSE'}
 z.extractall(root/'sandbox-plugins')
out=root/'sandbox-plugins/keel-qualification/lib/harness.jar'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w') as z:
 for p in (root/'harness/classes').rglob('*.class'):
  z.write(p,p.relative_to(root/'harness/classes').as_posix())
 z.write(root/'harness/META-INF/plugin.xml','META-INF/plugin.xml')
PY
cp -R plugin/fixtures/example/.keel sandbox-fixture/
find sandbox-fixture/.keel -type f -print0 | sort -z | xargs -0 sha256sum > before.sha256
cat > test-idea.properties <<PROPS
idea.config.path=$WORK/sandbox-config
idea.system.path=$WORK/sandbox-system
idea.plugins.path=$WORK/sandbox-plugins
idea.log.path=$WORK/sandbox-logs
PROPS
cp "$SDK/bin/idea64.vmoptions" test-idea.vmoptions
printf '%s\n' "-Duser.home=$WORK/sandbox-home" '-Djava.awt.headless=true' '-Dide.no.platform.update=true' '-Didea.no.launcher=true' >> test-idea.vmoptions
HOME="$WORK/sandbox-home" XDG_CONFIG_HOME="$WORK/sandbox-config" XDG_CACHE_HOME="$WORK/sandbox-system" XDG_DATA_HOME="$WORK/sandbox-home" IDEA_PROPERTIES="$WORK/test-idea.properties" IDEA_VM_OPTIONS="$WORK/test-idea.vmoptions" timeout 180s "$SDK/bin/idea.sh" keel-test-only "$WORK/sandbox-fixture" 2>&1 | tee host.log
grep -Fx 'HOST TEST RESULT 4/4' host.log
sha256sum -c before.sha256
echo "Native installed action smoke and unchanged fixture verified."
