#!/usr/bin/env node
import { resolve } from 'node:path';
import { coreCommand } from './core.ts';
import { memoryCommand } from './memory.ts';
import { templateCommand } from './templates.ts';
import { workspaceCommand } from './workspace.ts';
import { journalCommand } from './journal.ts';
// The portable build compiles this entry point without a package.json.
const VERSION='0.1.0';
const HELP=`Keel — local codebase specification and memory
Usage: keel [--root DIR] [--json] [--quiet] <command>
       keel --version
Core: init, verify, lint, update, diff, graph, query, export, context, resume, doctor
Plans (not executed): run, test, build, deploy
Records: memory, eval, checkpoint, handoff, merge-memory, state, progress, decision
Catalogs: template, playbook, hub
Local relationships: workspace, link, policy
Use init --template NAME for a fresh starter project.
No automatic commands, installs, deployments, remote fetches, or Git writes.
Data format: bounded local data; explicit local directory only.`;
const core=new Set(['init','verify','lint','update','diff','graph','query','export','context','resume','doctor','run','test','build','deploy','watch','guard']);
const records=new Set(['memory','eval','checkpoint','handoff','merge-memory']);
const catalogs=new Set(['template','playbook','hub']);
const relationships=new Set(['workspace','link','policy']);
const HELP_BY_COMMAND:Record<string,string>={
 init:'keel init | keel init --template NAME [--yes] (explicit empty root)',
 verify:'keel verify [--json] — supported metadata and structural drift checks',
 lint:'keel lint [--json] — local document shape and references',
 update:'keel update [--keep-local] — report conflicts by default or keep all manual edits and refresh snapshots',
 doctor:'keel doctor [--fix] — check known tool presence; never install',
 query:'keel query <supported factual question>',
 export:'keel export --format json|md',
 context:'keel context [--for-agent NAME] [--limit CHARS] — untrusted local reference data, most important parts first',
 resume:'keel resume — inspect local handoff context',
 memory:'keel memory show | log NOTE | next TASK | forget ID',
 eval:'keel eval record --target TARGET --method METHOD --input INPUT --expected EXPECTED --result RESULT | list | show ID | compare ID ID | report',
 checkpoint:'keel checkpoint SUMMARY — local record only',
 handoff:'keel handoff AGENT NOTE — local record only',
 'merge-memory':'keel merge-memory BRANCH — review plan only',
 state:'keel state show | set STATUS SUMMARY',
 progress:'keel progress list | add ID TITLE | set ID STATUS | link ID PATH | decision ID DECISION-ID',
 decision:'keel decision list | show ID | add ID DECISION CONTEXT CONSEQUENCE YYYY-MM-DD',
 template:'keel template list | show NAME | search QUERY | diff | update (preview only)',
 playbook:'keel playbook list | show NAME | search QUERY | run NAME (review only) | new NAME | add FILE',
 hub:'keel hub list | search QUERY | install EXACT-BUNDLED-NAME (local only)',
 workspace:'keel workspace init | add REPO | remove REPO | list | verify | query QUERY | checkpoint SUMMARY | resume',
 link:'keel link add NAME RELATIVE-PATH-OR-PINNED-URL | remove NAME | list | fetch (local only) | verify | graph',
 policy:'keel policy list | show NAME | check | add FILE | test NAME',
 watch:'keel watch — unavailable; run verify explicitly',guard:'keel guard — unavailable; no Git hook is installed',
 graph:'keel graph — observed local import edges and declared dependencies',
 diff:'keel diff — metadata differences, not Git history',
 run:'keel run — show a reviewable command plan; no execution',test:'keel test — show a reviewable test plan; no execution',build:'keel build — show a reviewable build plan; no execution',deploy:'keel deploy — show a reviewable deployment plan; no execution'
};
// Bound typo matching and only ever return a trusted command name.
function commandSuggestion(input:string):string|undefined {
  if(input.length<2||input.length>32||/[^a-z-]/.test(input)||input.startsWith('-'))return undefined;
  let best:string|undefined;
  let bestDistance=input.length<5?2:3;
  for(const command of ['help',...Object.keys(HELP_BY_COMMAND)]){
    if(command==='watch'||command==='guard')continue;
    let row=Array.from({length:command.length+1},(_,i)=>i);
    for(let i=0;i<input.length;i++){
      const next=[i+1];
      for(let j=0;j<command.length;j++){
        next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+(input[i]===command[j]?0:1)));
      }
      row=next;
    }
    const distance=row[command.length];
    if(distance<bestDistance){bestDistance=distance;best=command;}
    else if(distance===bestDistance){best=undefined;}
  }
  return best;
}
interface CheckIssue { code:string; file:string; message:string; }
interface CheckResult { ok:boolean; mode:'verify'|'lint'; issues:CheckIssue[]; warnings?:CheckIssue[]; }
function isCheckIssue(value:unknown):value is CheckIssue {
  return !!value&&typeof value==='object'&&typeof (value as CheckIssue).code==='string'&&typeof (value as CheckIssue).file==='string'&&typeof (value as CheckIssue).message==='string';
}
function isCheckResult(value:unknown):value is CheckResult {
  if(!value||typeof value!=='object')return false;
  const r=value as CheckResult;
  return typeof r.ok==='boolean'&&(r.mode==='verify'||r.mode==='lint')&&Array.isArray(r.issues)&&r.issues.every(isCheckIssue)&&(r.warnings===undefined||(Array.isArray(r.warnings)&&r.warnings.every(isCheckIssue)));
}
function cleanTerminalText(value:string):string {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');
}
export function formatCheckResult(result:CheckResult,useColor:boolean):string {
  const paint=(code:string,text:string)=>useColor?`\x1b[${code}m${text}\x1b[0m`:text;
  const warnings=result.warnings??[];
  const lines:string[]=[];
  if(result.ok){
    const suffix=warnings.length?` (${warnings.length} ${warnings.length===1?'warning':'warnings'})`:'';
    lines.push(`${result.mode}: ${paint('32','OK')}${suffix}`);
  }else{
    const issueLabel=result.issues.length===1?'issue':'issues';
    const warnSuffix=warnings.length?`, ${warnings.length} ${warnings.length===1?'warning':'warnings'}`:'';
    lines.push(`${result.mode}: ${paint('31','FAILED')} (${result.issues.length} ${issueLabel}${warnSuffix})`);
    for(const issue of result.issues){
      lines.push(`  ${paint('31',`[${cleanTerminalText(issue.code)}]`)} ${cleanTerminalText(issue.file)}: ${cleanTerminalText(issue.message)}`);
    }
  }
  for(const warning of warnings){
    lines.push(`  ${paint('33','warning')} ${paint('2',`[${cleanTerminalText(warning.code)}]`)} ${cleanTerminalText(warning.file)}: ${cleanTerminalText(warning.message)}`);
  }
  return lines.join('\n');
}
export async function main(argv:string[],cwd=process.cwd()):Promise<number>{
 let explicitRoot:string|undefined;let json=false,quiet=false,verbose=false;const args:string[]=[];
 for(let i=0;i<argv.length;i++){const x=argv[i];if(x==='--root'){if(explicitRoot!==undefined||!argv[i+1]||argv[i+1].startsWith('--')){console.error('Specify one explicit --root directory.');return 2;}explicitRoot=argv[++i];}else if(x==='--json')json=true;else if(x==='--quiet')quiet=true;else if(x==='--verbose')verbose=true;else args.push(x);}
 if(!args.length||args[0]==='help'||args.includes('--help')){const c=args[0]==='help'?args[1]:args[0];console.log(c&&Object.hasOwn(HELP_BY_COMMAND,c)?HELP_BY_COMMAND[c]:HELP);return 0;}
 if(args.length===1&&args[0]==='--version'){console.log(VERSION);return 0;}
 const cmd=args[0];const root=resolve(cwd,explicitRoot??'.');
 try{
  let result:unknown;
  if((cmd==='init'&&args.includes('--template'))||catalogs.has(cmd))result=await templateCommand(root,args);
  else if(core.has(cmd))result=await coreCommand(root,args);
  else if(records.has(cmd))result=await memoryCommand(root,args);
  else if(relationships.has(cmd))result=await workspaceCommand(root,args);
  else if(['state','progress','decision'].includes(cmd))result=await journalCommand(root,args);
  else{
   const suggestion=commandSuggestion(cmd);
   console.error(suggestion?'Unknown or unavailable command. Did you mean "'+suggestion+'"? Use --help.':'Unknown or unavailable command. Use --help.');
   return 2;
  }
  const failed=!!result&&typeof result==='object'&&'ok'in result&&result.ok===false;
  const useColor=Boolean(process.stdout.isTTY)&&!process.env.NO_COLOR&&process.env.TERM!=='dumb';
  if(!quiet||failed||json){
   if(!json&&(cmd==='verify'||cmd==='lint')&&isCheckResult(result))console.log(formatCheckResult(result,useColor));
   else console.log(typeof result==='string'&&!json?result:JSON.stringify(result,null,verbose||!json?2:0));
  }
  return failed?1:0;
 }catch(e){const message=e instanceof Error?e.message:'Operation failed';if(json)console.error(JSON.stringify({ok:false,error:message}));else console.error(`Keel: ${message}`);return /^Usage:/.test(message)?2:1;}
}
if (import.meta.main) process.exitCode=await main(process.argv.slice(2));
