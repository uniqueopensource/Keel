/** Data-only local workspace, pinned federation metadata, and typed policy checks. */
import { lstat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { readData, writeData, readText, safePath, listFiles } from './safeio.ts';
import { coreCommand } from './core.ts';

type JsonObject = Record<string, unknown>;
type Severity = 'block'|'warn';
type Status = 'pass'|'fail'|'unknown';
type Rule = {name:string;kind:'ownership-required'|'forbidden-paths'|'drift'|'synthetic-secret-marker';severity:Severity;paths?:string[]};
type Link = {name:string;repo:string;path:'.keel/';version:string|null;kind:'local'|'remote';used_for:string[]};

const WORKSPACE = '.keel/workspace.yaml';
const LINKS = '.keel/links.yaml';
const POLICY_DIR = '.keel/policies';
const MAX_RECORDS = 200;
const validId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
function die(message:string):never { throw new Error(message); }
function obj(value:unknown):JsonObject {
  if(!value || typeof value!=='object'||Array.isArray(value)) return die('Expected an object record');
  return value as JsonObject;
}
function schema(value:unknown):JsonObject {
  const d=obj(value); if(d.schema_version!==1)return die('Unsupported metadata schema version'); return d;
}
function array(value:unknown,max=MAX_RECORDS):unknown[] {
  if(!Array.isArray(value)||value.length>max)return die('Missing or oversized record list');
  return value;
}
function string(value:unknown,max=1024):string {
  if(typeof value!=='string'||!value||value.length>max||/[\x00-\x1f\x7f]/.test(value))return die('Invalid text field');
  return value;
}
function id(value:unknown):string { const s=string(value,64);if(!validId.test(s))return die('Invalid record name');return s; }
function rel(value:unknown):string {
  const s=string(value);
  if(s==='.'||s==='..'||s.startsWith('/')||s.includes('\\')||s.split('/').some(p=>!p||p==='.'||p==='..')||/^[A-Za-z]:/.test(s))return die('Expected a confined repository-relative path');
  return s;
}
function ownershipPath(value:unknown):string {
  const s=string(value);
  return s.endsWith('/')?`${rel(s.slice(0,-1))}/`:rel(s);
}
export function matchOwnership<T extends {path:string}>(entries:T[],modulePath:string):T|undefined {
  let best:T|undefined;
  for(const entry of entries){
    if(entry.path===modulePath)return entry;
    if(entry.path.endsWith('/')&&modulePath.startsWith(entry.path)){
      if(!best||entry.path.length>best.path.length)best=entry;
    }
  }
  return best;
}
function isMissing(error:unknown):boolean {
  return !!error&&typeof error==='object'&&'code' in error&&error.code==='ENOENT';
}
async function exists(root:string,path:string):Promise<boolean>{
  const p=await safePath(root,path);
  try{await lstat(p);return true;}catch(e){if(isMissing(e))return false;throw e;}
}
function uniqueNames<T extends {name:string}>(items:T[]):T[] {
  const names=new Set<string>(); for(const i of items){if(names.has(i.name))return die('Duplicate record name');names.add(i.name);}return items;
}
function uniqueStrings(values:unknown[]):string[] {
  const items=values.map(x=>rel(x));if(new Set(items).size!==items.length)return die('Duplicate paths');return items;
}
async function memberRoot(root:string,member:string):Promise<string>{
  const r=rel(member);if(r.split('/').includes('.keel'))return die('A metadata directory cannot be a workspace member');
  const p=await safePath(root,r);const st=await lstat(p);if(!st.isDirectory()||st.isSymbolicLink())return die('Workspace member is not an ordinary directory');
  schema(await readData(root,r+'/.keel/config.yaml'));return p;
}
async function getWorkspace(root:string):Promise<{data:JsonObject,members:string[]}> {
  const data=schema(await readData(root,WORKSPACE));return {data,members:uniqueStrings(array(data.members))};
}
async function getLinks(root:string):Promise<{data:JsonObject,links:Link[]}>{
  const data=schema(await readData(root,LINKS));
  const links=uniqueNames(array(data.links).map(value=>{
    const l=obj(value);const name=id(l.name);
    const repo=string(l.repo);
    if(l.path!=='.keel/')return die('Link metadata path must be .keel/');
    if(l.kind!=='local'&&l.kind!=='remote')return die('Link kind must be local or remote');
    const kind=l.kind as Link['kind'];
    const version=l.version===null?null:string(l.version,128);
    if(kind==='local'){rel(repo);if(version!==null)return die('Local link must use version null');}
    else { remoteUrl(repo); pinnedVersion(version); }
    const used_for=array(l.used_for).map(x=>string(x,128));return {name,repo,path:'.keel/' as const,version,kind,used_for};
  }));
  return {data,links};
}
function remoteUrl(value:string):string{
  let u:URL;try{u=new URL(value);}catch{return die('Remote links require an explicit HTTPS URL');}
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.search||u.hash)return die('Remote reference must be HTTPS, without userinfo, query, or fragment');
  // Remote URLs are inert metadata: no network request or fetch is performed.
  return u.toString();
}
function pinnedVersion(value:unknown):string{
  const version=string(value,128);
  if(!(/^[0-9a-f]{40,64}$/i.test(version)||/^v?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?$/.test(version)))return die('Provide an explicit commit hash or release version; floating refs are not accepted');
  return version;
}
async function verifyLocal(root:string,member:string):Promise<{member:string,status:Status,detail:unknown}>{
  try {
    const local=await memberRoot(root,member);
    const result=obj(await coreCommand(local,['verify']));
    return {member,status:result.ok===true?'pass':'fail',detail:{ok:result.ok===true,issues:Array.isArray(result.issues)?result.issues.length:null}};
  } catch { return {member,status:'fail',detail:'Member unavailable or metadata invalid'}; }
}
function exact(args:string[],n:number,usage:string):void{if(args.length!==n)die(usage);}
function parseFileSelection(args:string[]):string[]{
  if(args.length%2!==0)return die('Expected repeating --file <relative-file> selectors');
  const paths:string[]=[];
  for(let i=0;i<args.length;i+=2){if(args[i]!=='--file')return die('Expected --file');paths.push(rel(args[i+1]));}
  if(paths.length>32||new Set(paths).size!==paths.length)return die('Too many or duplicate explicit file selections');
  return paths;
}
function rule(value:unknown):Rule{
  const r=obj(value);const name=id(r.name);
  if(!['ownership-required','forbidden-paths','drift','synthetic-secret-marker'].includes(String(r.kind)))return die('Unsupported policy kind');
  if(r.severity!=='block'&&r.severity!=='warn')return die('Unsupported policy severity');
  const kind=r.kind as Rule['kind'];const severity=r.severity as Severity;
  const allowed=new Set(['name','kind','severity','paths']);
  if(Object.keys(r).some(k=>!allowed.has(k)))return die('Unknown policy field');
  if(kind==='forbidden-paths'){
    const paths=uniqueStrings(array(r.paths));
    if(!paths.length)return die('Forbidden-path policy requires at least one explicit path');
    return {name,kind,severity,paths};
  }
  if(r.paths!==undefined)return die('Only forbidden-path policies accept paths');
  return {name,kind,severity};
}
async function getRules(root:string):Promise<Rule[]>{
  if(!await exists(root,POLICY_DIR))return [];
  const paths=(await listFiles(root,POLICY_DIR,MAX_RECORDS)).filter(p=>p.endsWith('.yaml'));
  const results:Rule[]=[];
  for(const path of paths){
    const data=schema(await readData(root,path));
    results.push(...array(data.rules).map(rule));if(results.length>MAX_RECORDS)return die('Too many policies');
  }
  return uniqueNames(results);
}
type Check = {name:string;severity:Severity;kind:string;status:Status;reason:string};
function outcome(r:Rule,status:Status,reason:string):Check{return {name:r.name,severity:r.severity,kind:r.kind,status,reason};}
async function checkRule(root:string,r:Rule,files:string[]):Promise<Check>{
  try {
    if(r.kind==='drift'){
      const result=obj(await coreCommand(root,['verify']));
      return outcome(r,result.ok===true?'pass':'fail',result.ok===true?'Local verification passed':'Local verification reported drift or invalid metadata');
    }
    if(r.kind==='forbidden-paths'){
      let unknown=0, violations=0;
      for(const path of r.paths??[]){
        try{if(await exists(root,path))violations++;}catch{unknown++;}
      }
      if(violations)return outcome(r,'fail',`${violations} forbidden path(s) exist`);
      if(unknown)return outcome(r,'unknown',`${unknown} forbidden path(s) could not be inspected safely`);
      return outcome(r,'pass','No explicitly forbidden paths exist');
    }
    if(r.kind==='ownership-required'){
      const arch=schema(await readData(root,'.keel/architecture.yaml'));
      const ownership=schema(await readData(root,'.keel/ownership.yaml'));
      const modules=array(arch.modules,2000).map(v=>rel(obj(v).path));
      const entries:{path:string;hasOwner:boolean}[]=[];
      for(const v of array(ownership.owners,2000)){
        const o=obj(v);
        const hasOwner=(typeof o.owner==='string'&&o.owner.trim().length>0)||(Array.isArray(o.owners)&&o.owners.some(s=>typeof s==='string'&&s.trim().length>0));
        entries.push({path:ownershipPath(o.path),hasOwner});
      }
      if(!modules.length)return outcome(r,'unknown','No modules declared; ownership coverage unknown');
      const missing=modules.filter(m=>matchOwnership(entries,m)?.hasOwner!==true).length;
      return outcome(r,missing?'fail':'pass',missing?`${missing} declared module(s) lack path ownership`:'Every declared module has an ownership entry');
    }
    // This check deliberately has no repository-wide scanning or secret extraction.
    // It recognizes only a synthetic test marker in files explicitly selected by the operator.
    if(!files.length)return outcome(r,'unknown','No explicitly selected test files; no secret-pattern scan performed');
    let found=0, unreadable=0;
    for(const file of files){
      try{
        const data=await readText(root,file);
        if(/(?:^|\n)[ \t]*KEEL_TEST_SECRET[ \t]*=/.test(data))found++;
      }catch{unreadable++;}
    }
    if(found)return outcome(r,'fail',`Synthetic test marker found in ${found} selected file(s); content withheld`);
    if(unreadable)return outcome(r,'unknown','Some selected files were not readable within policy bounds');
    return outcome(r,'pass','No synthetic marker in selected files; not a general secret audit');
  }catch{return outcome(r,'unknown','Policy could not inspect valid local metadata safely');}
}
async function workspace(root:string,args:string[]):Promise<unknown>{
  const command=args[0]??'list';
  if(command==='init'){
    exact(args,1,'workspace init');
    // Existing root Keel config is required: this is an opt-in addition to an initialized spec.
    schema(await readData(root,'.keel/config.yaml'));
    await writeData(root,WORKSPACE,{schema_version:1,members:[],shared_conventions:false,shared_playbooks:false});
    return {ok:true,members:[]};
  }
  const {data,members}=await getWorkspace(root);
  if(command==='add'||command==='remove'){
    exact(args,2,`workspace ${command} <repo-relative path>`);
    const member=rel(args[1]);
    if(command==='add'){
      await memberRoot(root,member);
      if(members.includes(member))return die('Member is already registered');
      if(members.length>=MAX_RECORDS)return die('Too many workspace members');
      members.push(member);
    }else{
      const i=members.indexOf(member);if(i<0)return die('Member is not registered');members.splice(i,1);
    }
    await writeData(root,WORKSPACE,{...data,members},{overwrite:true});return {ok:true,members};
  }
  if(command==='list'){if(args.length>1)return die('workspace list');return {members};}
  if(command==='verify'){
    exact(args,1,'workspace verify');const results=[];for(const member of members)results.push(await verifyLocal(root,member));
    return {ok:results.every(r=>r.status==='pass'),results,limits:['Only explicitly registered local member repositories are inspected. No external links or commands are executed.']};
  }
  if(command==='query'){
    exact(args,2,'workspace query <query>');const q=string(args[1],128).toLowerCase();
    const matches=[];
    for(const member of members){
      try{
        await memberRoot(root,member);
        const config=schema(await readData(root,member+'/.keel/config.yaml'));
        const adapters=Array.isArray(config.adapters)?config.adapters.filter(v=>typeof v==='string'&&['python','node','go','typescript','javascript'].includes(v)).slice(0,20):[];
        if(member.toLowerCase().includes(q)||adapters.some(v=>String(v).toLowerCase().includes(q)))matches.push({member,adapters,source:member+'/.keel/config.yaml'});
      }catch{/* invalid members omitted from query, detected by verify */}
    }
    return {matches,limits:['Literal member/adaptor metadata match only; no LLM or semantic search.']};
  }
  if(command==='checkpoint'){
    exact(args,2,'workspace checkpoint <summary>');const summary=string(args[1],500);
    if(/(?:token|password|secret|api[_-]?key)\s*[:=]/i.test(summary))return die('Possible confidential value in summary; do not record credentials');
    const path='.keel/workspace/checkpoints/'+randomUUID()+'.yaml';
    await writeData(root,path,{schema_version:1,kind:'workspace-checkpoint',summary,members,date:new Date().toISOString()});
    return {path,members,limits:['Local checkpoint record only; no git commit, tag or member mutation.']};
  }
  if(command==='resume'){
    exact(args,1,'workspace resume');
    return {members,limits:['Review member specs individually and their local checkpoints; no automatic command execution or shared memory merge.']};
  }
  return die('Unknown workspace command');
}
async function link(root:string,args:string[]):Promise<unknown>{
  const command=args[0]??'list';
  const {data,links}=await getLinks(root);
  if(command==='add'){
    if(args.length!==3&&args.length!==5)return die('link add <name> <repo-relative path or https://url> [--version <commit or release>]');
    const name=id(args[1]);if(links.some(l=>l.name===name))return die('Link already exists');
    if(links.length>=MAX_RECORDS)return die('Too many links');
    let item:Link;
    if(args[2].startsWith('https://')){
      if(args[3]!=='--version')return die('Remote metadata needs an explicit --version');
      item={name,repo:remoteUrl(args[2]),kind:'remote',path:'.keel/',version:pinnedVersion(args[4]),used_for:[]};
    }else{
      exact(args,3,'link add <name> <local-repo-path>');const repo=rel(args[2]);await memberRoot(root,repo);
      item={name,repo,kind:'local',path:'.keel/',version:null,used_for:[]};
    }
    links.push(item);
    await writeData(root,LINKS,{...data,links},{overwrite:true});return {ok:true,link:item};
  }
  if(command==='remove'){
    exact(args,2,'link remove <name>');const name=id(args[1]);const i=links.findIndex(l=>l.name===name);if(i<0)return die('Unknown link');links.splice(i,1);
    await writeData(root,LINKS,{...data,links},{overwrite:true});return {ok:true,links};
  }
  if(command==='list'){if(args.length>1)return die('link list');return {links};}
  if(command==='graph'){exact(args,1,'link graph');return {nodes:['root',...links.map(l=>l.name)],edges:links.map(l=>({from:'root',to:l.name,kind:l.kind})),limits:['Declared dependencies only, not independently established call relations.']};}
  if(command==='verify'||command==='fetch'){
    exact(args,1,`link ${command}`);
    const results=[];
    for(const l of links){
      if(l.kind==='remote'){results.push({name:l.name,kind:l.kind,status:'unknown',reason:'Remote version reference is recorded but not fetched or verified'});continue;}
      if(command==='verify'){const r=await verifyLocal(root,l.repo);results.push({name:l.name,kind:l.kind,status:r.status,detail:r.detail});}
      else {
        try{await memberRoot(root,l.repo);results.push({name:l.name,kind:l.kind,status:'pass',schema_version:1,source:l.repo+'/.keel/config.yaml'});}
        catch{results.push({name:l.name,kind:l.kind,status:'fail',reason:'Local metadata unavailable'});}
      }
    }
    return {ok:results.every(r=>r.status==='pass'),results,limits:['No network requests, remote caches or credentials; version labels are not authenticated.']};
  }
  return die('Unknown link command');
}
async function policy(root:string,args:string[]):Promise<unknown>{
  const command=args[0]??'list';
  const rules=await getRules(root);
  if(command==='list'){if(args.length>1)return die('policy list');return {rules};}
  if(command==='show'){
    exact(args,2,'policy show <name>');const r=rules.find(r=>r.name===id(args[1]));if(!r)return die('Unknown policy');return r;
  }
  if(command==='add'){
    exact(args,2,'policy add <repository-relative JSON-compatible YAML file>');
    const data=schema(await readData(root,rel(args[1])));
    const additions=uniqueNames(array(data.rules).map(rule));
    if(!additions.length)return die('No policies supplied');
    uniqueNames([...rules,...additions]);
    const path=POLICY_DIR+'/policy-'+randomUUID()+'.yaml';await writeData(root,path,{schema_version:1,rules:additions});return {ok:true,path,rules:additions};
  }
  if(command==='check'||command==='test'){
    let selected=rules, rest=args.slice(1);
    if(command==='test'){
      if(!rest.length)return die('policy test <name> [--file <synthetic fixture>]');
      const name=id(rest[0]);selected=rules.filter(r=>r.name===name);if(!selected.length)return die('Unknown policy');rest=rest.slice(1);
    }
    const files=parseFileSelection(rest);
    if(!selected.length)return {ok:false,checks:[],limits:['No policies defined, so policy coverage is unknown.']};
    const checks=[];for(const r of selected)checks.push(await checkRule(root,r,files));
    return {ok:checks.every(c=>c.severity==='warn'||c.status==='pass'),checks,limits:['Typed local checks only; unknown blocking rules fail closed. No security guarantee, license audit, Git-index or remote scan.']};
  }
  return die('Unknown policy command');
}

export async function workspaceCommand(root:string,args:string[]):Promise<unknown>{
  if(args[0]==='workspace')return workspace(root,args.slice(1));
  if(args[0]==='link')return link(root,args.slice(1));
  if(args[0]==='policy')return policy(root,args.slice(1));
  return die('Expected workspace, link or policy');
}
