import assert from 'node:assert/strict';import {test} from 'node:test';import {mkdtemp,writeFile,mkdir,chmod,access} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {checkToolNames} from '../src/doctor.ts';
test('fixed tool names check executable presence with no execution or path output',async()=>{const temp=await mkdtemp(join(tmpdir(),'keel-doctor-'));const file=join(temp,process.platform==='win32'?'node.cmd':'node');await writeFile(file,process.platform==='win32'?'@echo should-never-execute':'#!/bin/sh\nexit 99');await chmod(file,0o755);await mkdir(join(temp,process.platform==='win32'?'npm.exe':'npm'));const result=await checkToolNames(['node','npm','git','/outside/command'],temp);assert.deepEqual(result,[{tool:'node',status:'present'},{tool:'npm',status:'not-found'},{tool:'git',status:'not-found'},{tool:'[unsupported name]',status:'not-checked'}]);assert.doesNotMatch(JSON.stringify(result),new RegExp(temp.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));});

test('bun is checked as a fixed executable name with no execution or path output',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'keel-doctor-bun-')),empty=await mkdtemp(join(tmpdir(),'keel-doctor-empty-'));
 const file=join(temp,process.platform==='win32'?'bun.exe':'bun');
 await writeFile(file,process.platform==='win32'?'@echo should-never-execute':'#!/bin/sh\nexit 99');
 await chmod(file,0o755);
 const present=await checkToolNames(['bun'],temp),absent=await checkToolNames(['bun'],empty);
 assert.deepEqual(present,[{tool:'bun',status:'present'}]);
 assert.deepEqual(absent,[{tool:'bun',status:'not-found'}]);
 for(const result of [present,absent])assert.doesNotMatch(JSON.stringify(result),new RegExp((result===present?temp:empty).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
