// C# projects, read from their project files as plain text. MSBuild is never run, so a value
// that it would calculate, such as $(Version), stays unknown.
import { posix } from 'node:path';

export const MAX_PROJECT_FILES=64;
export type Project={packages:{name:string;version?:string}[];web:boolean;runnable:boolean};

const calculated=(value:string)=>/[$@%]\(/.test(value);
const attribute=(attributes:string,name:string)=>new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,'i').exec(attributes)?.slice(1).find(v=>v!==undefined)?.trim();
const element=(xml:string,name:string)=>new RegExp(`<${name}\\s*>\\s*([^<]*?)\\s*</${name}\\s*>`,'i').exec(xml)?.[1];

/** The packages a project file names, and whether `dotnet run` can start it. */
export function readProject(text:string):Project {
  const xml=text.replace(/<!--[\s\S]*?-->/g,'');
  const packages:Project['packages']=[];
  // An attribute value can hold ">", as in a condition.
  for(const [,attributes,closed,body] of xml.matchAll(/<PackageReference\b((?:"[^"]*"|'[^']*'|[^"'<>\/]|\/(?!>))*)(?:(\/>)|>([\s\S]*?)<\/PackageReference\s*>)/gi)){
    const name=attribute(attributes,'Include');
    if(!name||calculated(name))continue;
    const version=attribute(attributes,'Version')??(closed?undefined:element(body??'','Version'));
    packages.push({name,...(version&&!calculated(version)?{version}:{})});
  }
  const sdk=/<Project\b[^>]*?\bSdk\s*=\s*["']([^"']*)["']/i.exec(xml)?.[1]??'';
  const web=/^Microsoft\.NET\.Sdk\.Web(?:\/|$)/i.test(sdk);
  const runnable=web||/^Microsoft\.NET\.Sdk\.Worker(?:\/|$)/i.test(sdk)||/^(?:Win)?Exe$/i.test(element(xml,'OutputType')??'');
  return {packages,web,runnable};
}

/** The one solution or project that `dotnet` should be given, or null when that is not clear.
 * `explicit` is false when `dotnet` finds it by itself: it looks for a single one in the folder. */
export function dotnetTarget(files:string[],projects:string[]):{path:string;explicit:boolean}|null {
  const solutions=files.filter(p=>/\.slnx?$/i.test(p));
  const top=(paths:string[])=>paths.filter(p=>posix.dirname(p)==='.');
  const own=[...top(solutions),...top(projects)];
  for(const found of [top(solutions),top(projects),solutions,projects])
    if(found.length)return found.length===1?{path:found[0],explicit:own.length!==1}:null;
  return null;
}
