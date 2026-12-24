import { readFile, readdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { safePath, writeData, readData, writeText, readText, listFiles } from './safeio.ts';

type Starter = {id:string; version:number; title:string; summary:string; status:string; stack:string[]; checks:string[]; files:Record<string,string>};
type Playbook = {schema_version:1; name:string; description:string; trigger:string; steps:string[]; checks:string[]; files:string[]; handoff:string[]; kind:'review-checklist'};
type Catalog = {schema_version:1; templates:Starter[]; playbooks:Playbook[]};
const MAX_TEXT = 1500;
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const missing = (error:unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT';

function identifier(value:unknown):string {
    if (typeof value !== 'string' || value.length > 64 || !NAME.test(value)) throw new Error('Invalid catalog name');
    return value;
}
function object(value:unknown):value is Record<string,unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function noCredentialLiteral(value:string):void {
    // Reject common explicit credential literals. This is not a complete secrets detector.
    if (/-----BEGIN (?:[A-Z ]*PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----|\b(?:api[_-]?key|access[_-]?token|secret|password)\s*[:=]\s*["']?[^\s"']{8,}/i.test(value)) {
        throw new Error('Credential-like literal rejected; use a non-sensitive reference');
    }
}
function textField(value:unknown):string {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > MAX_TEXT || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) throw new Error('Invalid checklist text');
    noCredentialLiteral(value);
    return value;
}
function textList(value:unknown, limit=50):string[] {
    if (!Array.isArray(value) || value.length > limit) throw new Error('Invalid checklist array');
    return value.map(textField);
}
function playbook(value:unknown):Playbook {
    if (!object(value)) throw new Error('Invalid checklist');
    const fields = new Set(['schema_version','name','description','trigger','steps','checks','files','handoff','kind']);
    if (Object.keys(value).some((key)=>!fields.has(key)) || value.schema_version !== 1 || value.kind !== 'review-checklist') {
        throw new Error('Playbooks must be schema-version-1 review checklists; executable fields prohibited');
    }
    const files = textList(value.files);
    for (const field of files) {
        // These are display-only repo-relative patterns, not file selectors.
        if (/^(?:[./\\]|[A-Za-z]:)|\\|\0|(?:^|\/)\.\.(?:\/|$)/.test(field)) throw new Error('Invalid display-only file pattern');
    }
    const steps=textList(value.steps);
    if (steps.length===0) throw new Error('A checklist must have at least one step');
    return {schema_version:1,name:identifier(value.name),description:textField(value.description),trigger:textField(value.trigger),steps,checks:textList(value.checks),files,handoff:textList(value.handoff),kind:'review-checklist'};
}

async function catalog():Promise<Catalog> {
    // This file is package-owned, not fetched from a repository or network.
    const raw=await readFile(new URL('../templates/catalog.json',import.meta.url),'utf8');
    if (Buffer.byteLength(raw)>1024*1024) throw new Error('Catalog exceeds size limit');
    const parsed:unknown=JSON.parse(raw);
    if (!object(parsed)||parsed.schema_version!==1||!Array.isArray(parsed.templates)||!Array.isArray(parsed.playbooks)||parsed.templates.length!==10||parsed.playbooks.length>50) throw new Error('Invalid bundled catalog');
    const starters=parsed.templates.map((entry:unknown):Starter=>{
        if(!object(entry)||entry.version!==1||!object(entry.files))throw new Error('Invalid bundled starter');
        const entries=Object.entries(entry.files);
        if(entries.length===0||entries.length>50)throw new Error('Invalid starter file count');
        for(const [path,content] of entries){
            if(path.startsWith('.keel/')||path.startsWith('.git/')||path.includes('\\')||path.startsWith('/')||path.split('/').some(p=>!p||p==='.'||p==='..')||typeof content!=='string'||Buffer.byteLength(content)>65536)throw new Error('Invalid starter path or content');
        }
        return {id:identifier(entry.id),version:1,title:textField(entry.title),summary:textField(entry.summary),status:textField(entry.status),stack:textList(entry.stack),checks:textList(entry.checks),files:entry.files as Record<string,string>};
    });
    const playbooks=parsed.playbooks.map(playbook);
    if(new Set(starters.map(x=>x.id)).size!==starters.length||new Set(playbooks.map(x=>x.name)).size!==playbooks.length)throw new Error('Duplicate catalog entry');
    return {schema_version:1,templates:starters,playbooks};
}
function starterSummary(starter:Starter) {
    const {files,...metadata}=starter;
    return {...metadata,files:Object.keys(files).sort(),qualification:'unqualified until actual target tests pass'};
}
function selectTemplate(c:Catalog,name:unknown):Starter {
    const id=identifier(name);
    const found=c.templates.find(t=>t.id===id);
    if (!found) throw new Error('Unknown bundled template');
    return found;
}
function exact(args:string[],count:number):void {
    if(args.length!==count) throw new Error('Invalid command arguments; see --help');
}
function filterQuery(query:string):string {
    if(!query||query.length>100||/[\u0000-\u001F]/.test(query))throw new Error('Invalid search text');
    return query.toLowerCase();
}
const checksum=(value:string)=>createHash('sha256').update(value,'utf8').digest('hex');

async function emptyRoot(root:string):Promise<void> {
    const dir=await safePath(root,'.');
    const entries=await readdir(dir,{withFileTypes:true});
    if(entries.some(entry=>entry.name!=='.git'||!entry.isDirectory()||entry.isSymbolicLink()))throw new Error('Template initialization requires an empty selected directory (an ordinary .git directory is allowed)');
}
async function initialized(root:string):Promise<void> {
    const d=await safePath(root,'.keel');
    const st=await lstat(d);
    if(!st.isDirectory()||st.isSymbolicLink())throw new Error('Initialize .keel before saving checklists');
}
async function generate(root:string,starter:Starter):Promise<unknown> {
    await emptyRoot(root);
    const files=Object.entries(starter.files).sort(([a],[b])=>a.localeCompare(b,'en'));
    // Preflight every packaged destination; exclusive writes protect existing files.
    for(const [path] of files)await safePath(root,path);
    for(const [path,body] of files)await writeText(root,path,body);
    const {coreCommand}=await import('./core.ts');
    const init=await coreCommand(root,['init']);
    if(object(init)&&init.ok===false)throw new Error('Starter files written, but Keel initialization failed; review the selected directory');
    const fingerprints=files.map(([path,body])=>({path,sha256:checksum(body)}));
    await writeData(root,'.keel/template.yaml',{schema_version:1,template:starter.id,version:String(starter.version),source:'builtin-local',status:starter.status,overrides:[],files:fingerprints,qualification:'scaffold, actual target validation required'},{overwrite:true});
    return {ok:true,action:'template-initialized',template:starterSummary(starter),createdFiles:files.map(([path])=>path),keel:init,executed:false,installed:false,network:false};
}
async function templateDiff(root:string,c:Catalog) {
    const meta=await readData(root,'.keel/template.yaml');
    if(!object(meta)||meta.schema_version!==1||typeof meta.template!=='string'||meta.source!=='builtin-local')throw new Error('No bundled starter provenance recorded');
    const starter=selectTemplate(c,meta.template);
    const changes=[];
    for(const [path,body] of Object.entries(starter.files)){
        try{
            const actual=await readText(root,path);
            const current=checksum(actual), bundled=checksum(body);
            if(current!==bundled)changes.push({path,state:'different',current_sha256:current,bundled_sha256:bundled});
        }catch(e){
            if(!missing(e))throw e;
            changes.push({path,state:'missing',bundled_sha256:checksum(body)});
        }
    }
    return {ok:true,template:starter.id,recorded_version:meta.version,bundled_version:String(starter.version),changes,applied:false,note:'Preview only; manually review and merge. No files overwritten.'};
}
type Listed = Playbook & {source:'bundled'|'project'};
async function projectPlaybooks(root:string):Promise<Listed[]> {
    let paths:string[];
    try{paths=await listFiles(root,'.keel/playbooks',1000);}catch(e){if(missing(e))return [];throw e;}
    const out:Listed[]=[];
    for(const rel of paths.sort()){
        const match=/^\.keel\/playbooks\/([a-z][a-z0-9-]*)\.yaml$/.exec(rel);
        if(!match)continue;
        const content=playbook(await readData(root,rel));
        if(content.name!==match[1])throw new Error('Project checklist name must match its filename');
        out.push({...content,source:'project'});
    }
    return out;
}
function entries(c:Catalog){
    return [
        ...c.templates.map(t=>({name:'keel-template-'+t.id,type:'template',description:t.summary,source:'bundled',status:t.status})),
        ...c.playbooks.map(p=>({name:'keel-playbook-'+p.name,type:'playbook',description:p.description,source:'bundled',status:'review-checklist'}))
    ];
}

export async function templateCommand(root:string,args:string[]):Promise<unknown> {
    const c=await catalog();
    const [group,action,name]=args;
    if(group==='init'){
        if(!(args.length===3||args.length===4&&args[3]==='--yes')||action!=='--template')throw new Error('Usage: init --template NAME [--yes]');
        return generate(root,selectTemplate(c,name));
    }
    if(group==='template'){
        if(action==='list'){exact(args,2);return {templates:c.templates.map(starterSummary),source:'bundled'};}
        if(action==='show'){exact(args,3);return starterSummary(selectTemplate(c,name));}
        if(action==='search'){
            exact(args,3);
            const q=filterQuery(name);
            return {matches:c.templates.filter(t=>[t.id,t.title,t.summary,...t.stack].join(' ').toLowerCase().includes(q)).map(starterSummary)};
        }
        if(action==='diff'||action==='update'){exact(args,2);return templateDiff(root,c);}
        if(action==='add'||action==='publish')return {ok:false,error:'Remote template import and publishing are not available. Use reviewed local bundled starters.'};
    }
    if(group==='playbook'){
        if(action==='new'){
            exact(args,3);await initialized(root);
            const id=identifier(name);
            const entry:Playbook={schema_version:1,name:id,description:'Review this proposed project workflow',trigger:'Explicit authorized operator request',steps:['Describe and review the intended work.'],checks:['Record actual results after review.'],files:[],handoff:['Record decisions and unresolved items.'],kind:'review-checklist'};
            await writeData(root,`.keel/playbooks/${id}.yaml`,entry);
            return {ok:true,created:`.keel/playbooks/${id}.yaml`,executed:false};
        }
        if(action==='add'){
            exact(args,3);await initialized(root);
            if(!/\.(?:json|yaml)$/i.test(name)||name.startsWith('.git'))throw new Error('Select an explicit local JSON-compatible YAML checklist file');
            const entry=playbook(await readData(root,name));
            await writeData(root,`.keel/playbooks/${entry.name}.yaml`,entry);
            return {ok:true,created:`.keel/playbooks/${entry.name}.yaml`,executed:false};
        }
        if(action==='publish')return {ok:false,error:'External checklist publishing is not available.'};
        const local=await projectPlaybooks(root);
        const byName=new Map<string,Listed>(c.playbooks.map(p=>[p.name,{...p,source:'bundled'}]));
        for(const p of local)byName.set(p.name,p);
        const all=[...byName.values()].sort((a,b)=>a.name.localeCompare(b.name,'en'));
        if(action==='list'){exact(args,2);return {playbooks:all.map(({name,description,source})=>({name,description,source}))};}
        if(action==='search'){
            exact(args,3);const q=filterQuery(name);
            return {matches:all.filter(p=>[p.name,p.description].join(' ').toLowerCase().includes(q)).map(({name,description,source})=>({name,description,source}))};
        }
        if(action==='show'||action==='run'){
            exact(args,3);const selected=byName.get(identifier(name));
            if(!selected)throw new Error('Unknown review checklist');
            return {ok:true,playbook:selected,executed:false,review_required:true,note:'Checklist only. Keel does not execute steps, run commands or change external systems.'};
        }
    }
    if(group==='hub'){
        if(action==='list'){exact(args,2);return {entries:entries(c),source:'bundled-local',network:false};}
        if(action==='search'){exact(args,3);const q=filterQuery(name);return {matches:entries(c).filter(e=>[e.name,e.description,e.type].join(' ').toLowerCase().includes(q)),source:'bundled-local',network:false};}
        if(action==='install'){
            exact(args,3);
            const selected=entries(c).find(e=>e.name===name);
            if(!selected)return {ok:false,error:'Only exact bundled catalog entries can be added locally; no external downloads.'};
            if(selected.type==='template')return generate(root,selectTemplate(c,name.slice('keel-template-'.length)));
            await initialized(root);
            const item=c.playbooks.find(p=>'keel-playbook-'+p.name===name);
            if(!item)throw new Error('Bundled entry unavailable');
            const path=`.keel/playbooks/${item.name}.yaml`;
            await writeData(root,path,playbook(item));
            return {ok:true,created:path,network:false,executed:false,source:'bundled-local'};
        }
        if(action==='publish')return {ok:false,error:'External catalog publishing is not available.'};
    }
    throw new Error('Unknown catalog command; see --help');
}
