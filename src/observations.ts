/** Bounded local static observations. No raw source, environment values, or unknown import specifiers leave this module. */
import { lstat } from 'node:fs/promises';
import { posix } from 'node:path';
import { readText, safePath } from './safeio.ts';
import { tsconfigAliases } from './tsconfig.ts';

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
const beforeValue=new Set(['await','case','default','delete','do','else','extends','in','instanceof','new','of','return','throw','typeof','void','yield']);
/**
 * Small conservative tokenizer for common statements. A file that it cannot read to the end is skipped as a whole.
 * In JavaScript, what comes before a slash or "<" tells a division or comparison from a regex or JSX, so `ended` notes
 * whether a value has just ended. `open` holds the brackets, templates, JSX tags and JSX children around the position.
 */
function tokenize(text:string,language:Language,jsx=false):Token[]|null {
  const python=language==='Python',go=language==='Go',js=!python&&!go;
  const tokens:Token[]=[];
  const open:{kind:'('|'['|'{'|'`'|'tag'|'children';value:boolean}[]=[];
  let ended=false,last:Token|undefined;
  const add=(kind:Token['kind'],value:string)=>{
    const t={kind,value};tokens.push(t);if(kind==='newline')return;
    ended=kind==='word'?!beforeValue.has(value)||tokenIs(last,'.'):kind!=='symbol'||/[\p{L}\p{N}.]/u.test(value);
    last=t;
  };
  // Read template text up to its end, or to a "${" whose code is read like any other.
  const template=(from:number)=>{
    for(let j=from;j<text.length;j++){
      if(text[j]==='\\')j++;
      else if(text[j]==='`'){add('opaque','');return j+1;}
      else if(text[j]==='$'&&text[j+1]==='{'){add('opaque','');ended=false;open.push({kind:'`',value:true});return j+2;}
    }
    return -1;
  };
  for(let i=js&&text.startsWith('#!')?text.search(/[\r\n]|$/):0;i<text.length;){
    if(i<0||tokens.length>=SOURCE_BOUNDS.tokensPerFile)return null;
    const c=text[i],n=text[i+1],inside=open.at(-1)?.kind;
    if(inside==='children'){
      if(c==='<'&&n==='/'){const end=text.indexOf('>',i);if(end<0)return null;open.pop();add('opaque','');i=end+1;continue;}
      if(c==='<')open.push({kind:'tag',value:true});
      if(c==='{'){open.push({kind:'{',value:true});ended=false;}
      i++;continue;
    }
    if(c==='\r'||c==='\n'){if(c==='\r'&&n==='\n')i++;add('newline','\n');i++;continue;}
    if(/\s/.test(c)){i++;continue;}
    if((python&&c==='#')||(!python&&c==='/'&&n==='/')){while(i<text.length&&!/[\r\n]/.test(text[i]))i++;continue;}
    if(!python&&c==='/'&&n==='*'){const end=text.indexOf('*/',i+2);if(end<0)return null;if(/[\r\n]/.test(text.slice(i,end+2)))add('newline','\n');i=end+2;continue;}
    if(inside==='tag'){
      if(c==='<')return null;
      if(c==='"'||c==="'"){const end=text.indexOf(c,i+1);if(end<0)return null;i=end+1;continue;}
      if(c==='{'){open.push({kind:'{',value:true});ended=false;}
      if(c==='>')open[open.length-1]={kind:'children',value:true};
      if(c==='/'&&n==='>'){open.pop();add('opaque','');i++;}
      i++;continue;
    }
    if(js&&c==='`'){i=template(i+1);continue;}
    if(js&&c==='/'&&!ended){
      const regex=/\/(?:[^\\/[\r\n]|\\.|\[(?:[^\]\\\r\n]|\\.)*\])+\/[A-Za-z]*/y;regex.lastIndex=i;
      if(!regex.test(text))return null;
      add('opaque','');i=regex.lastIndex;continue;
    }
    // In a .tsx file "<T," and "<T extends" start the type parameters of a function.
    if(jsx&&c==='<'&&!ended&&/^<[A-Za-z_$>]/.test(text.slice(i,i+2))&&!/^<(?:const\s+)?[\w$]+\s*(?:,|extends\s)/.test(text.slice(i,i+200))){
      add('opaque','');open.push({kind:'tag',value:true});i++;continue;
    }
    if(js&&/[([{]/.test(c)){
      // A regex can follow the condition of a statement or a block, and a division any other pair.
      const condition=last?.kind==='word'&&/^(?:if|while|for|with)$/.test(last.value)&&!tokenIs(tokens.at(-2),'.');
      const block=ended||!last||/^(?:[;{})]|do|else)$/.test(last.value)||text.slice(0,i).trimEnd().endsWith('=>');
      const value=c==='('?!condition:c==='['||!block;
      add('symbol',c);open.push({kind:c as '('|'['|'{',value});i++;continue;
    }
    if(js&&/[)\]}]/.test(c)){
      const pair=open.pop();
      if(!pair||(pair.kind==='`'?'}':{'(':')','[':']','{':'}'}[pair.kind as '('|'['|'{'])!==c)return null;
      if(pair.kind==='`'){i=template(i+1);continue;}
      add('symbol',c);ended=pair.value;i++;continue;
    }
    // "x++ / y" and "x! / y" divide.
    if(js&&((/[+-]/.test(c)&&c===text[i-1])||(c==='!'&&ended&&tokens.at(-1)===last))){add('symbol',c);ended=true;i++;continue;}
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
  return open.length?null:tokens;
}
const jsExtensions=['.ts','.tsx','.js','.jsx','.mts','.cts','.mjs','.cjs'];
function resolveJS(from:string,raw:string,files:Set<string>,inventory:Set<string>):string|null {
  if(!/^\.\.?(?:\/[A-Za-z0-9_.@()[\]/-]{0,180})?$/.test(raw)||raw.includes('//'))return null;
  // A trailing slash, "." or ".." names a directory, even if a sibling file has the same name.
  const directoryOnly=raw.endsWith('/')||/(?:^|\/)\.\.?$/.test(raw);
  const p=posix.join(posix.dirname(from),raw,directoryOnly?'index':'');
  if(p==='..'||p.startsWith('../')||p.startsWith('/')||sensitivePath(p))return null;
  // Only a literal target can shadow a module. A directory's inferred index is never literal.
  if(!directoryOnly&&inventory.has(p))return files.has(p)?p:'';
  const ext=posix.extname(p);
  if(jsExtensions.includes(ext.toLowerCase())){
    // Explicit emitted-JavaScript imports may refer to a unique TypeScript source.
    const sources=ext==='.js'?['.ts','.tsx']:ext==='.mjs'?['.mts']:ext==='.cjs'?['.cts']:[];
    const matches=sources.map(e=>p.slice(0,-ext.length)+e).filter(v=>files.has(v));
    return matches.length===1?matches[0]:matches.length?'':null;
  }
  const bases=directoryOnly?[p]:[p,p+'/index'];
  const candidates=bases.flatMap(base=>jsExtensions.map(e=>base+e));
  // Ambiguous matches also stop alias fallback without recording an edge.
  const matches=candidates.filter(v=>files.has(v));return matches.length===1?matches[0]:matches.length?'':null;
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
  // "from os import getenv" binds the reader to the bare name, so a bare call reads the
  // environment too. Without that import the name means something else and is left alone.
  const bareGetenv=lang==='Python'&&t.some((_,i)=>seq(i,['from','os','import','getenv']));
  for(let i=0;i<t.length;i++){
    if(i>0&&tokenIs(t[i-1],'.'))continue; // no arbitrary member chain
    if(lang==='JavaScript'||lang==='TypeScript'){
      if(seq(i,['process','.','env','.'])&&t[i+4]?.kind==='word')add(t[i+4].value);
      if(seq(i,['process','.','env','['])&&tokenIs(t[i+5],']'))add(literal(i+4));
      // Vite and friends expose their variables this way, not through process.env.
      if(seq(i,['import','.','meta','.','env','.'])&&t[i+6]?.kind==='word')add(t[i+6].value);
      if(seq(i,['import','.','meta','.','env','['])&&tokenIs(t[i+7],']'))add(literal(i+6));
    }else if(lang==='Python'){
      if(seq(i,['os','.','getenv','('])&&(tokenIs(t[i+5],')')||tokenIs(t[i+5],',')))add(literal(i+4));
      if(bareGetenv&&seq(i,['getenv','('])&&(tokenIs(t[i+3],')')||tokenIs(t[i+3],',')))add(literal(i+2));
      if(seq(i,['os','.','environ','['])&&tokenIs(t[i+5],']'))add(literal(i+4));
      if(seq(i,['os','.','environ','.','get','('])&&(tokenIs(t[i+7],')')||tokenIs(t[i+7],',')))add(literal(i+6));
    }else if(lang==='Go'&&(seq(i,['os','.','Getenv','('])||seq(i,['os','.','LookupEnv','(']))&&tokenIs(t[i+5],')'))add(literal(i+4));
  }
  return [...names].sort();
}
// Follow only static import/export declaration shapes, counting newlines in the existing lookahead bound.
function jsImportSpecifier(tokens:Token[],start:number):{value:string;end:number}|null{
  const importing=tokenIs(tokens[start],'import');
  let i=start+1;
  const peek=()=>{while(i-start<=60&&tokens[i]?.kind==='newline')i++;return i-start<=60?tokens[i]:undefined;};
  const take=(v:string)=>{if(!tokenIs(peek(),v))return false;i++;return true;};
  const name=()=>{if(peek()?.kind!=='word')return false;i++;return true;};
  const literal=()=>{const t=peek();return t?.kind==='literal'?{value:t.value,end:i}:null;};
  if(importing&&peek()?.kind==='literal')return literal();
  if(tokenIs(peek(),'type')){
    const before=i;i++;
    // "type" can also be the name of a default import.
    if(importing&&(tokenIs(peek(),'from')||tokenIs(peek(),',')))i=before;
  }
  if(importing&&peek()?.kind==='word'){
    if(!name())return null;
    if(!take(','))return take('from')?literal():null;
  }
  if(take('*')){
    if(take('as')){if(!name())return null;}
    else if(importing)return null;
  }else if(take('{')){
    while(!take('}')){
      const t=peek();
      if(t?.kind!=='word'&&t?.kind!=='literal')return null;
      i++;
      // Type-only named bindings have an optional "type" prefix.
      if(tokenIs(t,'type')&&peek()?.kind==='word'&&!tokenIs(peek(),'as'))i++;
      if(take('as')){if(!importing&&peek()?.kind==='literal')i++;else if(!name())return null;}
      if(take('}'))break;
      if(!take(','))return null;
    }
  }else return null;
  return take('from')?literal():null;
}
// Follow only a bare require with one plain string argument (and an optional trailing comma).
// As for import/export, keep the lookahead bounded even across comments and newlines.
function jsRequireSpecifier(tokens:Token[],start:number):string|null{
  let i=start+1;
  const peek=()=>{while(i-start<=60&&tokens[i]?.kind==='newline')i++;return i-start<=60?tokens[i]:undefined;};
  if(!tokenIs(peek(),'('))return null;
  i++;
  const arg=peek();
  if(arg?.kind!=='literal')return null;
  i++;
  if(tokenIs(peek(),','))i++;
  return tokenIs(peek(),')')?arg.value:null;
}
function jsImports(tokens:Token[]):string[]{
  const out:string[]=[];let statementStart=true;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t.kind==='newline'||tokenIs(t,';')){statementStart=true;continue;}
    if(statementStart&&(tokenIs(t,'import')||tokenIs(t,'export'))){
      const specifier=jsImportSpecifier(tokens,i);
      if(specifier){out.push(specifier.value);i=specifier.end;}
    }
    statementStart=false;
  }
  let previous:Token|undefined,dots=0;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t.kind==='newline')continue;
    // One dot is a member call, three are a spread: ...require('./first')
    if(tokenIs(t,'require')&&(dots===0||dots===3)&&!tokenIs(previous,'#')&&!tokenIs(previous,'new')){
      const specifier=jsRequireSpecifier(tokens,i);
      if(specifier)out.push(specifier);
    }
    dots=tokenIs(t,'.')?dots+1:0;
    previous=t;
  }
  return out;
}
function pyImports(tokens:Token[]):string[]{
  const out:string[]=[];let lines:Token[][]=[[]];for(const t of tokens){if(t.kind==='newline')lines.push([]);else lines.at(-1)!.push(t);}
  for(const line of lines){
    const lead=line[0];if(!(tokenIs(lead,'import')||tokenIs(lead,'from')))continue;
    const end=Math.min(line.length,30);
    let i=1,prefix='';
    const at=(value:string)=>i<end&&tokenIs(line[i],value);
    const name=()=>i<end&&line[i].kind==='word'&&alphabet.test(line[i].value);
    const dottedName=()=>{
      if(!name())return '';
      let spelling=line[i++].value;
      while(at('.')){
        i++;if(!name())return '';
        spelling+='.'+line[i++].value;
      }
      return spelling;
    };
    if(tokenIs(lead,'from')){
      // Keep the module itself and try each imported name beneath it.
      // A dots-only prefix already ends with the separator, as in "from . import b".
      while(at('.')){prefix+='.';i++;}
      if(!at('import')){
        const parent=dottedName();
        if(!parent||!at('import'))continue;
        prefix+=parent;out.push(prefix);prefix+='.';
      }
      if(!prefix)continue;
      i++;
    }
    // Both forms allow aliases. Only a direct import can have dotted list entries.
    const grouped=prefix!==''&&at('(');
    if(grouped)i++;
    while(name()){
      const spelling=prefix?prefix+line[i++].value:dottedName();
      if(!spelling)break;
      if(at('as')){i++;if(!name())break;i++;}
      if((!grouped&&i===line.length)||at(grouped?')':';')){out.push(spelling);break;}
      if(!at(','))break;
      out.push(spelling);i++;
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
function resolveGo(imports:string[],moduleName:string|null,files:Set<string>):string[]{
  if(!moduleName)return [];
  const directories=new Set<string>();
  for(const raw of imports){
    if(!raw.startsWith(moduleName+'/')||!/^[A-Za-z0-9_.\/-]{1,180}$/.test(raw)||raw.includes('//'))continue;
    const p=raw.slice(moduleName.length+1);
    if(p.split('/').some(x=>x==='.'||x==='..'||!x)||sensitivePath(p))continue;
    directories.add(p);
  }
  if(!directories.size)return [];
  // Package imports identify directories. Keep graph endpoints in the file inventory.
  return [...files].filter(v=>v.endsWith('.go')&&!v.endsWith('_test.go')&&directories.has(posix.dirname(v)));
}
export async function observeLocalMetadata(root:string,modules:LocalModule[],goModule:string|null,inventory:string[],leftOutByName=0){
  const edges:LocalEdge[]=[],environment:EnvironmentReference[]=[];
  const fileByLanguage=(language:string)=>new Set(modules.filter(m=>m.language===language&&!sensitivePath(m.path)).map(m=>m.path));
  const jsFiles=new Set([...fileByLanguage('JavaScript'),...fileByLanguage('TypeScript')]);
  const pythonFiles=fileByLanguage('Python'),goFiles=fileByLanguage('Go');
  let inspected=0,skipped=leftOutByName,totalBytes=0,attempted=0;
  const allFiles=new Set(inventory);
  const aliases=tsconfigAliases(allFiles,async path=>{
    try{
      const text=await readText(root,path),bytes=Buffer.byteLength(text);
      if(bytes>SOURCE_BOUNDS.bytesPerFile||totalBytes+bytes>SOURCE_BOUNDS.totalBytes)return null;
      totalBytes+=bytes;return text;
    }catch(_){return null;}
  });
  const resolveImport=async(from:string,raw:string)=>{
    const alias=await aliases(from,raw);
    if(!alias)return resolveJS(from,raw,jsFiles,allFiles);
    for(const target of alias.targets){
      const found=resolveJS(posix.join(alias.base,'_'),'./'+target,jsFiles,allFiles);
      if(found!==null)return found;
    }
    return null;
  };
  for(const m of modules){
    if(sensitivePath(m.path)||attempted>=SOURCE_BOUNDS.files||totalBytes>=SOURCE_BOUNDS.totalBytes||edges.length+environment.length>=SOURCE_BOUNDS.records){skipped++;continue;}
    if(!['JavaScript','TypeScript','Python','Go'].includes(m.language)){skipped++;continue;}
    attempted++;
    try{
      const info=await lstat(await safePath(root,m.path));
      if(!info.isFile()||info.isSymbolicLink()||info.size>SOURCE_BOUNDS.bytesPerFile||totalBytes+info.size>SOURCE_BOUNDS.totalBytes){skipped++;continue;}
      const source=await readText(root,m.path),actualBytes=Buffer.byteLength(source);
      if(actualBytes>SOURCE_BOUNDS.bytesPerFile||totalBytes+actualBytes>SOURCE_BOUNDS.totalBytes){skipped++;continue;}
      totalBytes+=actualBytes;const lang=m.language as Language,tokens=tokenize(source,lang,!/\.[cm]?ts$/i.test(m.path));
      if(!tokens){skipped++;continue;}
      inspected++;
      const names=envNames(tokens,lang);
      const imports=lang==='Python'?pyImports(tokens):lang==='Go'?goImports(tokens):jsImports(tokens);
      const resolved=lang==='Go'?resolveGo(imports,goModule,goFiles):
        lang==='Python'?imports.map(raw=>resolvePython(m.path,raw,pythonFiles)):await Promise.all(imports.map(raw=>resolveImport(m.path,raw)));
      const targets=[...new Set(resolved.filter((v):v is string=>!!v&&v!==m.path))].sort();
      if(edges.length+environment.length+targets.length+names.length>SOURCE_BOUNDS.records){skipped++;inspected--;continue;}
      for(const to of targets)edges.push({from:m.path,to,kind:'local-import',generated:true});
      for(const name of names)environment.push({name,path:m.path,generated:true});
    }catch(_){skipped++;}
  }
  return {edges,environment,coverage:{inspected,skipped,kind:'bounded-lexical-local-reference-v1' as const,unknown:true}};
}
