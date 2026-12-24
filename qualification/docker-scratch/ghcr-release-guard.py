# Exact one-time GHCR release gate. No personal tokens or credentials in source.
import base64,hashlib,json,os,re,sys,urllib.parse,urllib.request,urllib.error
REG='https://ghcr.io'
REPO='uniqueopensource/keel'
ACCEPT=', '.join(['application/vnd.oci.image.index.v1+json','application/vnd.docker.distribution.manifest.list.v2+json','application/vnd.oci.image.manifest.v1+json','application/vnd.docker.distribution.manifest.v2+json'])
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
opener=urllib.request.build_opener(NoRedirect())
def req(url, headers=None, maxsize=1024*1024):
    assert urllib.parse.urlsplit(url).hostname in ('ghcr.io','api.github.com')
    with opener.open(urllib.request.Request(url,headers=headers or {}),timeout=25) as r:
        b=r.read(maxsize+1)
        assert len(b)<=maxsize, 'excess response'
        return b,r.headers
def token():
    basic=base64.b64encode((os.environ['GITHUB_ACTOR']+':'+os.environ['GHCR_JOB_TOKEN']).encode()).decode()
    query=urllib.parse.urlencode({'service':'ghcr.io','scope':'repository:'+REPO+':pull,push'})
    b,_=req(REG+'/token?'+query,{'Authorization':'Basic '+basic})
    t=json.loads(b)['token']
    assert isinstance(t,str) and len(t)>10
    return t
def manifest(ref, absent=False):
    assert re.fullmatch(r'0\.1\.0(?:-linux-(?:amd64|arm64))?|sha256:[a-f0-9]{64}',ref)
    t=token()
    try:
        b,h=req(REG+'/v2/'+REPO+'/manifests/'+ref,{'Authorization':'Bearer '+t,'Accept':ACCEPT})
    except urllib.error.HTTPError as e:
        if absent and e.code==404:
            data=json.loads(e.read(65536))
            codes={x.get('code') for x in data.get('errors',[])}
            assert codes and codes <= {'NAME_UNKNOWN','MANIFEST_UNKNOWN'}, 'uncertain absence'
            print('confirmed absent: '+ref)
            return None
        raise
    assert not absent,'ref already exists; no overwrite: '+ref
    d='sha256:'+hashlib.sha256(b).hexdigest()
    assert h.get('Docker-Content-Digest')==d and (not ref.startswith('sha256:') or ref==d)
    return d,json.loads(b)
def release():
    b,_=req('https://api.github.com/repos/uniqueopensource/Keel/releases/tags/v0.1.0',{'Accept':'application/vnd.github+json','User-Agent':'Keel-release-verification'})
    j=json.loads(b);assert j['tag_name']=='v0.1.0' and not j['draft']
    for name,size,digest in [('Keel-0.1.0-debian-node-source-and-notices.zip',321196422,'5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9'),('Keel-portable-0.1.0.tar.gz',57552,'33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78')]:
        a=[a for a in j['assets'] if a['name']==name]
        assert len(a)==1 and a[0]['size']==size and a[0]['digest']=='sha256:'+digest and a[0]['state']=='uploaded'
        assert a[0]['browser_download_url']=='https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/'+name
    print('Verified public exact source/portable release assets')
def main():
    action,*args=sys.argv[1:]
    if action=='source':release()
    elif action=='absent':
        for a in args:manifest(a,True)
    elif action=='single':
        ref,config,expected_digest=args; d,m=manifest(ref)
        assert d==expected_digest and m['schemaVersion']==2 and m['config']['digest']==config and len(m['layers'])==2
        e,exact=manifest(d);assert e==d and exact==m
        print('verified exact published config and manifest: '+d)
    elif action=='index':
        ref,amd,arm=args; d,m=manifest(ref)
        assert m['schemaVersion']==2 and len(m['manifests'])==2
        actual={(x['platform']['os'],x['platform']['architecture']):x['digest'] for x in m['manifests']}
        assert actual=={('linux','amd64'):amd,('linux','arm64'):arm}
        e,exact=manifest(d);assert e==d and exact==m
        print('verified exact final multi-platform index: '+d)
    else:raise SystemExit('unsupported operation')
if __name__=='__main__':main()
