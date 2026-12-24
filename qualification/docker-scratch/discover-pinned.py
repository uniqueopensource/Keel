"""Static discovery from exact public pinned Node image. Does not execute image or ELF."""
import urllib.request, urllib.parse, pathlib, hashlib, json, tarfile, io, re, posixpath, subprocess, os, zipfile, sys
from collections import deque
ROOT=pathlib.Path(__file__).resolve().parent
if len(sys.argv)!=2: raise SystemExit('Supply exact published Debian/Node source bundle in a fresh discovery directory')
SOURCE_BUNDLE=pathlib.Path(sys.argv[1]).resolve()
with SOURCE_BUNDLE.open('rb') as f: assert hashlib.file_digest(f,'sha256').hexdigest()=='5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9'
def evidence(name):
 with zipfile.ZipFile(SOURCE_BUNDLE) as z:
  info=z.getinfo(name);assert info.file_size<=32*1024*1024
  return z.read(info)
INDEX='sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
TARGETS={
 'amd64':('sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0','x86_64-linux-gnu','Advanced Micro Devices X86-64'),
 'arm64':('sha256:d7c0d0e26a08caae4633b9be54935402065f0fa12746fbeabc4ce59a2e19c365','aarch64-linux-gnu','AArch64')}
PKG_ROWS=json.loads(evidence('evidence/debian-source-inventory.json'))['debian_binary_rows']
PKGS={r[0]:{'binary':r[0],'version':r[1],'sourcePackage':r[2],'sourceVersion':r[3]} for r in PKG_ROWS}
assert len(PKGS)==88
NOTICE_ROWS=json.loads(evidence('debian-runtime-notice-evidence.json'))
class DropAuthRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  out=super().redirect_request(req,fp,code,msg,headers,newurl)
  if out and urllib.parse.urlsplit(newurl).netloc!=urllib.parse.urlsplit(req.full_url).netloc: out.remove_header('Authorization')
  return out
OP=urllib.request.build_opener(DropAuthRedirect())
T=json.load(OP.open('https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/node:pull',timeout=20))['token']
BASE='https://registry-1.docker.io/v2/library/node/'
ACCEPT='application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json'
def fetch(path,limit,digest):
 req=urllib.request.Request(BASE+path,headers={'Authorization':'Bearer '+T,'Accept':ACCEPT})
 with OP.open(req,timeout=120) as r:b=r.read(limit+1)
 if len(b)>limit or hashlib.sha256(b).hexdigest()!=digest.removeprefix('sha256:'):raise RuntimeError('hash or size bound '+path)
 return b
def norm(p):
 if p.startswith('/'):p=p[1:]
 p=posixpath.normpath(p)
 if p in ('','.','..') or p.startswith('../') or p.startswith('/') or '\x00'in p:raise ValueError('invalid image path')
 return p
def wanted(p,t):
 return (p in ('usr/local/bin/node','usr/local/LICENSE','usr/share/zoneinfo/Etc/UTC','var/lib/dpkg/status')
    or p.startswith('var/lib/dpkg/info/') and p.endswith('.list')
    or (p.startswith('usr/lib/'+t+'/') or p.startswith('lib/'+t+'/') or p.startswith('lib64/')) and bool(re.search(r'\.so(?:\.|$)',p))
    or p.startswith('usr/share/doc/') and p.endswith('/copyright')
    or p.startswith('usr/share/common-licenses/'))
def discover(arch,digest,triplet,machine):
 path=ROOT/'analysis'/arch
 path.mkdir(parents=True,exist_ok=False)
 fixture=ROOT/'base-fixtures'/arch
 fixture.mkdir(parents=True,exist_ok=False)
 raw=fetch('manifests/'+digest,2**20,digest); manifest=json.loads(raw)
 (path/'platform-manifest.json').write_bytes(raw)
 cfg=manifest['config']; cb=fetch('blobs/'+cfg['digest'],cfg['size'],cfg['digest']);config=json.loads(cb)
 assert config['architecture']==arch and config['os']=='linux' and 'NODE_VERSION=24.24.0'in config['config']['Env']
 (path/'image-config.json').write_bytes(cb)
 members={}; contents={}
 for layer in manifest['layers']:
  b=fetch('blobs/'+layer['digest'],layer['size'],layer['digest']);assert len(b)==layer['size']
  with tarfile.open(fileobj=io.BytesIO(b),mode='r:*')as tf:
   for m in tf:
    p=m.name.removeprefix('./').lstrip('/')
    if not p or p=='.':continue
    p=norm(p);parent,_,name=p.rpartition('/')
    if name=='.wh..wh..opq':
     keys=[k for k in members if k.startswith(parent+'/')]; 
     for k in keys:members.pop(k,None);contents.pop(k,None)
     continue
    if name.startswith('.wh.'):
     target=posixpath.join(parent,name[4:])
     keys=[k for k in members if k==target or k.startswith(target+'/')]
     for k in keys:members.pop(k,None);contents.pop(k,None)
     continue
    kind='file' if m.isfile() else 'symlink' if m.issym() else 'hardlink' if m.islnk() else 'dir' if m.isdir() else 'other'
    members[p]={'kind':kind,'link':m.linkname,'layer':layer['digest'],'size':m.size}
    contents.pop(p,None)
    if kind=='file' and wanted(p,triplet):
     if m.size>160*1024*1024:raise RuntimeError('selected member exceeds bound '+p)
     contents[p]=tf.extractfile(m).read()
  print(arch,'verified layer',layer['digest'],layer['size'],flush=True)
 def resolve(p):
  p=norm(p); visited=set()
  for _ in range(40):
   if p in visited:raise RuntimeError('symlink loop '+p)
   visited.add(p);parts=p.split('/');changed=False
   for i in range(1,len(parts)+1):
    a='/'.join(parts[:i]);m=members.get(a)
    if m and m['kind']in('symlink','hardlink'):
     target=m['link']
     if m['kind']=='symlink' and not target.startswith('/'):target=posixpath.join(posixpath.dirname(a),target)
     p=norm(posixpath.join(target,'/'.join(parts[i:])))
     changed=True;break
   if not changed:
    if p in members and members[p]['kind']=='file'and p in contents:return p
    return None
  raise RuntimeError('resolution depth')
 def sha(p):return hashlib.sha256(contents[p]).hexdigest()
 owned={}
 # Match final immutable Debian binary package ownership lists to resolved files.
 for name,b in contents.items():
  if not name.startswith('var/lib/dpkg/info/') or not name.endswith('.list'):continue
  pkg=pathlib.PurePosixPath(name).name.removesuffix('.list').split(':')[0]
  if pkg not in PKGS:continue
  for f in b.decode('utf-8',errors='strict').splitlines():
   if f in ('','/','/.','.'):continue
   if not wanted(norm(f),triplet):continue
   resolved=resolve(f)
   if resolved:owned.setdefault(resolved,set()).add(pkg)
 status=contents['var/lib/dpkg/status'].decode();installed={}
 for stanza in status.strip().split('\n\n'):
  fields=dict(l.split(': ',1)for l in stanza.splitlines()if ': 'in l and not l.startswith(' '))
  if fields.get('Status')=='install ok installed': installed[fields['Package']]=fields['Version']
 assert installed=={n:r['version']for n,r in PKGS.items()},'installed package mismatch'
 only=path/'elf';only.mkdir()
 elf_cache={}
 def readelf(source):
  if source in elf_cache:return elf_cache[source]
  b=contents[source];assert b[:4]==b'\x7fELF'
  p=only/sha(source)
  if not p.exists():p.write_bytes(b)
  report=subprocess.run(['readelf','--wide','-h','-l','-d',str(p)],capture_output=True,text=True,check=True).stdout
  found=re.search(r'^\s*Machine:\s*(.+)$',report,re.M);assert found and found[1].strip()==machine,(source,found[1]if found else None)
  needed=re.findall(r'\(NEEDED\).*?\[([^\]]+)\]',report)
  interpreter=re.search(r'\[Requesting program interpreter:\s*([^\]]+)\]',report)
  runpath=re.findall(r'\((?:RPATH|RUNPATH)\).*?\[([^\]]+)\]',report)
  assert not runpath,(source,'unexpected RPATH/RUNPATH',runpath)
  assert all(re.fullmatch(r'[A-Za-z0-9_.+-]+',n)for n in needed)
  v={'machine':machine,'needed':needed,'interpreter':interpreter[1]if interpreter else None,'runpath':runpath}
  elf_cache[source]=v;return v
 def owner(source):
  got=owned.get(source,set())
  if len(got)!=1:raise RuntimeError('uncertain package owner '+source+' '+str(got))
  return PKGS[next(iter(got))]
 rows={}
 def add(source,dest,kind,pkg=None):
  assert source and source in contents
  dest='/'+norm(dest)
  if dest in rows:
   assert rows[dest]['sha256']==sha(source);return
  rows[dest]={'source':'/'+source,'destination':dest,'sha256':sha(source),'bytes':len(contents[source]),'kind':kind,'mode':'0555'if kind=='elf'else'0444','package':pkg}
  if kind=='elf':rows[dest]['elf']=readelf(source)
 node=resolve('/usr/local/bin/node'); assert node
 add(node,'/usr/local/bin/node','elf',{'name':'node','version':'24.24.0','sourcePackage':'node','sourceVersion':'24.24.0'})
 interp=readelf(node)['interpreter'];assert interp
 loader=resolve(interp);assert loader
 add(loader,interp,'elf',owner(loader))
 q=deque([node,loader])
 nss=resolve('/lib/'+triplet+'/libnss_files.so.2');assert nss
 add(nss,'/lib/'+triplet+'/libnss_files.so.2','elf',owner(nss));q.append(nss)
 traversed=set()
 while q:
  source=q.popleft()
  if source in traversed:continue
  traversed.add(source)
  for n in readelf(source)['needed']:
   candidates={v for p in ['/lib/'+triplet+'/'+n,'/usr/lib/'+triplet+'/'+n,'/lib64/'+n,'/lib/'+n,'/usr/lib/'+n] if (v:=resolve(p))}
   if len(candidates)!=1:raise RuntimeError('unresolved/ambiguous DT_NEEDED '+n+' '+str(candidates))
   resolved=next(iter(candidates))
   add(resolved,'/lib/'+triplet+'/'+n,'elf',owner(resolved));q.append(resolved)
 tz=resolve('/usr/share/zoneinfo/Etc/UTC');assert tz
 add(tz,'/usr/share/zoneinfo/Etc/UTC','data',owner(tz))
 # Only notices for selected binary packages, plus common license texts used by Debian notices.
 needed_pkgs={r['package']['binary']for r in rows.values()if r['package'] and 'binary'in r['package']}
 source_notice_hash=hashlib.sha256(evidence('runtime/node-LICENSE.txt')).hexdigest()
 lik=resolve('/usr/local/LICENSE');assert lik and sha(lik)==source_notice_hash
 add(lik,'/usr/share/doc/node/LICENSE','notice',{'name':'node','version':'24.24.0'})
 for p in sorted(needed_pkgs):
  evidence,=[r for r in NOTICE_ROWS if r['arch']==arch and r['package']==p]
  loc=resolve('/usr/share/doc/'+p+'/copyright');assert loc==evidence['actual_notice_path'] and sha(loc)==evidence['sha256']
  add(loc,'/usr/share/doc/'+p+'/copyright','notice',PKGS[p])
 for p,m in sorted(members.items()):
  if p.startswith('usr/share/common-licenses/') and '/' not in p.split('usr/share/common-licenses/',1)[1]:
   got=resolve(p)
   if got:add(got,'/'+p,'notice',{'name':'Debian-common-licenses','sourcePackage':'base-files','sourceVersion':PKGS['base-files']['sourceVersion']})
 for r in rows.values():
  src=norm(r['source']);target=fixture/src
  target.parent.mkdir(parents=True,exist_ok=True)
  if target.exists():assert hashlib.sha256(target.read_bytes()).hexdigest()==r['sha256']
  else:target.write_bytes(contents[src])
  assert len(contents[src])==r['bytes']
  if r['kind']=='elf':target.chmod(0o555)
  else:target.chmod(0o444)
 result={'architecture':arch,'triplet':triplet,'platformManifest':digest,'baseConfigDigest':cfg['digest'],'nodeInterpreter':interp,'baseLayerDiffIDs':config['rootfs']['diff_ids'],'runtimeFiles':sorted(rows.values(),key=lambda r:r['destination']),'selectedDebianPackages':[PKGS[k]for k in sorted(needed_pkgs)],'elfClosureNodes':len(traversed),'coveredByExistingDebianSourceBundle':True}
 print(arch,'ELF closure',[(r['destination'],r['elf']['needed'],r['package'])for r in result['runtimeFiles']if r['kind']=='elf'],flush=True)
 print(arch,'selected Debian packages',result['selectedDebianPackages'],flush=True)
 return result
raw=fetch('manifests/'+INDEX,2**20,INDEX);idx=json.loads(raw)
for arch,(digest,*_)in TARGETS.items():
 selected=[x for x in idx['manifests']if x['platform'].get('os')=='linux'and x['platform'].get('architecture')==arch]
 assert len(selected)==1 and selected[0]['digest']==digest
res={arch:discover(arch,*r)for arch,r in TARGETS.items()}
(ROOT/'scratch-runtime-manifest.json').write_text(json.dumps({'format':1,'officialBaseIndex':INDEX,'sourceBundle':'https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-0.1.0-debian-node-source-and-notices.zip','sourceBundleSHA256':'5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9','keelPortableSHA256':'33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78','platforms':res},indent=2)+'\n')
print('STATIC ELF AND SOURCE PROVENANCE VERIFIED for both arches',flush=True)
