#!/usr/bin/env python3
"""Build standard JetBrains plugin ZIP using a local, separately verified IDEA SDK."""
import io, os, pathlib, subprocess, sys, zipfile, hashlib
root=pathlib.Path(__file__).resolve().parent
sdk=pathlib.Path(sys.argv[1]).resolve()
java=sys.argv[2] if len(sys.argv)>2 else "java"
if not (sdk/"product-info.json").is_file():
    raise SystemExit("Supply a verified unpacked IntelliJ IDEA SDK directory.")
classes=root/"build"/"classes"
classes.mkdir(parents=True,exist_ok=True)
src=sorted((root/"src/main/java").rglob("*.java"))
classpath=os.pathsep.join(str(p) for p in sorted((sdk/"lib").rglob("*.jar")))
subprocess.run([java,"--module","jdk.compiler/com.sun.tools.javac.Main","--release","21","-classpath",classpath,"-d",str(classes),*map(str,src)],check=True)
def entry(path,data,z):
    info=zipfile.ZipInfo(path,date_time=(2026,12,24,0,0,0))
    info.compress_type=zipfile.ZIP_DEFLATED
    info.external_attr=0o100644<<16
    z.writestr(info,data)
mem=io.BytesIO()
with zipfile.ZipFile(mem,"w") as jar:
    for p in sorted(classes.rglob("*.class")):
        entry(p.relative_to(classes).as_posix(),p.read_bytes(),jar)
    for p in sorted((root/"src/main/resources").rglob("*")):
        if p.is_file(): entry(p.relative_to(root/"src/main/resources").as_posix(),p.read_bytes(),jar)
    entry("META-INF/LICENSE", (root/"LICENSE").read_bytes(),jar)
out=root/"build"/"Keel-JetBrains-0.1.0.zip"
with zipfile.ZipFile(out,"w") as z:
    entry("keel-local-metadata/lib/keel-local-metadata.jar",mem.getvalue(),z)
    entry("keel-local-metadata/LICENSE",(root/"LICENSE").read_bytes(),z)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    assert len(z.namelist()) == 2
    with zipfile.ZipFile(io.BytesIO(z.read("keel-local-metadata/lib/keel-local-metadata.jar"))) as jar:
        assert jar.testzip() is None
        assert "META-INF/plugin.xml" in jar.namelist()
        assert "com/uniqueoss/keel/InspectAction.class" in jar.namelist()
        assert all(x.startswith(("com/uniqueoss/keel/","META-INF/")) for x in jar.namelist())
        print("Plugin JAR contents:", jar.namelist())
print(hashlib.sha256(out.read_bytes()).hexdigest(),out)
