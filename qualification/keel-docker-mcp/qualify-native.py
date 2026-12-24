#!/usr/bin/env python3
"""Opt-in test for a disposable native Linux Docker runner. No publication or network tools."""
import gzip, hashlib, io, json, os, pathlib, platform, subprocess, tarfile, tempfile
P=pathlib.Path(__file__).resolve().parent
BASE="ghcr.io/uniqueopensource/keel@sha256:720f6e54518117b83e1713427423b60c74af69578df9e18c95b69bf8b0ab8eb3"
BUILDER="node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202"
MCP_SHA="e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875"
CLI_SHA="bdc779b5d260f5bddcb20a41fd396c7b8b19c0c7b4e7a6ce0187646d2eaf2394"
sha=lambda b:hashlib.sha256(b).hexdigest()
def run(*args,**kw):
    return subprocess.run(args,check=True,text=True,capture_output=True,timeout=180,**kw).stdout
def filehash(p):
    return sha(p.read_bytes())
def requests():
    request=lambda i,m,p=None:{"jsonrpc":"2.0","id":i,"method":m,**({"params":p} if p is not None else {})}
    return [request(1,"initialize",{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"keel-docker-qualification","version":"1"}}),{"jsonrpc":"2.0","method":"notifications/initialized"},request(2,"tools/list"),request(3,"tools/call",{"name":"keel_project_summary","arguments":{}}),request(4,"tools/call",{"name":"keel_check_metadata","arguments":{}}),request(5,"tools/call",{"name":"keel_project_summary","arguments":{"root":"/unused"}})]
def verify_responses(text):
    assert "PRIVATE_FIXTURE_MARKER" not in text and "/workspace" not in text
    response=[json.loads(x) for x in text.splitlines() if x.strip()]
    assert len(response)==5 and response[0]["result"]["protocolVersion"]=="2025-11-25"
    tools=response[1]["result"]["tools"]
    assert [x["name"] for x in tools]==["keel_project_summary","keel_check_metadata"]
    assert all(x["annotations"]["readOnlyHint"] and x["inputSchema"]["additionalProperties"] is False for x in tools)
    assert json.loads(response[2]["result"]["content"][0]["text"])["architecture"]["status"]=="readable"
    assert json.loads(response[3]["result"]["content"][0]["text"])["ok"] is True
    assert response[4]["error"]["code"]==-32602
def verify_image(saved,arch,expected_id=None):
    provenance=json.loads((P/"base-provenance.json").read_text())
    manifest=json.loads((P/"scratch-runtime-manifest.json").read_text())
    pkg=json.loads((P/"package-files.json").read_text())
    expected={r["destination"].lstrip("/"):(r["sha256"],int(r["mode"],8)) for r in manifest["platforms"][arch]["runtimeFiles"]}
    expected.update({"opt/keel-mcp/"+n:(r["sha256"],0o444) for n,r in pkg.items()})
    generated={"etc/passwd","etc/group","etc/nsswitch.conf","usr/share/doc/keel-mcp/THIRD-PARTY-SOURCES.txt","usr/share/doc/keel-mcp/RUNTIME-PROVENANCE.json"}
    seen={}; dirs=set()
    with tarfile.open(saved) as image:
        items=json.load(image.extractfile("manifest.json"));assert len(items)==1
        item=items[0]; config_raw=image.extractfile(item["Config"]).read()
        if expected_id: assert "sha256:"+sha(config_raw)==expected_id
        cfg=json.loads(config_raw); assert cfg["architecture"]==arch and cfg["os"]=="linux"
        assert cfg["config"]["User"]=="1000:1000"
        assert cfg["config"]["Entrypoint"]==["/usr/local/bin/node","/opt/keel-mcp/bin/mcp.mjs","--root","/workspace"]
        assert not cfg["config"].get("Cmd")
        assert not cfg["config"].get("ExposedPorts")
        assert cfg["config"]["WorkingDir"]=="/workspace"
        diffs=cfg["rootfs"]["diff_ids"]
        assert 1<=len(diffs)<=2 and len(diffs)==len(item["Layers"])
        assert not set(diffs)&{d for p in provenance["platforms"].values() for d in p["diffIDs"] if d!="sha256:5f70bf18a086007016e948b04aed3b82103a36bea41755b6cddfaf10ace3c6ef"}
        for i,(name,diff) in enumerate(zip(item["Layers"],diffs)):
            raw=image.extractfile(name).read(); raw=gzip.decompress(raw) if raw.startswith(b"\x1f\x8b") else raw
            assert "sha256:"+sha(raw)==diff
            with tarfile.open(fileobj=io.BytesIO(raw)) as layer:
                entries=layer.getmembers()
                if i: assert len(entries)==0, "unexpected second layer"
                for e in entries:
                    p=e.name.removeprefix("./").rstrip("/")
                    if not p: continue
                    assert ".." not in pathlib.PurePosixPath(p).parts and not p.startswith("/") and ".wh." not in p
                    assert e.isdir() or e.isfile()
                    if e.isdir():
                        assert p in {"workspace","home","home/keel","tmp"} or any(n.startswith(p+"/") for n in set(expected)|generated),p
                        assert p not in dirs and e.uid==(1000 if p in {"workspace","home/keel"} else 0) and e.gid==(1000 if p in {"workspace","home/keel"} else 0),p
                        assert e.mode==(0o1777 if p=="tmp" else 0o755),p
                        dirs.add(p)
                        continue
                    assert p not in seen and p in (set(expected)|generated) and e.uid==0 and e.gid==0,p
                    blob=layer.extractfile(e).read()
                    assert e.mode&0o222==0, p
                    if p in expected: assert (sha(blob),e.mode)==expected[p],p
                    seen[p]=blob if p in generated else None
        assert set(seen)==set(expected)|generated
        recorded=json.loads(seen["usr/share/doc/keel-mcp/RUNTIME-PROVENANCE.json"])
        assert recorded["packageSHA256"]==MCP_SHA
        assert recorded["architecture"]==arch
        assert len(recorded["files"])==len(expected)+4
        records={r["name"].lstrip("/"):(r["sha256"],int(r["mode"],8)) for r in recorded["files"]}
        assert set(records)==(set(seen)-{"usr/share/doc/keel-mcp/RUNTIME-PROVENANCE.json"})
        assert all(records[k]==v for k,v in expected.items())
        assert all(records[k]==(sha(seen[k]),0o444) for k in generated if k in records)
        assert b"Keel MCP 0.1.0" in seen["usr/share/doc/keel-mcp/THIRD-PARTY-SOURCES.txt"]
        assert b"5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9" in seen["usr/share/doc/keel-mcp/THIRD-PARTY-SOURCES.txt"]
    return len(seen),diffs
def main(retain_for_gateway=False):
    arch={"x86_64":"amd64","aarch64":"arm64"}.get(platform.machine())
    assert platform.system()=="Linux" and arch is not None
    assert filehash(P/"uniqueoss-keel-mcp-0.1.0.tgz")==MCP_SHA
    assert filehash(P/"uniqueoss-keel-0.1.0.tgz")==CLI_SHA
    assert run("node","--version").strip()=="v24.24.0"
    # Explicit public pinned fetch only. Native build has network disabled.
    for img in (BASE,BUILDER): run("docker","pull",img)
    image="keel-mcp-local:0.1.0"
    before=subprocess.run(["docker","image","inspect",image],capture_output=True)
    assert before.returncode!=0,"refusing to overwrite an existing local image"
    with tempfile.TemporaryDirectory(prefix="keel-mcp-docker-test-") as tmp:
        tmp=pathlib.Path(tmp); fixture=tmp/"project"; fixture.mkdir(); fixture.chmod(0o755)
        (fixture/"package.json").write_text('{"name":"keel-smoke","scripts":{"test":"node example.js"},"dependencies":{"react":"^18.2.0"}}')
        (fixture/"example.js").write_text("export const x=1;\n")
        cli=tmp/"cli";cli.mkdir()
        with tarfile.open(P/"uniqueoss-keel-0.1.0.tgz") as tar:
            for m in tar:
                assert m.isfile() and m.name.startswith("package/")
                n=m.name.removeprefix("package/");assert ".." not in pathlib.PurePosixPath(n).parts
                f=cli/n;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(tar.extractfile(m).read())
        run("node",str(cli/"bin/keel.mjs"),"--root",str(fixture),"init")
        md=fixture/".keel"; archdoc=md/"architecture.yaml"; value=json.loads(archdoc.read_text());value["project"]["frameworks"].append("PRIVATE_FIXTURE_MARKER");archdoc.write_text(json.dumps(value))
        for p in md.iterdir():
            if p.is_file():p.chmod(0o444)
        md.chmod(0o755)
        run("docker","build","--network","none","--pull=false","--platform","linux/"+arch,"-t",image,str(P))
        completed=False
        try:
            image_inspect=json.loads(run("docker","image","inspect",image))[0]
            assert image_inspect["Architecture"]==arch
            run("docker","save","-o",str(tmp/"image.tar"),image)
            count,diffs=verify_image(tmp/"image.tar",arch,image_inspect["Id"]);print("Exact image filesystem files",count,"diffIDs",diffs)
            args=["docker","create","-i","--network","none","--read-only","--cap-drop","ALL","--security-opt","no-new-privileges","--pids-limit","64","--memory","512m","--mount","type=bind,source="+str(md)+",target=/workspace/.keel,readonly",image]
            cid=run(*args).strip()
            try:
                c=json.loads(run("docker","inspect",cid))[0]
                assert c["HostConfig"]["ReadonlyRootfs"] and c["HostConfig"]["NetworkMode"]=="none"
                assert c["Config"]["User"]=="1000:1000" and c["HostConfig"]["CapDrop"]==["ALL"]
                assert len(c["Mounts"])==1 and not c["Mounts"][0]["RW"] and c["Mounts"][0]["Destination"]=="/workspace/.keel"
                digest=filehash(archdoc)
                stdout=run("docker","start","-a","-i",cid,input="".join(json.dumps(x)+"\n" for x in requests()))
                verify_responses(stdout)
                assert filehash(archdoc)==digest
                print("Actual read-only offline entrypoint and all probe responses PASS")
            finally: run("docker","rm",cid)
            p=subprocess.run(["docker","run","--rm","--network","none","--read-only",image],input="",text=True,capture_output=True,timeout=30)
            assert p.returncode!=0 and "startup" in p.stderr, "unmounted project must fail closed"
            print("Missing mount fails closed")
            completed=True
        finally:
            if not (completed and retain_for_gateway): run("docker","image","rm",image)
if __name__=="__main__": main()
