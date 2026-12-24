// Keel portable reference bundle builder. Builds only this checkout's own files.
// Node 24's built-in TypeScript stripper is a local compiler; no dependencies are fetched.
import { lstat, readFile, readdir, open } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const LIMIT=2*1024*1024;
const EPOCH=0;
async function regular(path){
  const st=await lstat(path);
  if(!st.isFile()||st.isSymbolicLink()||st.size>LIMIT)throw new Error('Bundle input must be a bounded regular file');
  return readFile(path);
}
async function dir(path){
  const st=await lstat(path);
  if(!st.isDirectory()||st.isSymbolicLink())throw new Error('Bundle source must be an ordinary directory');
  return readdir(path,{withFileTypes:true});
}
function emitted(source){
  const js=stripTypeScriptTypes(source,{mode:'strip'});
  // Our runtime modules have simple, single-line static imports and literal
  // dynamic imports. Rewrite only those module specifiers, not user text.
  const rewritten=js
    .replace(/^(\s*(?:import|export)\s+[^\r\n]*?\bfrom\s*['"])\.\/([a-z][a-z0-9-]*)\.ts(['"])/gm,'$1./$2.mjs$3')
    .replace(/^(\s*import\s*['"])\.\/([a-z][a-z0-9-]*)\.ts(['"])/gm,'$1./$2.mjs$3')
    .replace(/(\bimport\s*\(\s*['"])\.\/([a-z][a-z0-9-]*)\.ts(['"]\s*\))/g,'$1./$2.mjs$3');
  if(/\b(?:from\s*['"]|import\s*['"]|import\s*\(\s*['"])\.\/[^'"\n]+\.ts['"]/.test(rewritten))throw new Error('Unsupported TypeScript module specifier; review build logic');
  return Buffer.from(rewritten,'utf8');
}
function oct(n,size){
  const s=n.toString(8); if(s.length>=size)throw new Error('Tar numeric field overflow');
  return s.padStart(size-1,'0')+'\0';
}
function field(buf,off,size,value){
  const b=Buffer.from(value,'utf8');if(b.length>size)throw new Error('Tar field overflow');
  b.copy(buf,off);
}
function header(name,b,mode){
  if(!/^Keel\/[a-zA-Z0-9_./-]+$/.test(name)||name.split('/').includes('..')||Buffer.byteLength(name)>99)throw new Error('Invalid portable path');
  const h=Buffer.alloc(512);
  field(h,0,100,name);field(h,100,8,oct(mode,8));field(h,108,8,oct(0,8));field(h,116,8,oct(0,8));
  field(h,124,12,oct(b.length,12));field(h,136,12,oct(EPOCH,12));h.fill(32,148,156);
  field(h,156,1,'0');field(h,257,6,'ustar\0');field(h,263,2,'00');
  const sum=h.reduce((n,v)=>n+v,0);field(h,148,8,sum.toString(8).padStart(6,'0')+'\0 ');
  return h;
}
function tar(entries){
  const chunks=[];
  for(const e of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
    chunks.push(header(e.name,e.bytes,e.mode),e.bytes);
    const pad=(512-e.bytes.length%512)%512;if(pad)chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024));return Buffer.concat(chunks);
}
const WRAPPER=`#!/usr/bin/env node
import { main } from '../src/cli.mjs';
process.exitCode = await main(process.argv.slice(2));
`;
const INSTRUCTIONS=`# Keel portable CLI

This is a local, compiled JavaScript reference archive. No registry is involved.
The archive has no dependencies to install and no new version assigned.

Extract into an empty directory. With Node installed, from the extracted Keel directory:

    node bin/keel.mjs --help
    node bin/keel.mjs --root /path/to/your/project init
    node bin/keel.mjs --root /path/to/your/project verify

On POSIX systems, the shebang entry is bin/keel.mjs (executable mode in tar).
On Windows, invoke node with the same relative script path.

The build emits plain ESM intended for Node 20+; this is a compatibility
candidate, not verified platform support. See docs/PACKAGING.md for
the actual qualification. No automatic commands, deploys or package installs
are invoked by the CLI. Keep this archive outside the repository being inspected.
`;
export async function buildPortableArchive(output){
  if(typeof output!=='string'||!output.endsWith('.tar.gz'))throw new Error('Specify an explicit .tar.gz output file');
  const entries=[];
  const add=(name,bytes,mode=0o644)=>entries.push({name:'Keel/'+name,bytes:Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes),mode});
  const src=join(ROOT,'src');
  for(const e of await dir(src)){
    if(!/^[a-z][a-z0-9-]*\.ts$/.test(e.name)||!e.isFile()||e.isSymbolicLink())throw new Error('Unexpected source entry; inspect before packaging');
    add('src/'+e.name.replace(/\.ts$/,'.mjs'),emitted((await regular(join(src,e.name))).toString('utf8')));
  }
  if(!entries.some(e=>e.name==='Keel/src/cli.mjs'))throw new Error('Missing CLI source');
  // Explicit inputs; no source repository metadata, credentials or arbitrary content.
  await dir(join(ROOT,'templates'));await dir(join(ROOT,'docs'));
  add('templates/catalog.json',await regular(join(ROOT,'templates','catalog.json')));
  add('LICENSE',await regular(join(ROOT,'LICENSE')));
  add('README.md',INSTRUCTIONS);
  add('docs/PACKAGING.md',await regular(join(ROOT,'docs','PACKAGING.md')));
  add('docs/SECURITY.md',await regular(join(ROOT,'docs','SECURITY.md')));
  add('docs/FORMAT.md',await regular(join(ROOT,'docs','FORMAT.md')));
  for(const e of await dir(join(ROOT,'schemas'))){
    if(!/^(?:index|[a-z][a-z0-9-]*\.schema)\.json$/.test(e.name)||!e.isFile()||e.isSymbolicLink())throw new Error('Unexpected schema entry');
    add('schemas/'+e.name,await regular(join(ROOT,'schemas',e.name)));
  }
  add('bin/keel.mjs',WRAPPER,0o755);
  const bytes=gzipSync(tar(entries),{level:9,mtime:EPOCH});
  const target=resolve(output);const f=await open(target,'wx',0o600);
  try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
  return {path:target,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),entries:entries.length};
}
if(import.meta.main){
  try {
    const args=process.argv.slice(2);
    if(args.length!==2||args[0]!=='--output')throw new Error('Usage: node packaging/build.mjs --output /path/Keel-portable.tar.gz');
    console.log(JSON.stringify(await buildPortableArchive(args[1]),null,2));
  } catch(e){console.error('Keel packaging:',e instanceof Error?e.message:'Build failed');process.exitCode=1;}
}
