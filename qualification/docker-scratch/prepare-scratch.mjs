/* Keel candidate image staging, not general-purpose copy tooling.
 * Only reviewed immutable manifest files may be copied into a fresh root.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const getHash = b => crypto.createHash('sha256').update(b).digest('hex');
const EXPECTED_INDEX = 'sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202';
const EXPECTED_SOURCE = '5b363929015b361feb1d92882a041cd0a303d8e7ffc49db0de0db7a9f90a74a9';
const EXPECTED_PORTABLE = '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78';
const expectedPlatforms = {
 amd64: {machine:'Advanced Micro Devices X86-64',triplet:'x86_64-linux-gnu',nodeArch:'x64',digest:'sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0'},
 arm64: {machine:'AArch64',triplet:'aarch64-linux-gnu',nodeArch:'arm64',digest:'sha256:d7c0d0e26a08caae4633b9be54935402065f0fa12746fbeabc4ce59a2e19c365'}
};
const [arch,baseArg,outArg,manifestArg,mode] = process.argv.slice(2);
const testMode=mode==='fixture-test';
const fail = m => {throw new Error(m)};
if(!expectedPlatforms[arch] || !baseArg || !outArg || !manifestArg || (mode && !testMode) || process.argv.length!==(testMode?7:6))fail('exact staging arguments required');
const base = fs.realpathSync(baseArg);
const out = path.resolve(outArg);
if(!testMode && (base!=='/' || out!=='/scratch-root' || process.getuid?.()!==0 || process.arch!==expectedPlatforms[arch].nodeArch || process.version!=='v24.24.0'))fail('native root builder context required');
if(testMode && (base==='/' || base===out || out.startsWith(base+'/') || base.startsWith(out+'/')))fail('isolated non-overlapping fixture root required');
if(!path.isAbsolute(out) || fs.existsSync(out))fail('output must be a fresh absolute directory');
const all=JSON.parse(fs.readFileSync(manifestArg,'utf8'));
const p=all.platforms?.[arch];
if(all.format!==1 || all.officialBaseIndex!==EXPECTED_INDEX || all.sourceBundleSHA256!==EXPECTED_SOURCE || all.keelPortableSHA256!==EXPECTED_PORTABLE || p?.platformManifest!==expectedPlatforms[arch].digest || p.triplet!==expectedPlatforms[arch].triplet || p.architecture!==arch || !p.coveredByExistingDebianSourceBundle || !Array.isArray(p.runtimeFiles))fail('pinned manifest mismatch');
const inside = (root,rel) => {const x=path.join(root,rel);if(!x.startsWith(root==='/'?'/':root+'/'))fail('path escape');return x};
const strip = v => {if(typeof v!=='string'||!v.startsWith('/')||path.posix.normalize(v)!==v||v.includes('\\')||v.includes('\0')||v==='/'||v.includes('/../'))fail('noncanonical source/destination');return v.slice(1)};
const has = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const sourceAllowed = r => r.source==='/usr/local/bin/node' || r.source==='/usr/local/LICENSE' || r.source==='/usr/share/zoneinfo/Etc/UTC' || (r.source.startsWith('/usr/lib/'+p.triplet+'/') && /\.so(?:\.|$)/.test(r.source)) || (r.source.startsWith('/lib/'+p.triplet+'/') && /\.so(?:\.|$)/.test(r.source)) || r.source.startsWith('/usr/share/doc/')&&r.source.endsWith('/copyright') || r.source.startsWith('/usr/share/common-licenses/');
const destinationAllowed = r => r.destination==='/usr/local/bin/node' || r.destination===p.nodeInterpreter || (r.destination.startsWith('/lib/'+p.triplet+'/')&&/\.so(?:\.|$)/.test(r.destination)) || r.destination==='/usr/share/zoneinfo/Etc/UTC' || r.destination==='/usr/share/doc/node/LICENSE' || (r.destination.startsWith('/usr/share/doc/')&&r.destination.endsWith('/copyright')) || r.destination.startsWith('/usr/share/common-licenses/');
const seen=new Set();
const verified=[];
for(const row of p.runtimeFiles){
 strip(row.source);strip(row.destination);
 if(!sourceAllowed(row)||!destinationAllowed(row)||seen.has(row.destination)||!['elf','data','notice'].includes(row.kind)||!['0555','0444'].includes(row.mode)||!Number.isSafeInteger(row.bytes)||row.bytes<=0||row.bytes>200*1024*1024||!/^[a-f0-9]{64}$/.test(row.sha256))fail('unapproved allowlist row');
 if(row.kind==='elf'&&(row.elf?.machine!==expectedPlatforms[arch].machine||row.mode!=='0555'||row.elf.runpath?.length))fail('ELF provenance mismatch');
 if(row.kind!=='elf'&&row.mode!=='0444')fail('data permission mismatch');
 const src=inside(base,strip(row.source));
 if(fs.realpathSync(src)!==src)fail('source differs from exact resolved canonical path: '+row.source);
 const fd=fs.openSync(src,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 let b;try{const st=fs.fstatSync(fd);if(!st.isFile()||st.size!==row.bytes)fail('invalid source file size or type');b=fs.readFileSync(fd)}finally{fs.closeSync(fd)}
 if(getHash(b)!==row.sha256)fail('source SHA-256 mismatch: '+row.source);
 if(row.kind==='elf'&&b.subarray(0,4).toString('hex')!=='7f454c46')fail('ELF header mismatch');
 verified.push({row,b});seen.add(row.destination);
}
for(const required of ['/usr/local/bin/node',p.nodeInterpreter,'/usr/share/doc/node/LICENSE','/usr/share/zoneinfo/Etc/UTC'])if(!seen.has(required))fail('mandatory runtime file absent');
for(const r of p.runtimeFiles.filter(x=>x.kind==='elf'))for(const n of r.elf.needed??[])if(!seen.has('/lib/'+p.triplet+'/'+n))fail('recorded ELF closure incomplete: '+n);
fs.mkdirSync(out,{mode:0o755});
function write(dest,b,mode=0o444){const f=inside(out,strip(dest));fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o755});fs.writeFileSync(f,b,{mode,flag:'wx'});fs.chmodSync(f,mode);return f}
for(const {row,b} of verified){
 const f=write(row.destination,b,parseInt(row.mode,8));
 if(getHash(fs.readFileSync(f))!==row.sha256)fail('destination checksum mismatch');
}
for(const [s,m]of [['/workspace',0o755],['/home/keel',0o755],['/tmp',0o1777],['/opt/keel',0o755]]){
 const f=inside(out,strip(s));fs.mkdirSync(f,{recursive:true,mode:m});fs.chmodSync(f,m);
 if(!testMode&&['/workspace','/home/keel'].includes(s))fs.chownSync(f,1000,1000);
}
write('/etc/passwd','root:x:0:0:root:/root:/sbin/nologin\nkeel:x:1000:1000:Keel:/home/keel:/sbin/nologin\n');
write('/etc/group','root:x:0:\nkeel:x:1000:\n');
write('/etc/nsswitch.conf','passwd: files\ngroup: files\nshadow: files\nhosts: files\n');
const manifestText=JSON.stringify({format:1,baseIndex:all.officialBaseIndex,sourceBundle:all.sourceBundle,sourceBundleSHA256:all.sourceBundleSHA256,keelPortableSHA256:all.keelPortableSHA256,platform:p},null,2)+'\n';
write('/usr/share/doc/keel/RUNTIME-PROVENANCE.json',manifestText);
const lines=p.selectedDebianPackages.map(x=>x.binary+' '+x.version+' -> '+x.sourcePackage+' '+x.sourceVersion);
write('/usr/share/doc/keel/THIRD-PARTY-SOURCES.txt',
 'Keel 0.1.0 scratch image candidate; no complete image compliance attestation.\n'+
 'Pinned official Node source: https://nodejs.org/dist/v24.24.0/node-v24.24.0.tar.xz\n'+
 'Corresponding Debian and Node source archives and license notices: '+all.sourceBundle+'\n'+
 'SHA-256: '+all.sourceBundleSHA256+'\n'+
 'Keel source: https://github.com/uniqueopensource/Keel/tree/v0.1.0\n'+
 'Keel license: Apache-2.0; Node and Debian packages retain their individual terms.\n'+
 'Node license: /usr/share/doc/node/LICENSE. Debian copyright and common license texts are included.\n'+
 'This final runtime copies no Yarn, npm, Corepack, shell, or package manager.\n\nSelected Debian binary and source package versions:\n'+lines.join('\n')+'\n');
console.log(JSON.stringify({architecture:arch,runtimeFiles:verified.length,bytes:verified.reduce((a,v)=>a+v.b.length,0),selectedDebianPackages:p.selectedDebianPackages.length,fixtureOnly:testMode}));
