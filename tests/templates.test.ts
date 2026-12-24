import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { templateCommand } from '../src/templates.ts';
import { readData } from '../src/safeio.ts';

async function fixture(t:import('node:test').TestContext):Promise<string>{
    const root=await mkdtemp(join(tmpdir(),'keel-catalog-test-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    return root;
}
const result=(value:unknown)=>value as Record<string,any>;

test('bundled ten starter templates and thirteen local checklists are discoverable',async t=>{
    const root=await fixture(t);
    const listed=result(await templateCommand(root,['template','list']));
    assert.equal(listed.templates.length,10);
    assert.equal(new Set(listed.templates.map((x:any)=>x.id)).size,10);
    assert.equal(listed.templates.filter((x:any)=>x.status==='scaffold-only').length,2);
    assert.equal(result(await templateCommand(root,['template','search','nextjs'])).matches[0].id,'web-app');
    assert.equal(result(await templateCommand(root,['template','show','web-app'])).status,'scaffold-only');
    const hub=result(await templateCommand(root,['hub','list']));
    assert.equal(hub.entries.length,23);
    assert.equal(hub.network,false);
    assert.ok(result(await templateCommand(root,['hub','search','playbook'])).matches.length>=13);
    assert.deepEqual(await readdir(root),[]);
});

test('playbook run returns a non-executing checklist and no local state changes',async t=>{
    const root=await fixture(t);
    const p=result(await templateCommand(root,['playbook','run','rotate-secret']));
    assert.equal(p.executed,false);
    assert.equal(p.review_required,true);
    assert.equal(p.playbook.kind,'review-checklist');
    assert.deepEqual(await readdir(root),[]);
    const listed=result(await templateCommand(root,['playbook','list']));
    assert.equal(listed.playbooks.length,13);
    assert.ok(result(await templateCommand(root,['playbook','search','migration'])).matches.length);
});

test('remote import, install and publication are explicitly unsupported',async t=>{
    const root=await fixture(t);
    for(const args of [['template','add','https://example.invalid/'],['template','publish'],['playbook','publish'],['hub','install','https://example.invalid/'],['hub','publish']]){
        assert.equal(result(await templateCommand(root,args)).ok,false);
    }
    assert.deepEqual(await readdir(root),[]);
});

test('template init rejects nonempty and hidden files without overwrite',async t=>{
    const root=await fixture(t);
    await writeFile(join(root,'.env'),'keep');
    await assert.rejects(templateCommand(root,['init','--template','cli','--yes']),/empty selected directory/);
    assert.equal(await readFile(join(root,'.env'),'utf8'),'keep');
    assert.deepEqual(await readdir(root),['.env']);
});

test('template init rejects path-like names and symlink roots',async t=>{
    const root=await fixture(t);
    await assert.rejects(templateCommand(root,['init','--template','../other']),/Invalid catalog name/);
    const target=await fixture(t);
    const link=join(root,'link');
    await symlink(target,link,process.platform==='win32'?'junction':'dir');
    await assert.rejects(templateCommand(link,['init','--template','cli']),/ordinary directory/);
    assert.deepEqual(await readdir(target),[]);
});

test('explicit local checklist creation and add, with no overwrite or action execution',async t=>{
    const root=await fixture(t);await mkdir(join(root,'.keel'));
    const created=result(await templateCommand(root,['playbook','new','team-review']));
    assert.equal(created.executed,false);
    const entry=await readData(root,'.keel/playbooks/team-review.yaml') as Record<string,unknown>;
    assert.equal(entry.name,'team-review');
    assert.equal(entry.kind,'review-checklist');
    await assert.rejects(templateCommand(root,['playbook','new','team-review']),/no overwrite/);
    const edited={...entry,name:'approved-review',steps:['Inspect local test evidence manually.']};
    await writeFile(join(root,'checklist.json'),JSON.stringify(edited));
    await templateCommand(root,['playbook','add','checklist.json']);
    const selected=result(await templateCommand(root,['playbook','run','approved-review']));
    assert.equal(selected.executed,false);
    assert.equal(selected.playbook.source,'project');
    assert.deepEqual(selected.playbook.steps,edited.steps);
    assert.equal(result(await templateCommand(root,['playbook','list'])).playbooks.length,15);
});

test('rejects path traversal, executable fields, credential-like literals and symlink source',async t=>{
    const root=await fixture(t);await mkdir(join(root,'.keel'));
    await assert.rejects(templateCommand(root,['playbook','add','../other.json']),/Unsafe/);
    await assert.rejects(templateCommand(root,['playbook','new','../other']),/Invalid catalog name/);
    await templateCommand(root,['playbook','new','source']);
    const item=await readData(root,'.keel/playbooks/source.yaml') as Record<string,unknown>;
    await writeFile(join(root,'bad.json'),JSON.stringify({...item,name:'bad',execute:['some command']}));
    await assert.rejects(templateCommand(root,['playbook','add','bad.json']),/executable fields prohibited/);
    await writeFile(join(root,'bad.json'),JSON.stringify({...item,name:'bad',steps:['password=synthetic-placeholder']})); 
    await assert.rejects(templateCommand(root,['playbook','add','bad.json']),/Credential-like literal/);
    const external=await fixture(t);
    await writeFile(join(external,'outside.json'),JSON.stringify(item));
    await symlink(join(external,'outside.json'),join(root,'linked.json'));
    await assert.rejects(templateCommand(root,['playbook','add','linked.json']),/Symbolic link/);
    assert.deepEqual(await readdir(join(root,'.keel','playbooks')),['source.yaml']);
});

test('template creates source and Keel specs; diff/update never overwrite authored source',async t=>{
    const root=await fixture(t);
    const init=result(await templateCommand(root,['init','--template','cli','--yes']));
    assert.equal(init.ok,true);
    assert.equal(init.executed,false);
    assert.equal(init.installed,false);
    assert.equal(init.network,false);
    assert.match(await readFile(join(root,'src','cli.py'),'utf8'),/argparse/);
    assert.equal((await readData(root,'.keel/template.yaml') as any).template,'cli');
    assert.equal((await readData(root,'.keel/config.yaml') as any).schema_version,1);
    const original=await readFile(join(root,'src','cli.py'),'utf8');
    assert.deepEqual(result(await templateCommand(root,['template','diff'])).changes,[]);
    await writeFile(join(root,'src','cli.py'),original+'\n# authored change\n');
    const diff=result(await templateCommand(root,['template','update']));
    assert.equal(diff.applied,false);
    assert.equal(diff.changes[0].path,'src/cli.py');
    assert.equal(diff.changes[0].state,'different');
    assert.match(await readFile(join(root,'src','cli.py'),'utf8'),/authored change/);
    await assert.rejects(templateCommand(root,['init','--template','cli']),/empty selected directory/);
});

test('all ten starters initialize a schema-valid local Keel spec',async t=>{
    const {coreCommand}=await import('../src/core.ts');
    const anchor=await fixture(t);
    const templates=result(await templateCommand(anchor,['template','list'])).templates;
    for(const starter of templates){
        const root=join(anchor,starter.id);
        await mkdir(root);
        const generated=result(await templateCommand(root,['init','--template',starter.id,'--yes']));
        assert.equal(generated.ok,true,starter.id);
        const checked=result(await coreCommand(root,['verify']));
        assert.equal(checked.ok,true,starter.id+': '+JSON.stringify(checked.issues));
    }
});
