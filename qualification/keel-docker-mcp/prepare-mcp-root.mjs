/* Fixed build preparation for the exact verified Keel MCP package and published narrowed runtime.
 * Does not accept arbitrary source paths, destination paths, names or shell commands. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const args=process.argv.slice(2), [arch,base,pkg,out,mode]=args;
const fixture=mode==='fixture-test';
function requireCheck(ok,message) {if(!ok) throw Error(message);}
const architectures={amd64:'x64',arm64:'arm64'};
requireCheck(Object.hasOwn(architectures,arch)&&args.length===(fixture?5:4),'bad args');
if(!fixture)requireCheck(base==='/verified-base'&&pkg==='/build/pkg'&&out==='/scratch-root'&&process.getuid()===0&&process.arch===architectures[arch]&&process.version==='v24.24.0','native controlled staging context required');
requireCheck([base,pkg,out].every(p=>path.isAbsolute(p)&&p!=='/'&&path.normalize(p)===p),'invalid root');
requireCheck([base,pkg,out].every((p,i,a)=>a.every((q,j)=>i===j||p!==q&&!p.startsWith(q+'/')&&!q.startsWith(p+'/'))),'overlapping roots');
requireCheck(!fs.existsSync(out)&&fs.realpathSync(base)===base&&fs.realpathSync(pkg)===pkg,'invalid build roots');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const manifestFile=new URL('./scratch-runtime-manifest.json',import.meta.url);
const manifestBytes=fs.readFileSync(manifestFile);
requireCheck(hash(manifestBytes)==='ef5a9735c352b46425a7cb727ebe7608fcfb419da3248d0bff6e9d3272ef111d','runtime manifest digest mismatch');
const manifest=JSON.parse(manifestBytes), platform=manifest.platforms[arch];
requireCheck(platform.coveredByExistingDebianSourceBundle&&platform.runtimeFiles.length===33,'runtime coverage mismatch');
const files=new Map();
function add(localRoot,source,destination,digest,size,mode){
 requireCheck(!files.has(destination)&&source.startsWith('/')&&destination.startsWith('/')&&path.posix.normalize(source)===source&&path.posix.normalize(destination)===destination,'path or duplicate');
 requireCheck(['0444','0555'].includes(mode),'unexpected permissions');
 const file=path.join(localRoot,source);
 requireCheck(fs.realpathSync(file)===file&&fs.lstatSync(file).isFile(),'invalid source file type/path');
 const opened=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 let bytes;try{requireCheck(fs.fstatSync(opened).size===size,'wrong source length');bytes=fs.readFileSync(opened);}finally{fs.closeSync(opened);}
 requireCheck(hash(bytes)===digest,'wrong source checksum: '+destination);
 files.set(destination,{bytes,mode:parseInt(mode,8)});
}
for(const row of platform.runtimeFiles) add(base,row.destination,row.destination,row.sha256,row.bytes,row.mode);
const expected=JSON.parse(fs.readFileSync(new URL('./package-files.json',import.meta.url),'utf8'));
const allowed=['LICENSE','README.md','package.json','bin/mcp.mjs','bin/safeio.mjs','bin/yaml.mjs'];
requireCheck(JSON.stringify(Object.keys(expected).sort())===JSON.stringify([...allowed].sort()),'package inventory mismatch');
function enumerate(dir,rel=''){
 const a=[];for(const x of fs.readdirSync(dir,{withFileTypes:true})){
  const entry=rel+x.name,p=path.join(dir,x.name);
  if(x.isDirectory())a.push(...enumerate(p,entry+'/'));
  else {requireCheck(x.isFile(),'nonordinary package file');a.push(entry);}
 }
 return a;
}
requireCheck(JSON.stringify(enumerate(pkg).sort())===JSON.stringify([...allowed].sort()),'unexpected package entries');
for(const name of allowed){const e=expected[name];add(pkg,'/'+name,'/opt/keel-mcp/'+name,e.sha256,e.size,'0444');}
const staticText={
 '/etc/passwd':'root:x:0:0:root:/root:/sbin/nologin\nkeel:x:1000:1000:Keel:/home/keel:/sbin/nologin\n',
 '/etc/group':'root:x:0:\nkeel:x:1000:\n',
 '/etc/nsswitch.conf':'passwd: files\ngroup: files\nshadow: files\nhosts: files\n',
 '/usr/share/doc/keel-mcp/THIRD-PARTY-SOURCES.txt':
  'Keel MCP 0.1.0; exact first-party package SHA256 e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875.\n'+
  'Binary runtime sourced only from the verified Keel 0.1.0 scratch image index sha256:720f6e54518117b83e1713427423b60c74af69578df9e18c95b69bf8b0ab8eb3.\n'+
  'Node and Debian source archives/notices: '+manifest.sourceBundle+'\nSHA256: '+manifest.sourceBundleSHA256+'\n'+
  'Official Node v24.24.0 source: https://nodejs.org/dist/v24.24.0/node-v24.24.0.tar.xz\n'+
  'MCP first-party code Apache-2.0; corresponding package license /opt/keel-mcp/LICENSE. Individual Node and Debian licenses retained in /usr/share/doc and /usr/share/common-licenses.\n'+
  'No CLI, package manager, shell, npm, Yarn, Corepack or inherited full runtime layers in final image.\n'+
  'Selected Debian binary/source versions:\n'+platform.selectedDebianPackages.map(x=>x.binary+' '+x.version+' -> '+x.sourcePackage+' '+x.sourceVersion).join('\n')+'\n'
};
for(const [name,content] of Object.entries(staticText))files.set(name,{bytes:Buffer.from(content),mode:0o444});
const outputManifest={format:1,architecture:arch,runtimeIndex:'sha256:720f6e54518117b83e1713427423b60c74af69578df9e18c95b69bf8b0ab8eb3',packageSHA256:'e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875',files:[...files].map(([name,{bytes,mode}])=>({name,sha256:hash(bytes),size:bytes.length,mode:mode.toString(8)}))};
files.set('/usr/share/doc/keel-mcp/RUNTIME-PROVENANCE.json',{bytes:Buffer.from(JSON.stringify(outputManifest,null,2)+'\n'),mode:0o444});
fs.mkdirSync(out,{mode:0o755});
for(const [name,{bytes,mode}] of files){const p=path.join(out,name);fs.mkdirSync(path.dirname(p),{recursive:true,mode:0o755});fs.writeFileSync(p,bytes,{flag:'wx',mode});fs.chmodSync(p,mode);}
for(const [name,mode]of [['/workspace',0o755],['/home/keel',0o755],['/tmp',0o1777]]){
 const p=path.join(out,name);fs.mkdirSync(p,{recursive:true,mode});fs.chmodSync(p,mode);
 if(!fixture&&name!=='/tmp')fs.chownSync(p,1000,1000);
}
console.log(JSON.stringify({architecture:arch,stagedFiles:files.size,packageFiles:allowed.length,fixtureOnly:fixture}));
