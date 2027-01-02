import { constants } from 'node:fs';
import { access,stat } from 'node:fs/promises';
import { delimiter,isAbsolute,join } from 'node:path';
// Only ordinary fixed executable names. No project-supplied arguments, execution,
// directory enumeration, absolute-path outputs or arbitrary environment lookups.
const ALLOWED=new Set(['node','npm','npx','bun','pnpm','yarn','python','python3','pip','pip3','go','git','cargo','rustc','ruby','bundle','php','composer']);
export async function checkToolNames(names:string[],pathValue=process.env.PATH??''):Promise<{tool:string,status:'present'|'not-found'|'not-checked'}[]>{
 const dirs=pathValue.split(delimiter).filter(p=>p.length<=4096&&isAbsolute(p)&&!p.startsWith('\\\\')&&!p.startsWith('//')).slice(0,128);
 const windows=process.platform==='win32';
 const suffixes=windows?['.exe','.cmd','.bat']:[''];
 const results:{tool:string,status:'present'|'not-found'|'not-checked'}[]=[];
 for(const tool of [...new Set(names)].slice(0,64)){
  if(!ALLOWED.has(tool)){results.push({tool:'[unsupported name]',status:'not-checked'});continue;}
  let found=false;
  outer:for(const dir of dirs)for(const suffix of suffixes){try{const path=join(dir,tool+suffix);const s=await stat(path);if(!s.isFile())continue;await access(path,windows?constants.F_OK:constants.X_OK);found=true;break outer;}catch{}}
  results.push({tool,status:found?'present':'not-found'});
 }
 return results;
}
