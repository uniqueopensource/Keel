import { readData, writeData, readText, listFiles, safePath } from './safeio.ts';
import { safeRecordText, safeRecordDisplay } from './memory.ts';
import { lstat } from 'node:fs/promises';
type Doc = Record<string,unknown>;
const states=new Set(['unknown','planned','in-progress','blocked','review','complete']);
const taskStates=new Set(['todo','doing','done','blocked']);
const obj=(v:unknown):v is Doc=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const usage=(s:string):never=>{throw new Error('Usage: '+s);};
function canonicalId(v:unknown):string{if(typeof v!=='string'||!(/^[a-z0-9][a-z0-9-]{0,63}$/).test(v)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(v))throw new Error('Expected a portable lowercase identifier');return v;}
async function decisionPath(root:string,id:string):Promise<string>{const dir='.keel/decisions';for(const ext of ['yaml','yml']){const rel=`${dir}/${id}.${ext}`;try{const full=await safePath(root,rel);await lstat(full);return rel;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}return `${dir}/${id}.yaml`;}
async function document(root:string,rel:string):Promise<{d:Doc,raw:string}>{const raw=await readText(root,rel);const d=await readData(root,rel);if(!obj(d)||d.schema_version!==1)throw new Error('Keel document schema is invalid or not initialized');return {d,raw};}
async function replace(root:string,rel:string,d:Doc,recordedRaw:string){if(await readText(root,rel)!==recordedRaw)throw new Error('Document changed; review and retry');await writeData(root,rel,d,{overwrite:true});}
function tasks(d:Doc):Doc[]{if(!Array.isArray(d.tasks)||d.tasks.length>1000)throw new Error('Invalid task list');const ids=new Set<string>();for(const t of d.tasks){if(!obj(t)||typeof t.id!=='string'||typeof t.title!=='string'||!taskStates.has(String(t.status))||ids.has(t.id))throw new Error('Invalid or duplicate task');ids.add(t.id);}return d.tasks as Doc[];}
function date(v:string){if(!/^\d{4}-\d\d-\d\d$/.test(v))throw new Error('Expected ISO date YYYY-MM-DD');const d=new Date(v+'T00:00:00Z');if(Number.isNaN(d.valueOf())||d.toISOString().slice(0,10)!==v)throw new Error('Invalid date');return v;}
export async function journalCommand(root:string,args:string[]):Promise<unknown>{
 const [kind,op,...rest]=args;await document(root,'.keel/config.yaml');
 if(kind==='state'){
  const path='.keel/state.yaml',{d,raw}=await document(root,path);
  if(op==='show'&&!rest.length)return {ok:true,state:safeRecordDisplay(d),source:path,untrusted_reference:true};
  if(op==='set'&&rest.length===2){if(!states.has(rest[0]))throw new Error('Unsupported user-reported project state');const summary=safeRecordText(rest[1],'Summary');const next={...d,status:rest[0],summary,reported_at:new Date().toISOString(),provenance:'user-reported',verified:false};await replace(root,path,next,raw);return {ok:true,updated:path,verified:false};}
  return usage('keel state show | state set <unknown|planned|in-progress|blocked|review|complete> <summary>');
 }
 if(kind==='progress'){
  const path='.keel/progress.yaml',{d,raw}=await document(root,path),list=tasks(d);
  if(op==='list'&&!rest.length)return {ok:true,tasks:safeRecordDisplay(list),source:path,untrusted_reference:true};
  if(op==='add'&&rest.length===2){const id=canonicalId(rest[0]),title=safeRecordText(rest[1],'Task title');if(list.some(t=>t.id===id)||list.length>=1000)throw new Error('Task already exists or limit reached');await replace(root,path,{...d,tasks:[...list,{id,title,status:'todo',files:[],decisions:[],provenance:'user-reported',verified:false}]},raw);return {ok:true,updated:path,id,status:'todo'};}
  if((op==='set'||op==='link'||op==='decision')&&rest.length===2){const id=canonicalId(rest[0]);const t=list.find(x=>x.id===id);if(!t)throw new Error('Unknown task');const next={...t};
   if(op==='set'){if(!taskStates.has(rest[1]))throw new Error('Unsupported task status');next.status=rest[1];next.provenance='user-reported';next.verified=false;}
   else{const target=op==='decision'?await decisionPath(root,canonicalId(rest[1])):rest[1];safeRecordText(target,'Path');const full=await safePath(root,target);const st=await lstat(full);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw new Error('Link must name a selected single-link regular file');const key=op==='decision'?'decisions':'files';const val=next[key]??[];if(!Array.isArray(val)||val.length>=100||val.some(x=>typeof x!=='string'))throw new Error('Invalid task link list');if(!val.includes(target))next[key]=[...val,target];}
   await replace(root,path,{...d,tasks:list.map(x=>x===t?next:x)},raw);return {ok:true,updated:path,id,verified:false};
  }
  return usage('keel progress list | add <id> <title> | set <id> <status> | link <id> <path> | decision <id> <decision-id>');
 }
 if(kind==='decision'){
  const dir='.keel/decisions';
  if(op==='add'&&rest.length===5){const id=canonicalId(rest[0]);const existingYml=`${dir}/${id}.yml`;try{await lstat(await safePath(root,existingYml));throw new Error('Decision already exists');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}const rec={schema_version:1,decision:safeRecordText(rest[1],'Decision'),context:safeRecordText(rest[2],'Context'),consequence:safeRecordText(rest[3],'Consequence'),date:date(rest[4]),provenance:'user-reported'};const path=`${dir}/${id}.yaml`;await writeData(root,path,rec);return {ok:true,created:path,verified:false};}
  if(op==='list'&&!rest.length){const paths=(await listFiles(root,dir,1000)).filter(p=>/^\.keel\/decisions\/[^/]+\.ya?ml$/.test(p));return {ok:true,paths,untrusted_reference:true};}
  if(op==='show'&&rest.length===1){const path=await decisionPath(root,canonicalId(rest[0]));return {ok:true,source:path,data:safeRecordDisplay(await readData(root,path)),untrusted_reference:true};}
  return usage('keel decision list | show <id> | add <id> <decision> <context> <consequence> <YYYY-MM-DD>');
 }
 return usage('keel state | progress | decision');
}
