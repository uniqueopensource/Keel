#!/usr/bin/env node
import { resolve } from 'node:path';
import { coreCommand } from './core.ts';
import { memoryCommand } from './memory.ts';
import { templateCommand } from './templates.ts';
import { workspaceCommand } from './workspace.ts';
import { journalCommand } from './journal.ts';
const HELP=`Keel — local codebase specification and memory
Usage: keel [--root DIR] [--json] [--quiet] <command>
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
 update:'keel update — update observations; preserve author edits and report conflicts',
 doctor:'keel doctor [--fix] — check known tool presence; never install',
 query:'keel query <supported factual question>',
 export:'keel export --format json|md',
 context:'keel context [--for-agent NAME] — untrusted local reference data',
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
export async function main(argv:string[],cwd=process.cwd()):Promise<number>{
 let explicitRoot:string|undefined;let json=false,quiet=false,verbose=false;const args:string[]=[];
 for(let i=0;i<argv.length;i++){const x=argv[i];if(x==='--root'){if(explicitRoot!==undefined||!argv[i+1]||argv[i+1].startsWith('--')){console.error('Specify one explicit --root directory.');return 2;}explicitRoot=argv[++i];}else if(x==='--json')json=true;else if(x==='--quiet')quiet=true;else if(x==='--verbose')verbose=true;else args.push(x);}
 if(!args.length||args[0]==='help'||args.includes('--help')){const c=args[0]==='help'?args[1]:args[0];console.log(c&&Object.hasOwn(HELP_BY_COMMAND,c)?HELP_BY_COMMAND[c]:HELP);return 0;}
 const cmd=args[0];const root=resolve(cwd,explicitRoot??'.');
 try{
  let result:unknown;
  if((cmd==='init'&&args.includes('--template'))||catalogs.has(cmd))result=await templateCommand(root,args);
  else if(core.has(cmd))result=await coreCommand(root,args);
  else if(records.has(cmd))result=await memoryCommand(root,args);
  else if(relationships.has(cmd))result=await workspaceCommand(root,args);
  else if(['state','progress','decision'].includes(cmd))result=await journalCommand(root,args);
  else{console.error('Unknown or unavailable command. Use --help.');return 2;}
  const failed=!!result&&typeof result==='object'&&'ok'in result&&result.ok===false;
  if(!quiet||failed||json)console.log(typeof result==='string'&&!json?result:JSON.stringify(result,null,verbose||!json?2:0));
  return failed?1:0;
 }catch(e){const message=e instanceof Error?e.message:'Operation failed';if(json)console.error(JSON.stringify({ok:false,error:message}));else console.error(`Keel: ${message}`);return /^Usage:/.test(message)?2:1;}
}
if (import.meta.main) process.exitCode=await main(process.argv.slice(2));
