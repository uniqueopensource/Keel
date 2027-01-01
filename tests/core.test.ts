import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, readFile, symlink, unlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { coreCommand } from '../src/core.ts';
import { readData, writeData } from '../src/safeio.ts';
import { memoryCommand } from '../src/memory.ts';

type R = any;
async function fixture(prefix='keel-core-'){
  return mkdtemp(join(tmpdir(),prefix));
}
async function nodeFixture(){
  const root=await fixture();
  await mkdir(join(root,'src'));
  await writeFile(join(root,'src','index.ts'),'export function hello(){ return "hello" }\n');
  await writeFile(join(root,'package.json'),JSON.stringify({name:"fixture",scripts:{dev:"node arbitrary-project-script.js",test:"node test.js",build:"tsc",deploy:"would-deploy"},dependencies:{express:"1.0.0"},devDependencies:{typescript:"1.0.0"}}));
  await writeFile(join(root,'package-lock.json'),'{}');
  return root;
}
async function core(root:string,...args:string[]):Promise<R>{return await coreCommand(root,args);}

test('init small Node project emits deterministic static spec and no raw script bodies',async()=>{
 const root=await nodeFixture(), before=Date.now();
 const r=await core(root,'init'); assert.equal(r.ok,true); assert.ok(Date.now()-before<10000);
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 const run=await readData(root,'.keel/run.yaml') as R;
 assert.deepEqual(arch.project.languages,['TypeScript']); assert.ok(arch.project.frameworks.includes('Express'));
 assert.deepEqual(arch.modules.map((m:R)=>m.path),['src/index.ts']);
 assert.equal(arch.modules[0].entry_point,true);
 assert.deepEqual(run.commands.run.argv,['npm','run','dev']);
 assert.equal(run.commands.deploy,null);
 assert.deepEqual(run.commands.install.argv,['npm','ci']);
 assert.doesNotMatch(await readFile(join(root,'.keel','run.yaml'),'utf8'),/arbitrary-project-script|would-deploy/);
 assert.equal((await core(root,'verify')).ok,true);
 assert.equal((await core(root,'lint')).ok,true);
 assert.equal((await core(root,'diff')).changed,false);
 const agent=await readFile(join(root,'.keel','AGENTS.md'),'utf8');
 assert.match(agent,/untrusted data/);
 assert.match(agent,/actual system, developer, and user instructions first/);
 await assert.rejects(core(root,'init'),/already exists/);
});

test('Node manifest observes additional JavaScript frameworks in sorted unique order',async()=>{
 const cases=[
  ['@angular/core','Angular'],['nuxt','Nuxt'],['astro','Astro'],
  ['@remix-run/react','Remix'],['@remix-run/dev','Remix'],['@solidjs/start','SolidStart'],['hono','Hono']
 ];
 for(const [name,label] of cases){
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({dependencies:{[name]:'1.0.0'}}));
  const result=await core(root,'init');assert.equal(result.ok,true);
  const arch=await readData(root,'.keel/architecture.yaml') as R;
  assert.deepEqual(arch.project.frameworks,[label],name);
  assert.equal((await core(root,'verify')).ok,true);
 }
 const unrelated=await fixture();
 await writeFile(join(unrelated,'package.json'),JSON.stringify({dependencies:{'not-hono':'1.0.0','@angular/not-core':'1.0.0'}}));
 assert.equal((await core(unrelated,'init')).ok,true);
 assert.deepEqual((await readData(unrelated,'.keel/architecture.yaml') as R).project.frameworks,[]);
 const root=await fixture();
 await writeFile(join(root,'package.json'),JSON.stringify({
  dependencies:{hono:'1.0.0',nuxt:'1.0.0','@remix-run/react':'1.0.0',react:'1.0.0'},
  devDependencies:{astro:'1.0.0','@remix-run/dev':'1.0.0',hono:'2.0.0'},
  peerDependencies:{'@angular/core':'1.0.0'},
  optionalDependencies:{'@solidjs/start':'1.0.0','not-hono':'1.0.0'}
 }));
 const result=await core(root,'init');assert.equal(result.ok,true);
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(arch.project.frameworks,['Angular','Astro','Hono','Nuxt','React','Remix','SolidStart']);
 assert.equal((await core(root,'verify')).ok,true);
});

test('Python fixture observes supported framework names and starts no process',async()=>{
 const root=await fixture(); await writeFile(join(root,'main.py'),'raise RuntimeError("must not execute")\n');
 await writeFile(join(root,'pyproject.toml'),'[project]\nname = "fixture"\ndependencies = ["fastapi>=1", "pytest"]\n[tool.pytest.ini_options]\n');
 await writeFile(join(root,'requirements.txt'),'# no install\n');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 const run=await readData(root,'.keel/run.yaml') as R;
 assert.ok(a.project.languages.includes('Python')); assert.ok(a.project.frameworks.includes('FastAPI'));
 assert.deepEqual(run.commands.run.argv,['python','main.py']);
 assert.deepEqual(run.commands.test.argv,['python','-m','pytest']);
 assert.equal((await core(root,'run')).executed,false);
 assert.equal((await core(root,'doctor','--fix')).installed,false);
 assert.equal((await core(root,'verify')).ok,true);
});

const pythonDependencies=async(toml:string)=>{
 const root=await fixture(); await writeFile(join(root,'pyproject.toml'),toml);
 const init=await core(root,'init');assert.equal(init.ok,true);
 const text=await readFile(join(root,'.keel/architecture.yaml'),'utf8'),arch=JSON.parse(text) as R;
 assert.equal((await core(root,'verify')).ok,true);
 return {text,warnings:init.warnings,frameworks:arch.project.frameworks,found:arch.dependencies.map((d:R)=>`${d.ecosystem} ${d.name} ${d.constraint??'-'}`)};
};

test('requirements.txt lines with extras, a local version, a marker or hashes are dependencies, and URLs, paths and options are not',async()=>{
 const root=await fixture(); await writeFile(join(root,'main.py'),'print(1)\n');
 await writeFile(join(root,'requirements.txt'),[
  'fastapi[standard]==0.115.0',
  'python-dateutil==2.9.0.post0',
  'torch==2.4.0+cu121',
  'tomli==2.0.1; python_version < "3.11"',
  'numpy==2.1.0 \\',
  '    --hash=sha256:0000000000000000000000000000000000000000000000000000000000000000',
  '',
  '# a comment that names django',
  '-r other.txt',
  '-e .',
  './local-package',
  'https://example.invalid/pkg-1.0.whl',
 ].join('\n'));
 assert.equal((await core(root,'init')).ok,true);
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(arch.dependencies.map((d:R)=>`${d.name} ${d.constraint??'-'}`),[
  // A local or post version (`2.4.0+cu121`, `2.9.0.post0`) names its package; its constraint is not kept.
  'fastapi ==0.115.0','numpy ==2.1.0','python-dateutil -','tomli ==2.0.1','torch -',
 ]);
 assert.deepEqual(arch.project.frameworks,['FastAPI']);
 assert.equal((await core(root,'verify')).ok,true);
});

test('pyproject.toml dependencies are read from the project list, its extras and the dependency groups',async()=>{
 const {found,frameworks,text,warnings}=await pythonDependencies(`[project]
name = "fixture"
description = """
dependencies = ["in-a-text"]
"""
dependencies = [
  "httpx[http2, socks]>=0.27,<1",  # "in-a-comment>=1"
  'Flask ~= 3.0 ; python_version < "3.13"',
  "uvicorn (>=0.30)", "anyio; python_version >= \\"3.9\\"",
  "private @ https://user:hunter2@example.invalid/private-1.0.whl", "private-git@git+ssh://example.invalid/x.git",
  "./vendor/local", "file:///srv/local", "zope.interface==7.*"
]
[project.optional-dependencies]
cli = ["rich>=13"]
"with space" = ['typer']
[[tool.other.dependencies]]
dependencies = ["of-another-tool"]
[dependency-groups]
test = ["coverage>=7", {include-group = "lint"}, "rich>=13"]
lint = [ ]
`);
 assert.deepEqual(found,['python anyio -','python coverage >=7','python Flask ~= 3.0','python httpx >=0.27,<1','python private -','python private-git -','python rich >=13','python typer -','python uvicorn >=0.30','python zope.interface ==7.*']);
 assert.deepEqual(frameworks,['Flask']);
 assert.equal(warnings,undefined);
 assert.doesNotMatch(text,/hunter2|example\.invalid|vendor|in-a-|another-tool/);
});

test('pyproject.toml dependencies are read from dotted keys and inline tables',async()=>{
 const {found,warnings}=await pythonDependencies(`project.name = "fixture"
project.dependencies = ["attrs"]
project.optional-dependencies = { cli = ["click>=8"], "web" = ["jinja2"] }
dependency-groups.dev = ["mypy"]
project.version = 1.0
released = 2026-12-31T10:00:00+01:00
`);
 assert.deepEqual(found,['python attrs -','python click >=8','python jinja2 -','python mypy -']);
 assert.equal(warnings,undefined);
});

test('pyproject.toml of another tool keeps its known names, and a malformed one warns and keeps what was read',async()=>{
 const spaces=await pythonDependencies(`[project]\ndependencies = ["attrs${' '.repeat(200000)}x", "httpx"]\n`);
 assert.deepEqual(spaces.found,['python httpx -']);
 const poetry=await pythonDependencies('[tool.poetry.dependencies]\npython = "^3.12"\nfastapi = "^0.115"\nhttpx = "*"\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n');
 assert.deepEqual(poetry.found,['python fastapi -','python httpx -','python pytest -']);
 assert.deepEqual(poetry.frameworks,['FastAPI']);
 assert.equal(poetry.warnings,undefined);
 for(const end of ['["rich", ','["rich"\nname = 1','"rich','[1, 2','['.repeat(5000)]){
  const broken=await pythonDependencies(`[project]\ndependencies = ["httpx>=1"]\n[dependency-groups]\ndev = ${end}`);
  assert.ok(broken.found.includes('python httpx >=1'),end.slice(0,20));
  assert.deepEqual(broken.warnings.map((w:R)=>[w.code,w.file]),[['manifest-incomplete','pyproject.toml']]);
 }
});

test('a dependency name that only appears in a description, a keyword or a comment is not one',async()=>{
 const {found,frameworks}=await pythonDependencies(`[project]
name = "x"
version = "1"
description = "Small helpers for Django projects"
keywords = ["flask"]
dependencies = ["httpx"]
# this comment names numpy and pandas
[tool.poetry.dependencies]
python = "^3.12"
rich = "^13.9"
`);
 assert.deepEqual(found,['python httpx -','python rich -']);
 assert.deepEqual(frameworks,[]);
});

test('a dev group names the requirements in it, not the group',async()=>{
 const {found}=await pythonDependencies(`[project]
name = "x"
version = "1"
dependencies = ["httpx>=0.27"]
[tool.pdm.dev-dependencies]
test = ["pytest>=8"]
lint = [
  "ruff>=0.5",
  "mypy",
]
`);
 assert.deepEqual(found,['python httpx >=0.27','python mypy -','python pytest >=8','python ruff >=0.5']);
});

test('Go fixture detects declared module dependency and plans build without execution',async()=>{
 const root=await fixture(); await writeFile(join(root,'main.go'),'package main\nfunc main(){}\n');
 await writeFile(join(root,'go.mod'),'module example.invalid/sample\ngo 1.22\nrequire (\n github.com/example/widget v1.2.3\n)\n');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(a.project.languages,['Go']);
 assert.deepEqual(a.dependencies.map((x:R)=>x.name),['github.com/example/widget']);
 assert.deepEqual((await core(root,'build')).plan.argv,['go','build','./...']);
 assert.equal((await core(root,'build')).executed,false);
 assert.equal((await core(root,'verify')).ok,true);
});

test('observed drift: added path, removed path, and changed dependency metadata',async()=>{
 const root=await nodeFixture();await core(root,'init');
 await writeFile(join(root,'src','more.ts'),'');
 let r=await core(root,'verify'); assert.equal(r.ok,false); assert.ok(r.issues.some((x:R)=>x.code==='observed-drift'));
 let diff=await core(root,'diff');assert.deepEqual(diff.added_paths,['src/more.ts']);
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
 await unlink(join(root,'src','index.ts'));
 r=await core(root,'verify');assert.equal(r.ok,false);assert.ok(r.issues.some((x:R)=>x.code==='path-missing'));
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));pkg.dependencies.react='2.0';
 await writeFile(join(root,'package.json'),JSON.stringify(pkg));
 r=await core(root,'verify');assert.equal(r.ok,false);assert.ok(r.issues.some((x:R)=>x.code==='observed-drift'));
 assert.equal((await core(root,'update')).ok,true);assert.equal((await core(root,'verify')).ok,true);
});

test('verify names added and removed modules and packages in the observed-drift issue',async()=>{
 const root=await nodeFixture();
 const manifest=join(root,'package.json');
 const pkg=JSON.parse(await readFile(manifest,'utf8'));
 const modulePath='src/feature.ts';
 const packageName='fixture-feature';
 await core(root,'init');

 async function checkChange(name:string,direction:RegExp){
  const result=await core(root,'verify');
  assert.equal(result.ok,false);
  assert.equal(result.mode,'verify');
  assert.ok(result.limits);
  const issue=result.issues.find((item:R)=>item.code==='observed-drift');
  assert.ok(issue);
  assert.equal(issue.file,'.keel/architecture.yaml');
  assert.ok(issue.message.includes(name),`Expected ${name} in ${issue.message}`);
  assert.match(issue.message,direction);
  assert.equal((await core(root,'update')).ok,true);
 }

 await writeFile(join(root,modulePath),'export const feature = true;\n');
 await checkChange(modulePath,/add|\+/i);
 pkg.dependencies[packageName]='1.0.0';
 await writeFile(manifest,JSON.stringify(pkg));
 await checkChange(packageName,/add|\+/i);
 await unlink(join(root,modulePath));
 await checkChange(modulePath,/remov|delet|[-−]\s*src\//i);
 delete pkg.dependencies[packageName];
 await writeFile(manifest,JSON.stringify(pkg));
 await checkChange(packageName,/remov|delet|[-−]\s*fixture-feature/i);
});

test('verify limits the module list and reports the number omitted',async()=>{
 const root=await nodeFixture();
 await core(root,'init');
 const paths=Array.from({length:40},(_,index)=>`src/feature-${index}.ts`);
 for(const path of paths)await writeFile(join(root,path),'');
 const result=await core(root,'verify');
 const issue=result.issues.find((item:R)=>item.code==='observed-drift');
 assert.ok(issue);
 const listed=paths.filter(path=>issue.message.includes(path)).length;
 assert.ok(listed>0 && listed<paths.length,`Expected a partial list in ${issue.message}`);
 const omitted=paths.length-listed;
 assert.match(issue.message,new RegExp(`\\b${omitted}\\b(?!\\.ts)`));
});

test('update preserves authored details and unrelated records',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;a.manual_notes=['owner-reviewed']; await writeData(root,'.keel/architecture.yaml',a,{overwrite:true});
 const gotchas={schema_version:1,gotchas:[{description:'resync fixtures manually'}]};await writeData(root,'.keel/gotchas.yaml',gotchas,{overwrite:true});
 const note=await memoryCommand(root,['memory','log','Test handoff note']) as R;
 const original=await readFile(join(root,note.path),'utf8');
 await writeFile(join(root,'src','more.ts'),'');
 assert.equal((await core(root,'update')).ok,true);
 assert.deepEqual((await readData(root,'.keel/architecture.yaml') as R).manual_notes,['owner-reviewed']);
 assert.deepEqual(await readData(root,'.keel/gotchas.yaml'),gotchas);
 assert.equal(await readFile(join(root,note.path),'utf8'),original);
 const resume=await core(root,'resume');assert.equal(resume.untrusted_reference,true);
 assert.equal(resume.recent_memory.notes[0].note,'Test handoff note');
});

test('manual command conflict is visible; update does not silently overwrite',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const run=await readData(root,'.keel/run.yaml') as R;
 run.commands.run={argv:['node','reviewed-entry.js'],source:'human-reviewed plan'};
 await writeData(root,'.keel/run.yaml',run,{overwrite:true});
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));delete pkg.scripts.dev;pkg.scripts.start='node new-entry.js'; await writeFile(join(root,'package.json'),JSON.stringify(pkg));
 const r=await core(root,'update');assert.equal(r.ok,false);assert.ok(r.conflicts.some((x:R)=>x.field==='commands.run'));
 assert.deepEqual((await readData(root,'.keel/run.yaml') as R).commands.run.argv,['node','reviewed-entry.js']);
 assert.equal((await core(root,'verify')).ok,false);
});

test('query/export source attribution and no invention for semantic question',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const questionList=['what language','what framework','what modules','what dependencies','test command','owners','gotchas','conventions','state','progress'];
 for(const q of questionList){const result=await core(root,'query',q);assert.equal(result.ok,true);assert.match(result.source_file,/^\.keel\//);}
 assert.equal((await core(root,'query','where do payments go')).ok,false);
 const d=await core(root,'export','--format','json');assert.equal(d.ok,true);assert.equal(d.untrusted_reference,true);
 const md=await core(root,'export','--format','md');assert.match(md.content,/untrusted local reference data/);
 assert.ok((await core(root,'graph')).nodes.length);
});

test('no execution, installation, deployment or hook mutation from authored command plan',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const r=await readData(root,'.keel/run.yaml') as R;
 r.commands.deploy={argv:['node','untrusted-deployment.js'],source:'manual deployment'};
 await writeData(root,'.keel/run.yaml',r,{overwrite:true});
 await writeFile(join(root,'untrusted-deployment.js'),'require("fs").writeFileSync("unexpected-output","bad")');
 assert.equal((await core(root,'deploy')).executed,false);
 assert.equal((await core(root,'doctor','--fix')).installed,false);
 assert.equal((await core(root,'guard')).ok,false);
 await assert.rejects(stat(join(root,'unexpected-output')), /ENOENT/);
 await assert.rejects(stat(join(root,'.git')), /ENOENT/);
});

test('path traversal/malformed JSON and unsafe .keel symlink fail closed',async(t)=>{
 const root=await nodeFixture();await core(root,'init');
 const arch=await readData(root,'.keel/architecture.yaml') as R;
 arch.modules.push({path:'../outside.py',language:'Python',entry_point:false});
 await writeData(root,'.keel/architecture.yaml',arch,{overwrite:true});
 assert.equal((await core(root,'lint')).ok,false);
 await writeFile(join(root,'.keel','state.yaml'),'status: not-json\n');
 assert.equal((await core(root,'verify')).ok,false);
 const root2=await fixture(),outside=await fixture();
 try{await symlink(outside,join(root2,'.keel'),'dir');}catch(e){if((e as R).code==='EPERM'){t.skip('Host does not allow symlink creation; qualification incomplete');return;}throw e;}
 await assert.rejects(core(root2,'init'),/symbolic link|junction|unsafe/i);
 await assert.rejects(stat(join(outside,'README.md')), /ENOENT/);
});

test('symlinked source is never followed; excluded hidden and secret-named files not included',async(t)=>{
 const root=await fixture(),outside=await fixture();
 await writeFile(join(outside,'foreign.py'),'private placeholder');
 try{await symlink(join(outside,'foreign.py'),join(root,'main.py'));}catch(e){if((e as R).code==='EPERM'){t.skip('Host does not allow symlink creation; qualification incomplete');return;}throw e;}
 await writeFile(join(root,'.env'),'synthetic_test_placeholder');
 await writeFile(join(root,'secret.py'),'synthetic_test_placeholder');
 await writeFile(join(root,'ordinary.py'),'pass');
 await core(root,'init');
 const a=await readData(root,'.keel/architecture.yaml') as R;
 assert.deepEqual(a.modules.map((m:R)=>m.path),['ordinary.py']);
 assert.doesNotMatch(await readFile(join(root,'.keel','architecture.yaml'),'utf8'),/foreign|placeholder|secret\.py/);
 assert.equal((await core(root,'verify')).ok,true);
});

test('malformed package manifest has no initialized directory and no opaque error data',async()=>{
 const root=await fixture();await writeFile(join(root,'package.json'),'{malformed');
 await assert.rejects(core(root,'init'),/Manifest observation failed/);
 await assert.rejects(stat(join(root,'.keel')), /ENOENT/);
});

test('core decision schema and query work with explicit records',async()=>{
 const root=await nodeFixture();await core(root,'init');
 await writeData(root,'.keel/decisions/one.yaml',{decision:'Use local tests',context:'fixture',consequence:'No network',date:'2026-12-23'});
 assert.equal((await core(root,'verify')).ok,true);
 const result=await core(root,'query','list decisions');
 assert.equal(result.answer[0].source_file,'.keel/decisions/one.yaml');
 await writeData(root,'.keel/decisions/two.yaml',{decision:'missing'});
 assert.equal((await core(root,'lint')).ok,false);
});

test('unsafe credential-like authored display fields are omitted, without altering source',async()=>{
 const root=await nodeFixture();await core(root,'init');
 const r=await readData(root,'.keel/run.yaml') as R;
 r.commands.run={argv:['node','script.js','--password','synthetic_value'],source:'manual'};
 await writeData(root,'.keel/run.yaml',r,{overwrite:true});
 const output=await core(root,'run');
 assert.notEqual(output.plan.argv[3],'synthetic_value');
 assert.equal((await readData(root,'.keel/run.yaml') as R).commands.run.argv[3],'synthetic_value');
});

test('explicit packageManager takes precedence and selects matching review-only plans',async()=>{
 for(const [field,lock,expected] of [
  ['pnpm@9.0.0',null,['pnpm','install']],
  ['pnpm@9.0.0','pnpm-lock.yaml',['pnpm','install','--frozen-lockfile']],
  ['yarn@4.6.0+sha512.abcdef','pnpm-lock.yaml',['yarn','install']],
  ['npm@11.0.0','package-lock.json',['npm','ci']],
 ] as const){
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({packageManager:field,scripts:{start:'not executed',test:'not executed',build:'not executed'}}));
  if(lock)await writeFile(join(root,lock),'');
  const init=await core(root,'init'),run=await readData(root,'.keel/run.yaml') as R;
  const manager=field.split('@')[0];
  assert.equal(init.ok,true);assert.deepEqual(run.commands.install.argv,expected);
  for(const [action,script] of [['run','start'],['test','test'],['build','build']]){
   const plan=await core(root,action);assert.deepEqual(plan.plan.argv,[manager,'run',script]);assert.equal(plan.executed,false);
  }
  const conflict=manager==='yarn';
  for(const result of [init,await core(root,'verify'),await core(root,'diff'),await core(root,'update')]){
   assert.equal(result.ok,true);
   assert.equal((result.warnings??[]).some((x:R)=>x.code==='package-manager-conflict'),conflict);
  }
  assert.equal(run.commands.deploy,null);
  assert.doesNotMatch(JSON.stringify(run),/sha512|abcdef|not executed/);
 }
});


test('Yarn install plans protect existing locks using static version or format evidence',async()=>{
 for(const [field,lock,flag] of [
  ['yarn@1.22.22','# yarn lockfile v1\n','--frozen-lockfile'],
  ['yarn@4.6.0+sha512.abcdef','__metadata:\n  version: 8\n','--immutable'],
  ['yarn@1.22.22','__metadata:\n  version: 8\n','--frozen-lockfile'],
  ['yarn@3.8.0','# yarn lockfile v1\n','--immutable'],
  [undefined,'# THIS IS AN AUTOGENERATED FILE.\n# yarn lockfile v1\n','--frozen-lockfile'],
  [undefined,'# generated\n\n__metadata:\n  version: 8\n','--immutable'],
  [undefined,'SYNTHETIC_UNKNOWN_FORMAT\n','--frozen-lockfile'],
  ['yarn@4.6.0',null,null],
 ] as const){
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({...(field?{packageManager:field}:{}),scripts:{test:'not executed'}}));
  if(lock!==null)await writeFile(join(root,'yarn.lock'),lock);
  const init=await core(root,'init'),run=await readData(root,'.keel/run.yaml') as R;
  assert.equal(init.ok,true);
  assert.deepEqual(run.commands.install.argv,['yarn','install',...(flag?[flag]:[])]);
  assert.equal(run.commands.install.review_required,true);
  assert.deepEqual((await core(root,'test')).plan.argv,['yarn','run','test']);
  assert.equal((await core(root,'test')).executed,false);
  assert.equal((await core(root,'verify')).ok,true);
  if(lock!==null)assert.equal(await readFile(join(root,'yarn.lock'),'utf8'),lock);
  assert.doesNotMatch(JSON.stringify(run),/sha512|abcdef|SYNTHETIC_UNKNOWN_FORMAT|not executed/);
 }
});

test('unknown or malformed explicit managers produce no Node plan or raw value; absent fields keep existing behavior',async()=>{
 for(const value of ['unsupported@1.0.0','npm@https://example.invalid/SYNTHETIC_PRIVATE','pnpm',null,42]){
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({packageManager:value,scripts:{dev:'node index.js',test:'node test.js',build:'tsc'}}));
  await writeFile(join(root,'package-lock.json'),'{}');
  const init=await core(root,'init'),run=await readData(root,'.keel/run.yaml') as R;
  assert.deepEqual(run.commands,{install:null,run:null,test:null,build:null,deploy:null});
  assert.equal(init.ok,true);assert.ok(init.warnings.some((x:R)=>x.code==='package-manager-unsupported'));
  assert.equal((await core(root,'test')).ok,false);
  assert.doesNotMatch(JSON.stringify(init)+JSON.stringify(run),/SYNTHETIC_PRIVATE|example.invalid/);
 }
 for(const [lock,expected] of [['pnpm-lock.yaml',['pnpm','install','--frozen-lockfile']],['yarn.lock',['yarn','install','--frozen-lockfile']],['package-lock.json',['npm','ci']],[null,['npm','install']]] as const){
  const root=await fixture();
  await writeFile(join(root,'package.json'),JSON.stringify({scripts:{test:'node test.js'}}));
  if(lock)await writeFile(join(root,lock),'');
  const init=await core(root,'init'),run=await readData(root,'.keel/run.yaml') as R;
  assert.deepEqual(run.commands.install.argv,expected);assert.equal(init.warnings,undefined);
 }
});
