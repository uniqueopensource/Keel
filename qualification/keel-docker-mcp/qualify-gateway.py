#!/usr/bin/env python3
"""Disposable native Linux runner only. Uses an isolated HOME, no publication or client installation."""
import hashlib, importlib.util, io, json, os, pathlib, platform, selectors, subprocess, tarfile, tempfile, time, urllib.request
P=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("qualify_native",P/"qualify-native.py"); native=importlib.util.module_from_spec(spec);spec.loader.exec_module(native)
GATEWAY={
 "amd64":(17275273,"e4df4c2dcc013011519da70a546589d8db0c1461a0050070239339675cfca98c"),
 "arm64":(15640753,"9d833fffb523c290cbd6e69d830a6f525998de0096cddb484ffecd7ce1d3096d")
}
IMAGE="keel-mcp-local:0.1.0"
def h(x):return hashlib.sha256(x).hexdigest()
def checked(args,env,timeout=90):
    r=subprocess.run(args,check=True,capture_output=True,text=True,timeout=timeout,env=env)
    return r.stdout
EXPECTED=("keel_project_summary","keel_check_metadata")
def resolve_tools(tools):
    names=[x.get("name") for x in tools]
    permitted=set(EXPECTED)|{"keel-mcp__"+x for x in EXPECTED}
    recognized=[x for x in names if isinstance(x,str) and x in permitted]
    print("Recognized Keel names:",sorted(recognized),"; other tool count:",len(names)-len(recognized),flush=True)
    assert len(names)==len(recognized)==2,"Gateway expected exactly two approved tools"
    resolved={}
    for name in EXPECTED:
        matches=[x for x in recognized if x in (name,"keel-mcp__"+name)]
        assert len(matches)==1,"Keel discovery failed"
        resolved[name]=matches[0]
    return resolved
def report_diagnostics(path):
    # Output only fixed categories, never raw log content, host paths or tool responses.
    data=path.read_bytes()[-1048576:].lower()
    groups={"image_unavailable":(b"pull access denied",b"no such image",b"manifest unknown",b"image not found",b"failed to pull"),
            "mount_or_config":(b"invalid mount",b"bind source path",b"volume",b"configuration",b"config not found"),
            "server_start":(b"failed to start",b"cannot start",b"failed to create",b"exit status"),
            "transport":(b"connection refused",b"broken pipe",b"unexpected eof",b"timeout",b"context deadline"),
            "permission":(b"permission denied",b"unauthorized",b"forbidden"),
            "discovery":(b"list tools",b"tools/list",b"discover")}
    print("Gateway diagnostic categories:",[k for k,v in groups.items() if any(x in data for x in v)] or ["unclassified"],flush=True)
def run_gateway(tmp,env,exe,md):
    cmd=[str(exe),"gateway","run","--profile","keel-review","--transport","stdio","--block-network","--static","--long-lived","--watch=false","--log-calls=false"]
    with (tmp/"gateway-diagnostics.log").open("wb") as err:
        proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err,env=env,start_new_session=True)
        sel=selectors.DefaultSelector();sel.register(proc.stdout,selectors.EVENT_READ);buffer=b""
        def send(msg):
            proc.stdin.write((json.dumps(msg)+"\n").encode());proc.stdin.flush()
        def receive(expected):
            nonlocal buffer
            deadline=time.monotonic()+75
            while time.monotonic()<deadline:
                while b"\n" in buffer:
                    line,buffer=buffer.split(b"\n",1)
                    if not line.strip():continue
                    msg=json.loads(line);assert "PRIVATE_FIXTURE_MARKER" not in line.decode()
                    if msg.get("id")==expected:
                        assert "error" not in msg,"Gateway returned an RPC error";return msg["result"]
                if not sel.select(max(0.1,deadline-time.monotonic())):break
                data=os.read(proc.stdout.fileno(),65536)
                if not data:break
                buffer+=data
                assert len(buffer)<=1024*1024,"excess output"
            raise RuntimeError("Gateway did not return expected response "+str(expected))
        def call(i,name,args=None):
            send({"jsonrpc":"2.0","id":i,"method":"tools/call","params":{"name":name,"arguments":args or {}}});return receive(i)
        try:
            send({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"keel-qualification","version":"1"}}})
            init=receive(1);assert isinstance(init.get("protocolVersion"),str)
            send({"jsonrpc":"2.0","method":"notifications/initialized"})
            send({"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}})
            resolved=resolve_tools(receive(2)["tools"])
            for name in EXPECTED:
                result=call(3 if name.endswith("summary") else 4,resolved[name])
                assert not result.get("isError",False)
                value=json.loads(result["content"][0]["text"])
                assert (value["architecture"]["status"]=="readable" if name.endswith("summary") else value["ok"] is True)
            # Inspect only the explicitly test-created image container while its process is alive.
            ids=checked(["docker","ps","-q","--filter","ancestor="+IMAGE],env).splitlines()
            assert len(ids)==1,"expected one isolated MCP container"
            c=json.loads(checked(["docker","inspect",ids[0]],env))[0]
            assert c["Config"]["User"]=="1000:1000" and c["HostConfig"]["NetworkMode"]=="none"
            assert not c["HostConfig"]["Privileged"]
            assert any("no-new-privileges" in x for x in c["HostConfig"]["SecurityOpt"])
            assert len(c["Mounts"])==1,"unexpected mount"
            m=c["Mounts"][0]
            assert m["Type"]=="bind" and m["Source"]==str(md) and m["Destination"]=="/workspace/.keel" and not m["RW"]
            print("Actual Gateway discovery and both MCP calls passed; exact mount read-only and network none.")
        except Exception:
            err.flush();report_diagnostics(tmp/"gateway-diagnostics.log")
            raise
        finally:
            proc.stdin.close();sel.close()
            try:proc.wait(timeout=15)
            except subprocess.TimeoutExpired:proc.terminate();proc.wait(timeout=10)
def main():
    arch={"x86_64":"amd64","aarch64":"arm64"}.get(platform.machine())
    assert arch and platform.system()=="Linux"
    assert not subprocess.run(["docker","image","inspect",IMAGE],capture_output=True).returncode==0,"existing image"
    native.main(retain_for_gateway=True)
    try:
        with tempfile.TemporaryDirectory(prefix="keel-mcp-gateway-") as td:
            tmp=pathlib.Path(td);home=tmp/"home";dc=home/".docker";catalogs=dc/"mcp/catalogs";catalogs.mkdir(parents=True)
            # No GitHub token, Docker login credential, host MCP settings or user HOME inherited.
            env={"PATH":os.environ["PATH"],"HOME":str(home),"DOCKER_CONFIG":str(dc),"LANG":"C.UTF-8"}
            size,digest=GATEWAY[arch]
            url="https://github.com/docker/mcp-gateway/releases/download/v0.44.3/docker-mcp-linux-"+arch+".tar.gz"
            data=urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Keel synthetic qualification"}),timeout=75).read(size+1)
            assert len(data)==size and h(data)==digest,"Gateway asset integrity failure"
            with tarfile.open(fileobj=io.BytesIO(data)) as tf:
                members=tf.getmembers();assert len(members)==1 and members[0].isfile() and pathlib.PurePosixPath(members[0].name).name=="docker-mcp"
                exe=tmp/"docker-mcp";exe.write_bytes(tf.extractfile(members[0]).read());exe.chmod(0o500)
            assert checked([str(exe),"version"],env).strip()=="v0.44.3"
            # Approved synthetic fixture only. Do not introduce host trusted paths or weaken safety.
            md=(tmp/"metadata");md.mkdir(mode=0o755);tmp.chmod(0o755)
            proj=tmp/"project";proj.mkdir(mode=0o755)
            (proj/"package.json").write_text('{"name":"keel-gateway-test","scripts":{"test":"node example.js"},"dependencies":{"react":"^18.2.0"}}')
            (proj/"example.js").write_text("export const x=1;\n")
            cli=tmp/"cli";cli.mkdir()
            with tarfile.open(P/"uniqueoss-keel-0.1.0.tgz") as t:
                for m in t:
                    assert m.isfile() and m.name.startswith("package/")
                    n=m.name.removeprefix("package/");assert ".." not in pathlib.PurePosixPath(n).parts
                    dst=cli/n;dst.parent.mkdir(parents=True,exist_ok=True);dst.write_bytes(t.extractfile(m).read())
            checked(["node",str(cli/"bin/keel.mjs"),"--root",str(proj),"init"],env)
            allowed=("architecture","run","conventions","gotchas","ownership","state","progress","template","links","config")
            for n in allowed:
                f=md/(n+".yaml");f.write_bytes((proj/".keel"/(n+".yaml")).read_bytes());f.chmod(0o444)
            d=md/"architecture.yaml";d.chmod(0o644);a=json.loads(d.read_text());a["project"]["frameworks"].append("PRIVATE_FIXTURE_MARKER");d.write_text(json.dumps(a));d.chmod(0o444)
            before={p.name:h(p.read_bytes()) for p in md.iterdir()}
            (catalogs/"keel-mcp.server.json").write_bytes((P/"keel-mcp.server.json").read_bytes())
            checked([str(exe),"feature","enable","profiles"],env)
            checked([str(exe),"feature","disable","dynamic-tools"],env)
            # Local OCI catalog and profile state only; never call catalog/profile push.
            local_catalog="keel-test-catalog:0.1.0"
            checked([str(exe),"catalog","create",local_catalog,"--title","Keel synthetic qualification","--server","file://keel-mcp.server.json"],env)
            shown=checked([str(exe),"catalog","show",local_catalog,"--format","json","--pull","never"],env)
            assert "keel-mcp" in shown and "disableNetwork" in shown and ":ro" in shown
            checked([str(exe),"profile","create","--name","Keel review","--id","keel-review","--server","file://keel-mcp.server.json"],env)
            checked([str(exe),"profile","config","keel-review","--set","keel-mcp.metadata_path="+str(md)],env)
            run_gateway(tmp,env,exe,md)
            assert before=={p.name:h(p.read_bytes()) for p in md.iterdir()}
            print("Toolkit local catalog import and profile gateway test passed; fixture unchanged.")
    finally:
        # Remove only the exact temporary test image created by native.main.
        native.run("docker","image","rm",IMAGE)
if __name__=="__main__":main()
