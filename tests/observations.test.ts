import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp, mkdir, writeFile, readFile, realpath, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {coreCommand} from '../src/core.ts';
import {readData,writeData} from '../src/safeio.ts';
const root=()=>mkdtemp(join(tmpdir(),'keel-local-observations-'));
async function run(r:string,...args:string[]){return await coreCommand(r,args) as any;}

test('observes explicit local imports and only environment names, omits strings, comments, sensitive paths and URLs',async()=>{
 const r=await root();await mkdir(join(r,'src'));await mkdir(join(r,'src','lib'));
 await writeFile(join(r,'src','main.ts'),`import { helper } from './lib/helper';\nimport './missing';\nimport remote from 'https://example.invalid/data';\nconst x = process.env.PORT;\nconst y = process.env['DB_HOST'];\nconst label = "process.env.SYNTHETIC_FAKE";\n// process.env.SYNTHETIC_COMMENT\n/*\nimport './lib/ignored';\n*/\nconst z = process.env['AKIAABCDEFGHIJKLMNOP'];\nconst password = 'SYNTHETIC_VALUE_DO_NOT_COPY';\n`);
 await writeFile(join(r,'src','lib','helper.ts'),'export const helper = 1;');await writeFile(join(r,'src','lib','ignored.ts'),'export const ignored = 2;');
 await writeFile(join(r,'src','secret.ts'),'const x = process.env.SYNTHETIC_SECRET_FILE;');await writeFile(join(r,'.env'),'SYNTHETIC_ENVFILE_VALUE=fixture');
 await writeFile(join(r,'package.json'),JSON.stringify({dependencies:{react:'^1.2.3',private:'https://example.invalid/SYNTHETIC_REDACTED'}}));
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any, spec=await readData(r,'.keel/run.yaml') as any;
 assert.deepEqual(arch.relationships,[{from:'src/main.ts',to:'src/lib/helper.ts',kind:'local-import',generated:true}]);
 assert.deepEqual(spec.env_observations.map((x:any)=>x.name),['DB_HOST','PORT']);assert.equal(spec.environment.unknown,true);assert.deepEqual(spec.environment.required,[]);
 assert.deepEqual(arch.dependencies.find((d:any)=>d.name==='react').constraint,'^1.2.3');assert.equal(arch.dependencies.find((d:any)=>d.name==='private').constraint,undefined);
 assert.equal((await run(r,'graph')).edges.length,1);assert.equal((await run(r,'query','environment variable names')).answer.length,2);assert.equal((await run(r,'context')).observed_environment_references.length,2);
 const contents=await readFile(join(r,'.keel','architecture.yaml'),'utf8')+await readFile(join(r,'.keel','run.yaml'),'utf8');
 assert.doesNotMatch(contents,/SYNTHETIC_VALUE|SYNTHETIC_ENVFILE|SYNTHETIC_FAKE|SYNTHETIC_COMMENT|SYNTHETIC_SECRET_FILE|SYNTHETIC_REDACTED|AKIAABCDEFGHIJKLMNOP|example.invalid/);
 assert.equal((await run(r,'verify')).ok,true);
});

test('resolves explicit JavaScript extensions to unique TypeScript sources',async()=>{
 const r=await root();
 await writeFile(join(r,'main.ts'),`import './plain.js';\nimport './view.js';\nimport './module.mjs';\nimport './common.cjs';\nimport './prefer.js';\nimport './ambiguous.js';\nimport './missing.js';\nimport './wrong.mjs';\n`);
 for(const name of ['plain.ts','view.tsx','module.mts','common.cts','prefer.js','prefer.ts','ambiguous.ts','ambiguous.tsx','wrong.ts']){
  await writeFile(join(r,name),'export const value = 1;');
 }
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any;
 assert.deepEqual(arch.relationships.map((e:any)=>[e.from,e.to]),[
  ['main.ts','common.cts'],['main.ts','module.mts'],['main.ts','plain.ts'],['main.ts','prefer.js'],['main.ts','view.tsx']
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

async function project(files:Record<string,string>){
 const r=await root();
 for(const [path,text] of Object.entries(files)){await mkdir(join(r,path,'..'),{recursive:true});await writeFile(join(r,path),text);}
 await run(r,'init');const graph=await run(r,'graph');
 return {r,edges:graph.edges.map((e:any)=>e.from+' > '+e.to)};
}
const source='export const one = 1;';

test('resolves dotted names, route folders and directory-only JS and TS imports without guessing',async()=>{
 const {r,edges}=await project({
  'main.ts':[
   "import './users.service';","import './(group)/[id]/page';","import './ambiguous.service';",
   "import './mixed.name';","import './plain';","import './missing.js';","import '../outside';",
  ].join('\n'),
  'users.service.ts':source,'(group)/[id]/page.tsx':source,'plain.ts':source,
  'ambiguous.service.ts':source,'ambiguous.service.js':source,'mixed.name.ts':source,'mixed.name/index.ts':source,
  'missing.js.ts':source,'outside.ts':source,
  'nested/main.ts':"export * from '..';\nimport './folder/';",
  'nested/child.js':"const local = require('.');",
  'nested/other.ts':"import './';",
  'index.ts':source,'nested.ts':source,'nested/index.ts':source,'nested/folder.ts':source,'nested/folder/index.ts':source,
 });
 assert.deepEqual(edges,[
  'main.ts > (group)/[id]/page.tsx','main.ts > plain.ts','main.ts > users.service.ts',
  'nested/child.js > nested/index.ts','nested/main.ts > index.ts','nested/main.ts > nested/folder/index.ts',
  'nested/other.ts > nested/index.ts',
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

test('an extensionless index shadows a literal file import but not a directory import',async()=>{
 const {r,edges}=await project({
  'main.cjs':"require('./folder/.');",
  'literal.cjs':"require('./folder/index');",
  'folder/index':'','folder/index.js':'module.exports = 1;',
 });
 const dir=await realpath(r);
 const resolve=createRequire(join(dir,'main.cjs')).resolve;
 assert.equal(resolve('./folder/.'),join(dir,'folder','index.js'));
 assert.equal(resolve('./folder/index'),join(dir,'folder','index'));
 assert.deepEqual(edges,['main.cjs > folder/index.js']);
});

test('an exact non-module file stops dotted import resolution, including alias fallbacks',async()=>{
 const {edges}=await project({
  'tsconfig.json':'{"compilerOptions":{"paths":{"@/*":["src/*","fallback/*"]}}}',
  'main.cjs':"require('./settings.json');\nrequire('./generated.json');",
  'settings.json':'{}','settings.json.js':source,'generated.json.ts':source,
  'main.ts':"import '@/style.css';\nimport '@/generated.css';\nimport './custom.mjsx';",
  'src/style.css':'','src/style.css.ts':source,'fallback/style.css.ts':source,
  'src/generated.css.ts':source,'custom.mjsx':source,'custom.mjsx.ts':source,
 });
 assert.deepEqual(edges,['main.cjs > generated.json.ts','main.ts > custom.mjsx','main.ts > src/generated.css.ts']);
});

test('resolves the path aliases of the nearest tsconfig.json as TypeScript does',async()=>{
 const {r,edges}=await project({
  'tsconfig.json':`{
   // "paths": {"@/*": ["./wrong/*"]},
   "compilerOptions": { /* aliases */
    "paths": {
     "@/*": ["./src/*", "./generated/*",],
     "@/deep/*": ["./deep/*"],
     "~config": ["./config.ts"],
     "#*.view": ["./src/*"],
    },
   },
  }`,
  'src/main.tsx':["import { Button } from '@/components/Button';","import '@/made';","import '@/deep/one';","import '~config';","import '@/twin';","import '#card.view';","export * from '@/lib';","const old = require('@/old');","import react from 'react';","import '@/missing';","import './local';"].join('\n'),
  'src/components/Button.tsx':source,'src/lib/index.ts':source,'src/old.js':source,'src/card.ts':source,'src/local.ts':source,'src/deep/one.ts':source,
  'deep/one.ts':source,'generated/made.ts':source,'generated/old.js':source,'src/twin.ts':source,'src/twin.js':source,'generated/twin.ts':source,'wrong/made.ts':source,'config.ts':source,'react.ts':source,
  'packages/a/tsconfig.json':'{"extends":["some-package/tsconfig","../../base"],"compilerOptions":{"paths":{"@/*":["./*"]}}}',
  'packages/a/src/main.ts':"import '@/src/part';\nimport '@/made';\nimport 'shared/tool';\nimport 'fs';",
  'packages/a/src/part.ts':source,
  'base.json':'{"compilerOptions":{"baseUrl":"packages"}}',
  'packages/src/part.ts':source,'packages/shared/tool.ts':source,'packages/fs.ts':source,
  'packages/b/tsconfig.json':'{"extends":"../../base.json"}',
  'packages/b/main.ts':"import 'shared/tool';\nimport '@/made';",
 });
 assert.deepEqual(edges,[
  'packages/a/src/main.ts > packages/shared/tool.ts','packages/a/src/main.ts > packages/src/part.ts',
  'packages/b/main.ts > packages/shared/tool.ts',
  'src/main.tsx > config.ts','src/main.tsx > deep/one.ts','src/main.tsx > generated/made.ts','src/main.tsx > src/card.ts',
  'src/main.tsx > src/components/Button.tsx','src/main.tsx > src/lib/index.ts','src/main.tsx > src/local.ts','src/main.tsx > src/old.js',
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

test('explicit emitted-JavaScript aliases stop on an ambiguous TypeScript source',async()=>{
 const {r,edges}=await project({
  'tsconfig.json':'{"compilerOptions":{"paths":{"@/*":["./src/*","./generated/*"]}}}',
  'main.ts':"import '@/twin.js';\nimport '@/unique.js';\nimport '@/fallback.js';\n",
  'src/twin.ts':source,'src/twin.tsx':source,'generated/twin.js':source,
  'src/unique.ts':source,'generated/unique.js':source,'generated/fallback.ts':source,
 });
 assert.deepEqual(edges,['main.ts > generated/fallback.ts','main.ts > src/unique.ts']);
 assert.equal((await run(r,'verify')).ok,true);
});

test('unsupported tsconfig.json settings and targets outside the project give no relationship and no error',async()=>{
 const main="import '@/part';\nimport './near';";
 const configs=[
  '','{','[]','null','"text"','{"compilerOptions":null}','{"compilerOptions":{"paths":[]}}','{"compilerOptions":{"paths":{"@/*":"./*"}}}',
  '{"compilerOptions":{"paths":{"@/*":[null,7,{},"./*"]}}}','{"compilerOptions":{"paths":{"@/*/*":["./*"]}}}','{"compilerOptions":{"paths":{"@/*":["./*/*"]}}}',
  '{"compilerOptions":{"paths":{"@/*":["../../*","/*","https://example.invalid/*"]}}}','{"compilerOptions":{"paths":{"@/*":["${configDir}/src/*","./*"]}}}','{"compilerOptions":{"baseUrl":"/","paths":{"@/*":["c0/*"]}}}',
  '{"compilerOptions":{"baseUrl":"../..","paths":{"@/*":["c0/*"]}}}','{"compilerOptions":{"baseUrl":7,"paths":{"@/*":["./*"]}}}',
  '{"extends":"./tsconfig.json"}','{"extends":"../../outside.json"}','{"extends":"some-package"}','{"extends":7}','{"compilerOptions":{"paths":{"@/*":["./*"]}}}'+' '.repeat(140*1024),
 ];
 const files:Record<string,string>={'tsconfig.json':'{"compilerOptions":{"paths":{"@/*":["./c0/*"]}}}'};
 configs.forEach((config,i)=>Object.assign(files,{[`c${i}/tsconfig.json`]:config,[`c${i}/main.ts`]:main,[`c${i}/near.ts`]:source,[`c${i}/part.ts`]:source}));
 const {r,edges}=await project(files);
 assert.deepEqual(edges,configs.map((_,i)=>`c${i}/main.ts > c${i}/near.ts`).sort());
 const result=await run(r,'verify');assert.equal(result.ok,true);assert.deepEqual(result.issues,[]);
});

test('Python and Go simple local imports and literal environment names; no default values',async()=>{
 const r=await root();await mkdir(join(r,'local'));await mkdir(join(r,'goutil'));
 await writeFile(join(r,'main.py'),`from local.util import function\nimport os\nport=os.getenv('PORT', 'SYNTHETIC_DEFAULT')\nother=os.environ['HOME']\n# os.getenv('SYNTHETIC_COMMENT')\ntext='''\nos.getenv('SYNTHETIC_STRING')\n'''\n`);
 await writeFile(join(r,'local','util.py'),'def function(): pass\n');
 await writeFile(join(r,'main.go'),'package main\nimport (\n "os"\n "example.invalid/project/goutil"\n)\nfunc main(){_ = os.Getenv("GO_ENV")}\n');await writeFile(join(r,'goutil','util.go'),'package goutil\n');
 await writeFile(join(r,'go.mod'),'module example.invalid/project\nrequire example.invalid/dependency v1.2.3\n');
 await writeFile(join(r,'requirements.txt'),'sample-package==1.2.3\n# ignored\nprivate @ https://example.invalid/SYNTHETIC_URL\n-r SYNTHETIC_INCLUDE\n');
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any,spec=await readData(r,'.keel/run.yaml') as any;
 assert.deepEqual(arch.relationships.map((x:any)=>[x.from,x.to]),[['main.go','goutil/util.go'],['main.py','local/util.py']]);
 assert.deepEqual(spec.env_observations.map((x:any)=>x.name),['GO_ENV','HOME','PORT']);
 assert.ok(arch.dependencies.some((d:any)=>d.name==='sample-package'&&d.constraint==='==1.2.3'));assert.ok(arch.dependencies.some((d:any)=>d.ecosystem==='go'&&d.constraint==='v1.2.3'));
 assert.doesNotMatch(JSON.stringify(arch)+JSON.stringify(spec),/SYNTHETIC/);
});

test('environment names read through a direct import and through import.meta.env',async()=>{
 const r=await root();
 await writeFile(join(r,'app.py'),`from os import getenv\nport=getenv('PORT')\nhost=getenv("HOST", "SYNTHETIC_DEFAULT")\nunknown=getenv(name)\n`);
 await writeFile(join(r,'other.py'),`from local.util import function\nunrelated=getenv('NOT_AN_ENV_READ')\n`);
 await writeFile(join(r,'vite.ts'),`const api=import.meta.env.VITE_API_URL;\nconst mode=import.meta.env['VITE_MODE'];\nconst plain=process.env.PLAIN;\nconst other=import.meta.env.OTHER_NAME;`);
 await writeFile(join(r,'config.ts'),'const value = "import.meta.env.SYNTHETIC_IN_A_STRING";');
 await run(r,'init');const spec=await readData(r,'.keel/run.yaml') as any;
 assert.deepEqual(
  spec.env_observations.map((x:any)=>[x.name,x.path]).sort(),
  [['HOST','app.py'],['OTHER_NAME','vite.ts'],['PLAIN','vite.ts'],['PORT','app.py'],['VITE_API_URL','vite.ts'],['VITE_MODE','vite.ts']],
 );
 // a bare getenv() without "from os import getenv" is not a read, and only names are kept
 assert.ok(!spec.env_observations.some((x:any)=>x.name==='NOT_AN_ENV_READ'||x.name==='name'));
 assert.doesNotMatch(JSON.stringify(spec),/SYNTHETIC/);
});

test('Go package imports link to each direct non-test source in path order',async()=>{
 const r=await root();
 await writeFile(join(r,'go.mod'),'module example.invalid/project\n');
 await writeFile(join(r,'main.go'),[
  'package main','import (',
  ' util "example.invalid/project/lib"',
  ' _ "example.invalid/project/testonly"',
  ' _ "example.invalid/other/external"',
  ')','func main() { util.Run() }',
 ].join('\n'));
 await mkdir(join(r,'lib','nested'),{recursive:true});
 await mkdir(join(r,'testonly'));
 await mkdir(join(r,'external'));
 await writeFile(join(r,'lib','run.go'),'package lib\nfunc Run() { help() }\n');
 await writeFile(join(r,'lib','helper.go'),'package lib\nfunc help() {}\n');
 await writeFile(join(r,'lib','run_test.go'),'package lib\n');
 await writeFile(join(r,'lib','nested','nested.go'),'package nested\n');
 await writeFile(join(r,'testonly','only_test.go'),'package testonly\n');
 await writeFile(join(r,'external','other.go'),'package external\n');
 await run(r,'init');
 const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((edge:any)=>[edge.from,edge.to]),[
  ['main.go','lib/helper.go'],['main.go','lib/run.go'],
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

test('source-reference or exact supported dependency constraint drift is detected, update retains authored environment requirements',async()=>{
 const r=await root();await writeFile(join(r,'index.ts'),`import './one';\nconst x=process.env.FIRST;\n`);await writeFile(join(r,'one.ts'),'export const x=1;');await writeFile(join(r,'two.ts'),'export const x=2;');
 await writeFile(join(r,'package.json'),JSON.stringify({dependencies:{react:'1.2.3'}}));await run(r,'init');
 const manual=await readData(r,'.keel/run.yaml') as any;manual.environment.required=['HUMAN_REVIEWED'];await writeData(r,'.keel/run.yaml',manual,{overwrite:true});
 await writeFile(join(r,'index.ts'),`import './two';\nconst x=process.env.SECOND;\n`);const diff=await run(r,'diff');assert.equal(diff.relationships_changed,true);assert.equal(diff.environment_changed,true);assert.equal((await run(r,'verify')).ok,false);
 assert.equal((await run(r,'update')).ok,true);assert.equal((await run(r,'verify')).ok,true);assert.deepEqual((await readData(r,'.keel/run.yaml') as any).environment.required,['HUMAN_REVIEWED']);
 await writeFile(join(r,'package.json'),JSON.stringify({dependencies:{react:'1.2.4'}}));assert.equal((await run(r,'verify')).ok,false);assert.equal((await run(r,'update')).ok,true);assert.equal((await run(r,'verify')).ok,true);
});

test('ambiguous modules, unsupported syntax, oversized or outside/symlinked source are never guessed',async(t)=>{
 const r=await root(),outside=await root();await writeFile(join(r,'index.ts'),`import './same';\nimport './foreign';\nimport '../unsupported';\n`);
 await writeFile(join(r,'same.ts'),'export const x=1;');await writeFile(join(r,'same.js'),'export const x=1;');await writeFile(join(outside,'foreign.ts'),'const x = process.env.SYNTHETIC_FOREIGN;');
 try{await symlink(join(outside,'foreign.ts'),join(r,'foreign.ts'));}catch(e){if((e as NodeJS.ErrnoException).code==='EPERM'){t.skip('Host does not allow symlink creation; qualification incomplete');return;}throw e;}
 await writeFile(join(r,'unsupported.js'),'const x = `process.env.SYNTHETIC_TEMPLATE;');await writeFile(join(r,'large.py'),'#'.repeat(140*1024)+'\nimport os\nos.getenv("SYNTHETIC_LARGE")');
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any,spec=await readData(r,'.keel/run.yaml') as any;
 assert.deepEqual(arch.relationships,[]); assert.deepEqual(spec.env_observations,[]);assert.ok(arch.source_coverage.skipped>=2);assert.equal(arch.source_coverage.unknown,true);
 assert.doesNotMatch(JSON.stringify(arch)+JSON.stringify(spec),/SYNTHETIC/);
});

test('reads JavaScript with divisions, regular expressions, templates and JSX, and skips a file it cannot read to the end',async()=>{
 const r=await root();
 const files:Record<string,string[]>={
  'divide.js':["#!/usr/bin/env node","import './a';","let i = 8; const half = i++ / 2, rest = (i + 1) / half / files[0];","if (half) /'[/']`/.test(half);","const env = process.env.AFTER_REGEX;"],
  'template.ts':["import './b';","const text = `","import './hidden';","process.env.SYNTHETIC_TEMPLATE ${process.env.IN_TEMPLATE + `}${{ a: 1 }.a / 2}`}","`;","const less = i < 2, list = <string[]>[];","export * from './c';"],
  'view.tsx':["import './d';","const pick = <T,>(x: T) => x;","export const View = () => <a href=\"https://example.invalid/'\" title={`${process.env.IN_JSX}`}>","  Don't import './hidden'; {list.map((x) => <b key={x}>{x} `</b>)}<br/>","</a>;","const env = process.env.AFTER_JSX;"],
  'broken.js':["import './hidden';","const text = `never closed ${process.env.SYNTHETIC_BROKEN}"],
 };
 for(const [name,lines] of Object.entries(files))await writeFile(join(r,name),lines.join('\n'));
 for(const name of ['a','b','c','d','hidden'])await writeFile(join(r,name+'.ts'),'export const one=1;');
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any,spec=await readData(r,'.keel/run.yaml') as any;
 assert.deepEqual(arch.relationships.map((e:any)=>[e.from,e.to]),[['divide.js','a.ts'],['template.ts','b.ts'],['template.ts','c.ts'],['view.tsx','d.ts']]);
 assert.deepEqual(spec.env_observations.map((e:any)=>e.name).sort(),['AFTER_JSX','AFTER_REGEX','IN_JSX','IN_TEMPLATE']);
 assert.equal(arch.source_coverage.inspected,8);assert.equal(arch.source_coverage.skipped,1);
});

test('route files with brackets or a dollar are recorded with their imports, and a name it cannot record is counted as skipped',async()=>{
 const r=await root();
 await writeFile(join(r,'package.json'),JSON.stringify({dependencies:{next:'15.0.0'}}));
 for(const [path,text] of [
  ['app/users/[id]/page.tsx',`import { load } from './load';\nexport default function Page(){ return load(); }\n`],
  ['app/users/[id]/load.ts',`export const load = () => 1;\n`],
  ['app/[...all]/route.ts',`export const GET = () => new Response(null);\n`],
  ['app/routes/$slug.tsx',`export default function Slug(){ return null; }\n`],
  ['app/percent%name.ts',`export const dropped = 1;\n`],
 ]){await mkdir(join(r,path,'..'),{recursive:true});await writeFile(join(r,path),text);}
 await run(r,'init');const arch=await readData(r,'.keel/architecture.yaml') as any;
 assert.deepEqual(arch.modules.map((m:any)=>m.path),['app/[...all]/route.ts','app/routes/$slug.tsx','app/users/[id]/load.ts','app/users/[id]/page.tsx']);
 assert.deepEqual(arch.relationships,[{from:'app/users/[id]/page.tsx',to:'app/users/[id]/load.ts',kind:'local-import',generated:true}]);
 assert.equal(arch.source_coverage.inspected,4);
 assert.equal(arch.source_coverage.skipped,1);
 assert.equal((await run(r,'verify')).ok,true);
});

test('legacy manifests lint and update in place with new optional fields',async()=>{
 const r=await root();await writeFile(join(r,'main.py'),'pass\n');await run(r,'init');const a=await readData(r,'.keel/architecture.yaml') as any,rr=await readData(r,'.keel/run.yaml') as any;
 for(const k of ['relationships','source_coverage']){delete a[k];delete a.generation.snapshot[k];}delete rr.env_observations;delete rr.generation.snapshot.env_observations;
 await writeData(r,'.keel/architecture.yaml',a,{overwrite:true});await writeData(r,'.keel/run.yaml',rr,{overwrite:true});
 assert.equal((await run(r,'lint')).ok,true);assert.equal((await run(r,'verify')).ok,false);assert.equal((await run(r,'update')).ok,true);assert.equal((await run(r,'verify')).ok,true);
});

test('malformed or out-of-inventory relationship and environment evidence fail lint or verify',async()=>{
 const r=await root();await writeFile(join(r,'main.ts'),'const x=process.env.PORT;\n');await run(r,'init');
 const a=await readData(r,'.keel/architecture.yaml') as any;a.relationships=[{from:'main.ts',to:'../outside.ts',kind:'local-import',generated:true}];await writeData(r,'.keel/architecture.yaml',a,{overwrite:true});assert.equal((await run(r,'lint')).ok,false);
 a.relationships=[];await writeData(r,'.keel/architecture.yaml',a,{overwrite:true});const rr=await readData(r,'.keel/run.yaml') as any;rr.env_observations=[{name:'PORT',path:'not-a-module.ts',generated:true}];await writeData(r,'.keel/run.yaml',rr,{overwrite:true});assert.equal((await run(r,'verify')).ok,false);
});

test('observes bounded multiline JavaScript and TypeScript import and export declarations',async()=>{
 const r=await root();
 await writeFile(join(r,'main.ts'),[
  "import {", " helper,", "} from './helper';",
  "import type {", " RecordType,", "}", "from", " './types';",
  "import defaultValue,", " { named as alias }", " from './both';",
  "export {", " thing as publicThing,", "} from './reexport';",
  "export type {", " OtherType,", "} from './exported';",
  "export *", " as namespace", " from './namespace';",
  "import", " './side';",
  "import './control';",
  "import type from './default-type';",
  "export { thing as \"public-name\" } from './string-name';",
 ].join('\n'));
 await writeFile(join(r,'script.js'),"import {\r\n helper,\r\n} from './shared.js';\r\n");
 for(const name of ['helper','types','both','reexport','exported','namespace','side','control','default-type','string-name'])await writeFile(join(r,name+'.ts'),'export const one=1;');
 await writeFile(join(r,'shared.js'),'export const one=1;');
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>[e.from,e.to]),[
  ['main.ts','both.ts'],['main.ts','control.ts'],['main.ts','default-type.ts'],['main.ts','exported.ts'],['main.ts','helper.ts'],
  ['main.ts','namespace.ts'],['main.ts','reexport.ts'],['main.ts','side.ts'],['main.ts','string-name.ts'],['main.ts','types.ts'],
  ['script.js','shared.js'],
 ]);
});


test('observes literal local CommonJS require calls without following dynamic or member calls',async()=>{
 const r=await root();
 await writeFile(join(r,'main.cjs'),[
  'const first = require("./first");',
  "const second = require('../'+name);",
  "const third = require(name);",
  "const concat = require('./concat' + suffix);",
  "const template = require(`./template`);",
  "const member = obj.require('./member');",
  "const optional = obj?.require('./optional');",
  "const multilineMember = obj.", " require('./member-multiline');",
  "const other = require.resolve('./resolve');",
  "const computed = obj['require']('./computed');",
  "const constructed = new require('./constructed');",
  "const extra = require('./extra', options);",
  "const text = \"require('./string')\";",
  "// require('./comment');",
  "/* require('./comment'); */",
  "const regex = /require\\('\\.\\/regex'\\)/;",
  "const nested = wrap(require('./nested.cjs'));",
  "const multiline = require /* comment */ (", " './multiline',", ");",
  "module.exports = {...require('./spread')};",
  "require('./first');",
  "require('external');",
  "require('./missing');",
  "require('./ambiguous');",
  "require('./secret');",
  "require(" + "\n".repeat(61) + " './too-far');",
 ].join('\n'));
 await writeFile(join(r,'mixed.js'),"import './esm.js';\nconst cjs = require('./first');\nexport * from './reexport.js';\n");
 for(const name of ['first','nested','multiline','spread','concat','template','member','optional','member-multiline','resolve','computed','constructed','extra','string','comment','regex','ambiguous','secret','external','too-far'])await writeFile(join(r,name+'.cjs'),'module.exports = 1;');
 for(const name of ['esm','reexport','ambiguous'])await writeFile(join(r,name+'.js'),'export const one=1;');
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>[e.from,e.to]),[
  ['main.cjs','first.cjs'],['main.cjs','multiline.cjs'],['main.cjs','nested.cjs'],['main.cjs','spread.cjs'],
  ['mixed.js','esm.js'],['mixed.js','first.cjs'],['mixed.js','reexport.js'],
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

test('multiline observation does not cross unrelated statements or the token bound',async()=>{
 const r=await root();
 const names=Array.from({length:31},(_,i)=>'name'+i).join(',\n');
 await writeFile(join(r,'main.ts'),[
  "export const local = 1", "const from = './unrelated';",
  "export { local }", "const marker = from", " './unrelated';",
  "import", "('./dynamic');", "import", ".meta;",
  "import {", names, "} from './oversized';",
  "import {", " helper, // an inline comment", "} from './control';",
 ].join('\n'));
 for(const name of ['unrelated','dynamic','oversized','control'])await writeFile(join(r,name+'.ts'),'export const one=1;');
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>e.to),['control.ts']);
});

test('Python from imports keep the parent and link only matching submodules',async()=>{
 const r=await root();await mkdir(join(r,'src','pkg','sub'),{recursive:true});
 for(const file of ['__init__','a','b','alias','api','sub/__init__','sub/item','sub/local','sub/renamed'])
  await writeFile(join(r,'src','pkg',file+'.py'),'pass\n');
 await writeFile(join(r,'missing.py'),'pass\n');
 await writeFile(join(r,'main.py'),[
  'from pkg import a, b as alias, missing, sub',
  'from pkg.api import symbol',
 ].join('\n'));
 await writeFile(join(r,'src','pkg','sub','main.py'),[
  'from . import local as renamed, main',
  'from .. import a, missing',
  'from ..sub import (item,)',
 ].join('\n'));
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>[e.from,e.to]),[
  ['main.py','src/pkg/__init__.py'],['main.py','src/pkg/a.py'],
  ['main.py','src/pkg/api.py'],['main.py','src/pkg/b.py'],['main.py','src/pkg/sub/__init__.py'],
  ['src/pkg/sub/main.py','src/pkg/a.py'],['src/pkg/sub/main.py','src/pkg/sub/__init__.py'],
  ['src/pkg/sub/main.py','src/pkg/sub/item.py'],['src/pkg/sub/main.py','src/pkg/sub/local.py'],
 ]);
 assert.equal((await run(r,'verify')).ok,true);
});

test('Python from imports respect the token bound and skip ambiguous and incomplete names',async()=>{
 const r=await root();await mkdir(join(r,'pkg','both'),{recursive:true});
 for(const file of ['both','both/__init__','mod12','mod13','mod14','other','unfinished'])
  await writeFile(join(r,'pkg',file+'.py'),'pass\n');
 await writeFile(join(r,'main.py'),[
  'from pkg import '+Array.from({length:20},(_,i)=>'mod'+i).join(', '),
  'from pkg import both; from pkg import other',
  'from pkg import unfinished as',
  'from pkg import *',
 ].join('\n'));
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>e.to),['pkg/mod12.py']);
});

test('observes every bounded Python import-list module and skips alias names',async()=>{
 const r=await root();await mkdir(join(r,'pkg'));
 await writeFile(join(r,'main.py'),[
  'import os, pkg.b as alias, third',
  'import first as renamed, pkg.second, first',
  'from pkg.b import member, unrelated',
  "text = 'import hidden, alias'",
  '# import hidden, unrelated',
 ].join('\n'));
 for(const name of ['first','third','alias','renamed','member','unrelated','hidden'])await writeFile(join(r,name+'.py'),'pass\n');
 for(const name of ['b','second'])await writeFile(join(r,'pkg',name+'.py'),'pass\n');
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>[e.from,e.to]),[
  ['main.py','first.py'],['main.py','pkg/b.py'],['main.py','pkg/second.py'],['main.py','third.py'],
 ]);
});

test('keeps Python import-list lookahead bounded and does not inspect later statements',async()=>{
 const r=await root();
 const names=Array.from({length:20},(_,i)=>'mod'+i);
 await writeFile(join(r,'main.py'),[
  'import '+names.join(', '),
  'import control; import unrelated',
 ].join('\n'));
 for(const name of ['mod13','mod14','mod15','control','unrelated'])await writeFile(join(r,name+'.py'),'pass\n');
 await run(r,'init');const graph=await run(r,'graph');
 assert.deepEqual(graph.edges.map((e:any)=>e.to),['control.py','mod13.py']);
});

test('Go dependency inventory labels explicit indirect requirements without changing other records',async()=>{
 const r=await root();
 const mod='module example.invalid/project\nrequire example.invalid/single v1.2.3 // indirect\nrequire (\n example.invalid/direct v1.0.0\n example.invalid/grouped v2.0.0 // indirect; SYNTHETIC_COMMENT\n example.invalid/near v1.0.0 // indirectly used\n example.invalid/note v1.0.0 // not indirect\n)\n';
 await writeFile(join(r,'go.mod'),mod);
 await writeFile(join(r,'package.json'),JSON.stringify({dependencies:{react:'1.2.3'}}));
 assert.equal((await run(r,'init')).ok,true);
 const a=await readData(r,'.keel/architecture.yaml') as any;
 const dep=(name:string)=>a.dependencies.find((d:any)=>d.name===name);
 for(const name of ['single','grouped'])assert.equal(dep('example.invalid/'+name).indirect,true);
 for(const name of ['direct','near','note'])assert.equal('indirect' in dep('example.invalid/'+name),false);
 assert.deepEqual(dep('react'),{name:'react',ecosystem:'npm',constraint:'1.2.3',generated:true});
 assert.deepEqual(a.generation.snapshot.dependencies,a.dependencies);
 assert.doesNotMatch(JSON.stringify(a),/SYNTHETIC_COMMENT/);
 assert.equal((await run(r,'verify')).ok,true);
 await writeFile(join(r,'go.mod'),mod.replace('v1.2.3 // indirect','v1.2.3'));
 assert.equal((await run(r,'verify')).ok,false);
 assert.equal((await run(r,'update')).ok,true);
 assert.equal((await run(r,'verify')).ok,true);
 const updated=await readData(r,'.keel/architecture.yaml') as any;
 assert.equal('indirect' in updated.dependencies.find((d:any)=>d.name==='example.invalid/single'),false);
 updated.dependencies[0].indirect='yes';
 await writeData(r,'.keel/architecture.yaml',updated,{overwrite:true});
 assert.equal((await run(r,'lint')).ok,false);
 delete updated.dependencies[0].indirect;
 updated.generation.snapshot.dependencies[0].indirect='yes';
 await writeData(r,'.keel/architecture.yaml',updated,{overwrite:true});
 assert.equal((await run(r,'lint')).ok,false);
});
