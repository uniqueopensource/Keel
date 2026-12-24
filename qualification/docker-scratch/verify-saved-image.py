"""Verify exact scratch-image saved config/content against the reviewed allowlist."""
import hashlib,io,json,pathlib,re,sys,tarfile,gzip
manifest_path,portable_path,image_path,arch,expected_image_id=sys.argv[1:]
mf=json.loads(pathlib.Path(manifest_path).read_text());p=mf['platforms'][arch]
assert hashlib.sha256(pathlib.Path(portable_path).read_bytes()).hexdigest()==mf['keelPortableSHA256']
expected={}
for row in p['runtimeFiles']:
 expected[row['destination'].lstrip('/')]={'sha256':row['sha256'],'size':row['bytes'],'writeAllowed':False,'mode':int(row['mode'],8)}
def add(name,b,mode=0o444):
 expected[name]={'sha256':hashlib.sha256(b).hexdigest(),'size':len(b),'writeAllowed':False,'mode':mode}
add('etc/passwd',b'root:x:0:0:root:/root:/sbin/nologin\nkeel:x:1000:1000:Keel:/home/keel:/sbin/nologin\n')
add('etc/group',b'root:x:0:\nkeel:x:1000:\n')
add('etc/nsswitch.conf',b'passwd: files\ngroup: files\nshadow: files\nhosts: files\n')
prov={'format':1,'baseIndex':mf['officialBaseIndex'],'sourceBundle':mf['sourceBundle'],'sourceBundleSHA256':mf['sourceBundleSHA256'],'keelPortableSHA256':mf['keelPortableSHA256'],'platform':p}
add('usr/share/doc/keel/RUNTIME-PROVENANCE.json',(json.dumps(prov,indent=2,ensure_ascii=False)+'\n').encode())
lines='\n'.join(f"{x['binary']} {x['version']} -> {x['sourcePackage']} {x['sourceVersion']}"for x in p['selectedDebianPackages'])
notice=('Keel 0.1.0 scratch image candidate; no complete image compliance attestation.\n'
 'Pinned official Node source: https://nodejs.org/dist/v24.24.0/node-v24.24.0.tar.xz\n'
 'Corresponding Debian and Node source archives and license notices: '+mf['sourceBundle']+'\n'
 'SHA-256: '+mf['sourceBundleSHA256']+'\n'
 'Keel source: https://github.com/uniqueopensource/Keel/tree/v0.1.0\n'
 'Keel license: Apache-2.0; Node and Debian packages retain their individual terms.\n'
 'Node license: /usr/share/doc/node/LICENSE. Debian copyright and common license texts are included.\n'
 'This final runtime copies no Yarn, npm, Corepack, shell, or package manager.\n\nSelected Debian binary and source package versions:\n'+lines+'\n')
add('usr/share/doc/keel/THIRD-PARTY-SOURCES.txt',notice.encode())
with tarfile.open(portable_path,'r:gz')as tf:
 rows=tf.getmembers();assert len(rows)==35
 for m in rows:
  parts=pathlib.PurePosixPath(m.name).parts
  assert m.isfile()and parts[0]=='Keel'and '..'not in parts and not m.name.startswith('/')
  add('opt/keel/'+'/'.join(parts[1:]),tf.extractfile(m).read(),m.mode&0o555)
extra_dirs={'workspace','home/keel','tmp','opt/keel'}
allowed_dirs=set()
for n in set(expected)|extra_dirs:
 parts=n.split('/')
 for i in range(1,len(parts)+(n in extra_dirs)):allowed_dirs.add('/'.join(parts[:i]))
with tarfile.open(image_path,'r:*')as outer:
 def read(name,limit):
  m=outer.getmember(name);assert m.isfile()and m.size<=limit
  return outer.extractfile(m).read()
 saved=json.loads(read('manifest.json',1024*1024));assert len(saved)==1
 row=saved[0];cfgraw=read(row['Config'],1024*1024);assert 'sha256:'+hashlib.sha256(cfgraw).hexdigest()==expected_image_id
 cfg=json.loads(cfgraw);c=cfg['config'];rootfs=cfg['rootfs']['diff_ids']
 assert cfg['architecture']==arch and cfg['os']=='linux'
 assert c['User']=='1000:1000'and c['Entrypoint']==['/usr/local/bin/node','/opt/keel/bin/keel.mjs']and c['Cmd']==['--help']and c['WorkingDir']=='/workspace'
 assert not c.get('ExposedPorts')and not c.get('Volumes')
 assert set(c.get('Env',[]))=={'PATH=/usr/local/bin','HOME=/home/keel','LANG=C','TZ=Etc/UTC'}
 print(json.dumps({'candidate_layer_count':len(rootfs),'saved_layer_count':len(row['Layers']),'platform':arch}),flush=True)
 assert len(rootfs) in (1,2) and len(row['Layers'])==len(rootfs) and len(set(rootfs))==len(rootfs) and len(set(row['Layers']))==len(rootfs)
 assert all(re.fullmatch(r'sha256:[0-9a-f]{64}',d) for d in rootfs) and not set(rootfs)&set(p['baseLayerDiffIDs']),'inherited/invalid base layer'
 seen_files=set();seen_dirs=set();layer_evidence=[]
 for i,path in enumerate(row['Layers']):
  raw=read(path,256*1024*1024)
  raw_sha=hashlib.sha256(raw).hexdigest()
  if path.startswith('blobs/sha256/'):
   assert path=='blobs/sha256/'+raw_sha,'saved blob raw digest mismatch'
  if raw[:2]==b'\x1f\x8b':
   h=hashlib.sha256();total=0
   with gzip.GzipFile(fileobj=io.BytesIO(raw))as gf:
    for chunk in iter(lambda:gf.read(1024*1024),b''):
     total+=len(chunk);assert total<=256*1024*1024;h.update(chunk)
   actual_diff='sha256:'+h.hexdigest()
  else:actual_diff='sha256:'+raw_sha
  assert actual_diff==rootfs[i],'saved image filesystem layer diffID mismatch'
  print(json.dumps({'layer_index':i,'diffID':actual_diff,'rawSHA256':raw_sha,'rawBytes':len(raw)}),flush=True)
  entries=set()
  with tarfile.open(fileobj=io.BytesIO(raw),mode='r:*')as lt:
   for m in lt:
    n=m.name.removeprefix('./').rstrip('/')
    assert not n.startswith('/') and '..' not in pathlib.PurePosixPath(n).parts and '.wh.' not in n,n
    assert n not in entries,n;entries.add(n)
    assert not any('xattr' in k.lower() or 'acl' in k.lower() for k in m.pax_headers),n
    if n in ('','.'):
     assert i==0 and m.isdir() and m.uid==m.gid==0 and m.mode&0o7777==0o755,n
     continue
    if i==1:
     # The only permitted second-layer effect is re-stating the existing workspace
     # directory with identical expected metadata. No files/deletions are permitted.
     assert n=='workspace' and m.isdir() and n in seen_dirs and m.uid==m.gid==1000 and m.mode&0o7777==0o755,n
     continue
    if m.isdir():
     assert n in allowed_dirs and n not in seen_dirs,n;seen_dirs.add(n)
     if n in ('workspace','home/keel'):assert m.uid==1000 and m.gid==1000 and m.mode&0o7777==0o755
     elif n=='tmp':assert m.uid==0 and m.gid==0 and m.mode&0o7777==0o1777
     else:assert m.uid==0 and m.gid==0 and not m.mode&0o7022
     if n.startswith('opt/keel'):assert not m.mode&0o222
    elif m.isfile():
     assert n in expected and n not in seen_files,n
     want=expected[n];assert m.uid==0 and m.gid==0 and m.mode&0o7777==want['mode'],n
     assert m.size==want['size']and hashlib.file_digest(lt.extractfile(m),'sha256').hexdigest()==want['sha256'],n
     seen_files.add(n)
    else:raise SystemExit('Unexpected link/device/etc: '+n)
  layer_evidence.append({'diffID':actual_diff,'rawSHA256':raw_sha,'rawBytes':len(raw),'entryCount':len(entries),'workspaceOnly':i==1})
 assert seen_files==set(expected),sorted(set(expected)-seen_files)
 assert extra_dirs<=seen_dirs,sorted(extra_dirs-seen_dirs)
 print(json.dumps({'scratch_layers':layer_evidence,'files':len(seen_files),'directories':len(seen_dirs),'platform':arch,'id':expected_image_id,'inherited_base_layers':0,'forbidden_runtime_files':0}))
