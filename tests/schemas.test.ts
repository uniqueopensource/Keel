import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { coreCommand } from '../src/core.ts';

const repo = fileURLToPath(new URL('../', import.meta.url));
const schemaPath = join(repo,'schemas');
type Dict = Record<string, unknown>;
async function load(path:string):Promise<Dict>{ return JSON.parse(await readFile(path,'utf8')); }
async function catalog() {
  return (await load(join(schemaPath,'index.json'))).schemas as {path:string,schema:string}[];
}

test('version-one schema catalog maps every supported local document and uses no external references',async()=>{
  const index = await load(join(schemaPath,'index.json'));
  assert.equal(index.schema_version,1);
  assert.equal(index.dialect,'https://json-schema.org/draft/2020-12/schema');
  const entries = await catalog();
  assert.equal(entries.length,17);
  assert.equal(new Set(entries.map(x=>x.path)).size,entries.length);
  const files=(await readdir(schemaPath)).filter(x=>x.endsWith('.schema.json')).sort();
  assert.deepEqual(files,entries.map(x=>x.schema).sort());
  for(const ent of entries){
    assert.match(ent.path,/^\.keel\//);
    const schema=await load(join(schemaPath,ent.schema));
    assert.equal(schema.$schema,index.dialect);
    assert.equal(schema.type,'object');
    assert.doesNotMatch(JSON.stringify(schema),/"\$ref"\s*:\s*"https?:/);
    assert.ok(Array.isArray(schema.required)&&schema.required.length>0);
  }
});

// Hosted qualification supplies an isolated, hash-pinned validator interpreter.
// An explicit invalid interpreter is a test failure, never a fallback or skip.
const explicitPython = process.env.KEEL_SCHEMA_PYTHON;
if (explicitPython !== undefined && !isAbsolute(explicitPython)) throw new Error('KEEL_SCHEMA_PYTHON must be an absolute interpreter path');
const python = explicitPython ?? ['python3','python'].find(cmd=>spawnSync(cmd,['-I','-c','import jsonschema'],{stdio:'ignore',timeout:5000}).status===0);
test('Draft 2020-12 standards validator accepts generated/examples and rejects invalid shape for every document family', {skip: !python ? 'Optional existing Python jsonschema is unavailable; runtime checks remain independent.' : false}, async()=>{
  const entries=await catalog();
  const schemas:Record<string,Dict>={};
  for(const ent of entries)schemas[ent.schema.replace('.schema.json','')]=await load(join(schemaPath,ent.schema));
  const fixtureRoot=await mkdtemp(join(tmpdir(),'keel-schema-'));
  await mkdir(join(fixtureRoot,'src'));
  await writeFile(join(fixtureRoot,'src','index.js'),"import { value } from './helper.js';\nexport const port = process.env.APP_PORT;\nexport { value };\n");
  await writeFile(join(fixtureRoot,'src','helper.js'),'export const value = 1;\n');
  await writeFile(join(fixtureRoot,'go.mod'),'module example.invalid/project\nrequire example.invalid/dependency v1.2.3 // indirect\n');
  await writeFile(join(fixtureRoot,'main.go'),'package main\nimport _ "example.invalid/project/lib"\nfunc main() {}\n');
  await mkdir(join(fixtureRoot,'lib'));
  for(const name of ['a.go','b.go','a_test.go'])await writeFile(join(fixtureRoot,'lib',name),'package lib\n');
  await writeFile(join(fixtureRoot,'package.json'),JSON.stringify({name:'synthetic-sample',scripts:{test:'node --test'},type:'module',dependencies:{example:'^1.2.3'}}));
  assert.equal((await coreCommand(fixtureRoot,['init']) as Dict).ok,true);
  const sampleRoot=join(repo,'examples','python-cli','.keel');
  const valid: {name:string,value:unknown}[]=[];
  for(const k of ['architecture','run','config','conventions','gotchas','ownership','state','progress','template','links']){
    valid.push({name:k,value:await load(join(fixtureRoot,'.keel',k+'.yaml'))});
    valid.push({name:k,value:await load(join(sampleRoot,k+'.yaml'))});
  }
  for(const f of await readdir(join(sampleRoot,'memory'))){
    if(f.endsWith('.yaml'))valid.push({name:'memory',value:await load(join(sampleRoot,'memory',f))});
  }
  const arch=await load(join(fixtureRoot,'.keel','architecture.yaml'));
  const run=await load(join(fixtureRoot,'.keel','run.yaml'));
  assert.ok(Array.isArray(arch.relationships));
  assert.deepEqual(arch.relationships.filter(edge=>edge.from==='main.go').map(edge=>edge.to),['lib/a.go','lib/b.go']);
  assert.ok(Array.isArray(run.env_observations)&&run.env_observations.length>0);
  const t=await load(join(repo,'templates','catalog.json'));
  for(const value of t.playbooks as unknown[])valid.push({name:'playbook',value});
  const date='2026-12-23T00:00:00.000Z';
  const mem={schema_version:1,id:'handoff-fixture',kind:'handoff',date,note:'Review local records.',agent:'reviewer'};
  const evalRecord={schema_version:1,id:'eval-fixture',date,target:'synthetic-example',method:'manual review',input:'example',expected:'plain record',result:'pass',provenance:'user-reported',verified:false};
  const workspace={schema_version:1,members:['project-a','project-b'],shared_conventions:false,shared_playbooks:false};
  const policy={schema_version:1,rules:[{name:'check-paths',kind:'forbidden-paths',severity:'block',paths:['generated.txt']}]};
  const checkpoint={schema_version:1,kind:'workspace-checkpoint',summary:'Local checkpoint',members:workspace.members,date};
  const link={name:'local-fixture',repo:'project-a',path:'.keel/',version:null,kind:'local',used_for:[]};
  const remote={name:'remote-fixture',repo:'https://example.invalid/org/repo',path:'.keel/',version:'v1.0.0',kind:'remote',used_for:[]};
  valid.push(
    {name:'memory',value:mem},{name:'eval',value:evalRecord},
    {name:'workspace',value:workspace},{name:'policy',value:policy},
    {name:'decision',value:{schema_version:1,decision:'Use local schema',context:'Synthetic example',consequence:'Review data',date:'2026-12-23',provenance:'user-reported'}},
    {name:'workspace-checkpoint',value:checkpoint},
    {name:'links',value:{schema_version:1,links:[link,remote]}},
    {name:'state',value:{schema_version:1,status:'working',summary:'Review example',built:[],pending:[],blocked:[],provenance:'user-reported',verified:false,reported_at:date}},
    {name:'progress',value:{schema_version:1,tasks:[{id:'T1',title:'Review example',status:'todo',files:['README.md'],decisions:[],provenance:'user-reported',verified:false}]}}
  );
  // Each schema must reject an empty object, and common invalid field cases
  // must fail independently of the runtime application.
  const invalid: {name:string,value:unknown}[]=entries.map(({schema})=>({name:schema.replace('.schema.json',''),value:{}}));
  invalid.push(
    {name:'architecture',value:{...arch,relationships:[{from:'../escape',to:'src/helper.js',kind:'local-import',generated:true}]}},
    {name:'architecture',value:{...arch,dependencies:[{name:'sample',ecosystem:'go',indirect:'true'}]}},
    {name:'architecture',value:{...arch,generation:{snapshot:{...(arch.generation as any).snapshot,dependencies:[{name:'sample',ecosystem:'go',indirect:'true'}]}}}},
    {name:'run',value:{...run,env_observations:[{name:'A',path:'../escape',generated:true}]}},
    {name:'memory',value:{...mem,agent:undefined}}, {name:'memory',value:{...mem,id:'../escape'}},
    {name:'eval',value:{...evalRecord,verified:true}}, {name:'eval',value:{...evalRecord,result:'invented'}},
    {name:'workspace',value:{...workspace,members:['../escape']}},
    {name:'policy',value:{...policy,rules:[{name:'a',kind:'shell',severity:'block'}]}},
    {name:'policy',value:{...policy,rules:[{name:'a',kind:'drift',severity:'block',paths:['x']}]}},
    {name:'workspace-checkpoint',value:{...checkpoint,kind:'invalid'}},
    {name:'links',value:{schema_version:1,links:[{...remote,version:'latest'}]}},
    {name:'links',value:{schema_version:1,links:[{...link,repo:'/absolute'}]}},
    {name:'decision',value:{decision:'x',context:'y',consequence:'z',date:'not-a-date'}},
    {name:'playbook',value:{...(t.playbooks as Dict[])[0],execute:'not supported'}},
    {name:'progress',value:{schema_version:1,tasks:[{id:'T1',title:'review',status:'unknown'}]}}
  );
  const checker=`
import sys,json,jsonschema
payload=json.load(sys.stdin)
validators={}
for name,schema in payload['schemas'].items():
 jsonschema.Draft202012Validator.check_schema(schema)
 validators[name]=jsonschema.Draft202012Validator(schema)
for i,case in enumerate(payload['valid']):
 v=validators[case['name']]
 assert v.is_valid(case['value']), f"valid case {i} ({case['name']}) did not validate"
for i,case in enumerate(payload['invalid']):
 v=validators[case['name']]
 assert not v.is_valid(case['value']), f"invalid case {i} ({case['name']}) unexpectedly validated"
print(f"{len(validators)} schemas, {len(payload['valid'])} positive and {len(payload['invalid'])} negative cases")
`;
  const result=spawnSync(python!,['-I','-c',checker],{input:JSON.stringify({schemas,valid,invalid}),encoding:'utf8',timeout:10000,maxBuffer:256*1024});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/17 schemas/);
  console.log(result.stdout.trim());
});
