// Reads the lists of pyproject.toml that declare dependencies: project.dependencies, project.optional-dependencies (PEP 621)
// and dependency-groups (PEP 735). It follows the whole file, to know where a list stands, but keeps nothing else of it.
export type Requirement={name:string;constraint?:string};

const MAX_DEPTH=32;
// White space and comments, or one token: a line end, a string of each kind, a bare word, a mark.
const TOKEN=/[ \t\r]+|#[^\n]*|(\n)|"""((?:[^\\]|\\[^])*?"{0,2})"""|'''([^]*?'{0,2})'''|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)'|([\w+:-]+)|([[\]{}=,.])/y;
type Token={kind:"line"|"string"|"word"|"mark"|"end";text:string};

export function pyprojectRequirements(toml:string):{requirements:Requirement[];complete:boolean;poetryNames:string[]}{
  const requirements:Requirement[]=[];
  const poetryNames:string[]=[];
  TOKEN.lastIndex=0;
  let token:Token={kind:"line",text:"\n"};
  const next=():Token=>{
    for(;;){
      if(TOKEN.lastIndex===toml.length)return token={kind:"end",text:""};
      const m=TOKEN.exec(toml);
      if(!m)throw new Error("unsupported syntax");
      const text=m[2]??m[3]??m[4]??m[5];
      if(m[1])return token={kind:"line",text:m[1]};
      if(text!==undefined)return token={kind:"string",text};
      if(m[6])return token={kind:"word",text:m[6]};
      if(m[7])return token={kind:"mark",text:m[7]};
    }
  };
  const isMark=(text:string)=>token.kind==="mark"&&token.text===text;
  const expect=(text:string)=>{if(!isMark(text))throw new Error("unsupported syntax");next();};
  const skipLines=()=>{while(token.kind==="line")next();};
  const key=(table:string[])=>{
    const path=[...table];
    for(;;){
      if(token.kind!=="word"&&token.kind!=="string")throw new Error("unsupported syntax");
      path.push(token.text);next();
      if(!isMark("."))return path;
      next();
    }
  };
  // Names declared as keys in Poetry's dependency tables, e.g. [tool.poetry.dependencies] fastapi = "^0.1".
  const poetry=(table:string[],path:string[])=>{
    if(path[0]!=="tool"||path[1]!=="poetry")return;
    if((path[2]==="dependencies"||path[2]==="dev-dependencies")&&path.length>=4&&table.length<path.length)poetryNames.push(path[3]);
    if(path[2]==="group"&&path[4]==="dependencies"&&path.length>=6&&table.length<path.length)poetryNames.push(path[5]);
  };
  const pair=(table:string[],depth:number)=>{
    const path=key(table);
    poetry(table,path);
    expect("=");value(path,depth);
  };
  const value=(path:string[],depth:number):void=>{
    if(depth>MAX_DEPTH)throw new Error("nested too deeply");
    if(isMark("[")){
      next();skipLines();
      while(!isMark("]")){
        if(token.kind==="string"&&declares(path)){const found=requirement(token.text);if(found)requirements.push(found);}
        // A list or a table inside belongs to no list of its own: {include-group = "name"} is not a dependency.
        value([...path,""],depth+1);skipLines();
        if(!isMark("]")){expect(",");skipLines();}
      }
      next();
    }else if(isMark("{")){
      next();skipLines();
      while(!isMark("}")){
        pair(path,depth+1);skipLines();
        if(!isMark("}")){expect(",");skipLines();}
      }
      next();
    }else if(token.kind==="string")next();
    else{
      // A number, a date or a boolean; a date can hold one space before its time.
      if(token.kind!=="word")throw new Error("unsupported syntax");
      while(token.kind==="word"||isMark("."))next();
    }
  };
  try{
    let table:string[]=[];
    next();
    for(;;){
      skipLines();
      if(token.kind==="end")return {requirements,complete:true,poetryNames};
      if(isMark("[")){
        next();
        const list=isMark("[");
        if(list)next();
        table=key([]);expect("]");
        // An entry of a list of tables is not the table of that name.
        if(list){expect("]");table.push("");}
      }else pair(table,0);
      if(token.kind!=="line"&&token.kind!=="end")throw new Error("unsupported syntax");
    }
  }catch(_){return {requirements,complete:false,poetryNames};}
}

function declares(path:string[]):boolean{
  if(path[0]==="project")return (path.length===2&&path[1]==="dependencies")||(path.length===3&&path[1]==="optional-dependencies");
  if(path[0]==="dependency-groups")return path.length===2;
  if(path[0]==="build-system")return path.length===2&&path[1]==="requires";
  // Non-Poetry tools keep dependency lists in their own tables; read only those tables.
  if(path[0]!=="tool")return false;
  if(path[1]==="pdm")return path[2]==="dependencies"||path[2]==="dev-dependencies";
  if(path[1]==="hatch")return path.length===5&&path[2]==="envs"&&(path[4]==="dependencies"||path[4]==="extra-dependencies");
  if(path[1]==="uv")return path.length===3&&(path[2]==="dependencies"||path[2]==="dev-dependencies");
  return false;
}

/** The name and the version of a PEP 508 requirement: one given as a URL has its name alone, and a path is none. */
export function requirement(text:string):Requirement|null{
  const trimmed=text.trim(),m=/^([A-Za-z0-9][\w.-]{0,100})(?:\s*\[[^\]]*\])?/.exec(trimmed);
  if(!m||!/[A-Za-z0-9]$/.test(m[1]))return null;
  const name=m[1],rest=trimmed.slice(m[0].length).trim();
  if(rest.startsWith("@"))return {name};
  const version=rest.split(";",1)[0].trim(),bare=version.startsWith("(")&&version.endsWith(")")?version.slice(1,-1).trim():version;
  if(!bare)return {name};
  return /^[<>=!~][^()@]*$/.test(bare)?{name,constraint:bare}:null;
}
