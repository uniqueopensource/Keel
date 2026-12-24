/** Bounded local static observations. No raw source, environment values, or unknown import specifiers leave this module. */
import { lstat } from 'node:fs/promises';
import { posix } from 'node:path';
import { readText, safePath } from './safeio.ts';

type Language = 'Python'|'TypeScript'|'JavaScript'|'Go';
export type LocalModule = {path:string; language:string};
export type LocalEdge = {from:string;to:string;kind:'local-import';generated:true};
export type EnvironmentReference = {name:string;path:string;generated:true};
type Token = {kind:'word'|'literal'|'opaque'|'symbol'|'newline';value:string};
export const SOURCE_BOUNDS={files:500,bytesPerFile:128*1024,totalBytes:8*1024*1024,tokensPerFile:40000,records:1000};
const alphabet=/^[A-Za-z_][A-Za-z0-9_]*$/;
function nameOK(value:string):boolean {
  // Only names from an explicit API lookup; reject likely key-shaped tokens. Never read process.env or .env.
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(value) && !/^(?:AKIA|ASIA)[A-Z0-9]{16}$/.test(value) && !/^GH[PORSU]_[A-Z0-9_]{8,}$/.test(value);
}
function sensitivePath(path:string):boolean {
  return path.split('/').some(p=>p.startsWith('.') || /(?:^|[._-])(?:credentials?|secrets?|passwords?|priv(?:ate)?[_-]?keys?|tokens?|api[_-]?keys?)(?:[._-]|$)/i.test(p));
}
/** Small conservative tokenizer for common statements. Unsupported JS templates/regex cause the whole file to be skipped. */
function tokenize(text:string,language:Language):Token[]|null {
  const python=language==='Python',go=language==='Go',js=!python&&!go;
  const tokens:Token[]=[];
  const add=(kind:Token['kind'],value:string)=>{tokens.push({kind,value});};
  for(let i=0;i<text.length;){
    if(tokens.length>=SOURCE_BOUNDS.tokensPerFile)return null;
    const c=text[i],n=text[i+1];
    if(c==='\r'||c==='\n'){if(c==='\r'&&n==='\n')i++;add('newline','\n');i++;continue;}
    if(/\s/.test(c)){i++;continue;}
    if((python&&c==='#')||(!python&&c==='/'&&n==='/')){while(i<text.length&&!/[\r\n]/.test(text[i]))i++;continue;}
    if(!python&&c==='/'&&n==='*'){const end=text.indexOf('*/',i+2);if(end<0)return null;if(/[\r\n]/.test(text.slice(i,end+2)))add('newline','\n');i=end+2;continue;}
    // Regex, division, interpolated templates and JSX can be lexically ambiguous: do not guess.
    if(js&&(c==='/'||c==='`'||c==='<'))return null;
    if(c==='"'||c==="'"||(go&&c==='`')){
      const raw=go&&c==='`',triple=python&&text.slice(i,i+3)===c.repeat(3);
      const delim=triple?c.repeat(3):c;let j=i+delim.length,plain=!triple&&!raw&&!(go&&c==="'"),closed=false;
      while(j<text.length){
        if(text.slice(j,j+delim.length)===delim){closed=true;break;}
        if(!raw&&text[j]==='\\'){plain=false;j+=2;continue;}
        if(!raw&&!triple&&/[\r\n]/.test(text[j]))return null;
        j++;
      }
      if(!closed)return null;
      const body=plain&&j-i-delim.length<=200?text.slice(i+delim.length,j):'';
      add(plain&&body?'literal':'opaque',body);i=j+delim.length;continue;
    }
    if(/[A-Za-z_$]/.test(c)){
      let j=i+1;while(j<text.length&&/[A-Za-z0-9_$]/.test(text[j]))j++;
      add('word',j-i<=200?text.slice(i,j):'');i=j;continue;
    }
    add('symbol',c);i++;
  }
  return tokens;
}
function normalizedCandidate(from:string,raw:string):string|null{
  if(!/^\.\.?\/[A-Za-z0-9_.@/-]{1,180}$/.test(raw)||raw.includes('//'))return null;
  const p=posix.normalize(posix.join(posix.dirname(from),raw));
  return p==='..'||p.startsWith('../')||p.startsWith('/')||sensitivePath(p)?null:p;
}
function resolveJS(from:string,raw:string,files:Set<string>):string|null {
  const p=normalizedCandidate(from,raw);if(!p)return null;
  const ext=posix.extname(p);
  const candidates=ext?[p]:[p,...['.ts','.tsx','.js','.jsx','.mts','.cts','.mjs','.cjs'].map(e=>p+e),...['.ts','.tsx','.js','.jsx','.mts','.cts','.mjs','.cjs'].map(e=>p+'/index'+e)];
  const matches=candidates.filter(v=>files.has(v));return matches.length===1?matches[0]:null;
}
function resolvePython(from:string,imported:string,files:Set<string>):string|null {
  if(!/^\.*[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(imported))return null;
  const dots=imported.match(/^\.*/)?.[0].length??0;
  let roots:string[]=[];
  if(dots){let base=posix.dirname(from);for(let i=1;i<dots;i++){if(base==='.')return null;base=posix.dirname(base);}roots=[base];}
  else roots=['.','src'];
  const relative=imported.slice(dots).replace(/\./g,'/');
  const matches=[...new Set(roots.flatMap(r=>{const p=posix.normalize(posix.join(r,relative));return [`${p}.py`,`${p}/__init__.py`];}).filter(v=>files.has(v)&&!sensitivePath(v)))];
  return matches.length===1?matches[0]:null;
}
function tokenIs(t:Token|undefined,v:string):boolean{return !!t&&(t.kind==='word'||t.kind==='symbol')&&t.value===v;}
function compact(tokens:Token[]):Token[]{return tokens.filter(t=>t.kind!=='newline');}
function envNames(tokens:Token[],lang:Language):string[]{
  const t=compact(tokens),names=new Set<string>();
  function seq(i:number,values:string[]){return values.every((v,j)=>tokenIs(t[i+j],v));}
  function literal(i:number){return t[i]?.kind==='literal'?t[i].value:null;}
  const add=(v:string|null|undefined)=>{if(v&&nameOK(v))names.add(v);};
  for(let i=0;i<t.length;i++){
    if(i>0&&tokenIs(t[i-1],'.'))continue; // no arbitrary member chain
    if(lang==='JavaScript'||lang==='TypeScript'){
      if(seq(i,['process','.','env','.'])&&t[i+4]?.kind==='word')add(t[i+4].value);
      if(seq(i,['process','.','env','['])&&tokenIs(t[i+5],']'))add(literal(i+4));
    }else if(lang==='Python'){
      if(seq(i,['os','.','getenv','('])&&(tokenIs(t[i+5],')')||tokenIs(t[i+5],',')))add(literal(i+4));
      if(seq(i,['os','.','environ','['])&&tokenIs(t[i+5],']'))add(literal(i+4));
      if(seq(i,['os','.','environ','.','get','('])&&(tokenIs(t[i+7],')')||tokenIs(t[i+7],',')))add(literal(i+6));
    }else if(lang==='Go'&&(seq(i,['os','.','Getenv','('])||seq(i,['os','.','LookupEnv','(']))&&tokenIs(t[i+5],')'))add(literal(i+4));
  }
  return [...names].sort();
}
function jsImports(tokens:Token[]):string[]{
  const out:string[]=[];let statementStart=true;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t.kind==='newline'||tokenIs(t,';')){statementStart=true;continue;}
    if(statementStart&&(tokenIs(t,'import')||tokenIs(t,'export'))){
      if(tokenIs(t,'import')&&tokens[i+1]?.kind==='literal')out.push(tokens[i+1].value);
      else if(!(tokenIs(tokens[i+1],'(')||tokenIs(tokens[i+1],'.'))){
        // End-of-line declaration only; do not infer arbitrary dynamic or multi-line forms.
        for(let j=i+1;j<tokens.length&&tokens[j].kind!=='newline'&&!tokenIs(tokens[j],';')&&j-i<60;j++){
          if(tokenIs(tokens[j],'from')&&tokens[j+1]?.kind==='literal'){out.push(tokens[j+1].value);break;}
        }
      }
    }
    statementStart=false;
  }
  return out;
}
function pyImports(tokens:Token[]):string[]{
  const out:string[]=[];let lines:Token[][]=[[]];for(const t of tokens){if(t.kind==='newline')lines.push([]);else lines.at(-1)!.push(t);}
  for(const line of lines){
    const lead=line[0];if(!(tokenIs(lead,'import')||tokenIs(lead,'from')))continue;
    let spelling='';for(let i=1;i<line.length&&i<30;i++){
      const t=line[i];if(tokenIs(t,'as')||tokenIs(t,',')){if(tokenIs(lead,'import')&&spelling)out.push(spelling);break;}
      if(tokenIs(t,'import')){if(tokenIs(lead,'from')&&spelling)out.push(spelling);break;}
      if(tokenIs(t,'.')||t.kind==='word'&&alphabet.test(t.value)){spelling+=t.value;if(i===line.length-1&&tokenIs(lead,'import'))out.push(spelling);}else break;
    }
  }return out;
}
function goImports(tokens:Token[]):string[]{
  const out:string[]=[];let inGroup=false,start=true;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];if(t.kind==='newline'){start=true;continue;}
    if(inGroup){if(tokenIs(t,')'))inGroup=false;else if(t.kind==='literal')out.push(t.value);continue;}
    if(start&&tokenIs(t,'import')){
      if(tokenIs(tokens[i+1],'('))inGroup=true;
      else if(tokens[i+1]?.kind==='literal')out.push(tokens[i+1].value);
      else if((tokens[i+1]?.kind==='word'||tokenIs(tokens[i+1],'.'))&&tokens[i+2]?.kind==='literal')out.push(tokens[i+2].value);
    }start=false;
  }return out;
}
function resolveGo(raw:string,moduleName:string|null,files:Set<string>):string|null{
  if(!moduleName||!raw.startsWith(`${moduleName}/`)||!/^[A-Za-z0-9_.\/-]{1,180}$/.test(raw)||raw.includes('//'))return null;
  const p=raw.slice(moduleName.length+1);if(p.split('/').some(x=>x==='.'||x==='..'||!x)||sensitivePath(p))return null;
  const matches=[...files].filter(v=>posix.dirname(v)===p&&v.endsWith('.go')&&!v.endsWith('_test.go'));
  return matches.length===1?matches[0]:null;
}
export async function observeLocalMetadata(root:string,modules:LocalModule[],goModule:string|null){
  const edges:LocalEdge[]=[],environment:EnvironmentReference[]=[];
  const fileByLanguage=(language:string)=>new Set(modules.filter(m=>m.language===language&&!sensitivePath(m.path)).map(m=>m.path));
  const jsFiles=new Set([...fileByLanguage('JavaScript'),...fileByLanguage('TypeScript')]);
  const pythonFiles=fileByLanguage('Python'),goFiles=fileByLanguage('Go');
  let inspected=0,skipped=0,totalBytes=0,attempted=0;
  for(const m of modules){
    if(sensitivePath(m.path)||attempted>=SOURCE_BOUNDS.files||totalBytes>=SOURCE_BOUNDS.totalBytes||edges.length+environment.length>=SOURCE_BOUNDS.records){skipped++;continue;}
    if(!['JavaScript','TypeScript','Python','Go'].includes(m.language)){skipped++;continue;}
    attempted++;
    try{
      const info=await lstat(await safePath(root,m.path));
      if(!info.isFile()||info.isSymbolicLink()||info.size>SOURCE_BOUNDS.bytesPerFile||totalBytes+info.size>SOURCE_BOUNDS.totalBytes){skipped++;continue;}
      const source=await readText(root,m.path),actualBytes=Buffer.byteLength(source);
      if(actualBytes>SOURCE_BOUNDS.bytesPerFile||totalBytes+actualBytes>SOURCE_BOUNDS.totalBytes){skipped++;continue;}
      totalBytes+=actualBytes;const lang=m.language as Language,tokens=tokenize(source,lang);
      if(!tokens){skipped++;continue;}
      inspected++;
      const names=envNames(tokens,lang);
      const imports=lang==='Python'?pyImports(tokens):lang==='Go'?goImports(tokens):jsImports(tokens);
      const targets=[...new Set(imports.map(raw=>lang==='Python'?resolvePython(m.path,raw,pythonFiles):lang==='Go'?resolveGo(raw,goModule,goFiles):resolveJS(m.path,raw,jsFiles)).filter((v):v is string=>!!v&&v!==m.path))].sort();
      if(edges.length+environment.length+targets.length+names.length>SOURCE_BOUNDS.records){skipped++;inspected--;continue;}
      for(const to of targets)edges.push({from:m.path,to,kind:'local-import',generated:true});
      for(const name of names)environment.push({name,path:m.path,generated:true});
    }catch(_){skipped++;}
  }
  return {edges,environment,coverage:{inspected,skipped,kind:'bounded-lexical-local-reference-v1' as const,unknown:true}};
}
