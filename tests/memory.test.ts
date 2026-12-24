import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryCommand, memorySnapshot } from '../src/memory.ts';

type AnyResult = Record<string, any>;
async function run(root: string, ...args: string[]): Promise<AnyResult> {
  return await memoryCommand(root, args) as AnyResult;
}
async function fixture(t: { after(fn: () => Promise<void>): void }): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'keel-memory-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  await mkdir(join(root, '.keel', 'memory'), { recursive: true });
  await mkdir(join(root, '.keel', 'evals'), { recursive: true });
  const initFiles = {
    'config.yaml': { schema_version: 1 },
    'state.yaml': { schema_version: 1, summary: 'Synthetic test fixture', built: [] },
    'progress.yaml': { schema_version: 1, tasks: [{ id: 'original', status: 'todo' }] }
  };
  for (const [name,data] of Object.entries(initFiles))
    await writeFile(join(root, '.keel', name), JSON.stringify(data));
  return root;
}
test('memory log, next, handoff, and checkpoint append records but leave state/progress unchanged', async t => {
  const root = await fixture(t);
  const original = await readFile(join(root, '.keel', 'progress.yaml'), 'utf8');
  const first = await run(root, 'memory', 'log', 'Implemented a synthetic example.');
  const second = await run(root, 'memory', 'log', 'Tested Unicode: 雪');
  const next = await run(root, 'memory', 'next', 'Review the sample tests.');
  const handoff = await run(root, 'handoff', 'reviewer', 'Check local annotations.');
  const ck = await run(root, 'checkpoint', 'Ready for local review.');
  assert.notEqual(first.record.id, second.record.id);
  assert.equal(next.record.kind, 'next');
  assert.equal(handoff.record.agent, 'reviewer');
  assert.equal(ck.gitActionsPerformed, false);
  const snap = await memorySnapshot(root) as AnyResult;
  assert.equal(snap.notes.length, 2);
  assert.equal(snap.nextTasks.length, 1);
  assert.equal(snap.handoffs.length, 1);
  assert.equal(snap.checkpoints.length, 1);
  assert.equal(snap.untrustedData, true);
  assert.equal(await readFile(join(root, '.keel', 'progress.yaml'), 'utf8'), original);
  assert.equal((await readdir(join(root, '.keel', 'memory'))).length, 5);
  assert.ok(!(await readdir(root)).includes('.git'));
});
test('forget is an append-only audit mark, idempotent and hides active note', async t => {
  const root = await fixture(t);
  const out = await run(root, 'memory', 'log', 'Old context');
  const target = out.record.id;
  const bytes = await readFile(join(root, out.path), 'utf8');
  const forgotten = await run(root, 'memory', 'forget', `${target}.yaml`);
  assert.equal(forgotten.auditRetention, true);
  assert.equal(await readFile(join(root, out.path), 'utf8'), bytes);
  const again = await run(root, 'memory', 'forget', target);
  assert.equal(again.alreadyForgotten, true);
  const snapshot = await run(root, 'memory', 'show');
  assert.equal(snapshot.notes.length, 0);
  assert.equal(snapshot.forgottenCount, 1);
  assert.equal((await readdir(join(root, '.keel', 'memory'))).length, 2);
});
test('merge-memory emits human review plan only', async t => {
  const root = await fixture(t);
  const result = await run(root, 'merge-memory', 'review/local');
  assert.equal(result.mode, 'review-plan');
  assert.equal(result.gitActionsPerformed, false);
  assert.equal((await readdir(join(root, '.keel', 'memory'))).length, 0);
  await assert.rejects(() => run(root, 'merge-memory', '../bad'));
  await assert.rejects(() => run(root, 'merge-memory', 'branch; echo bad'));
});
test('eval records, comparisons, counts and provenance are explicit', async t => {
  const root = await fixture(t);
  const args = ['--target','example','--method','manual review','--input','sample','--expected','found'];
  const before = await run(root, 'eval', 'record', '--id', 'eval-a', ...args, '--result', 'fail', '--notes','Missing example');
  const after = await run(root, 'eval', 'record', '--id', 'eval-b', ...args, '--result', 'pass', '--notes','Reported fixed');
  assert.equal(before.record.verified, false);
  assert.equal(after.record.provenance, 'user-reported');
  const compare = await run(root, 'eval', 'compare', 'eval-a', 'eval-b');
  assert.equal(compare.comparable, true);
  assert.equal(compare.verified, false);
  assert.equal(compare.changedFields.find((x: AnyResult) => x.field === 'result').after, 'pass');
  assert.equal((await run(root, 'eval', 'list')).records.length, 2);
  assert.equal((await run(root, 'eval', 'show', 'eval-b')).record.result, 'pass');
  const report = await run(root, 'eval', 'report');
  assert.deepEqual(report.counts, {pass:1, fail:1, inconclusive:0, 'not-run':0, skipped:0});
  assert.equal(report.independentlyVerified, 0);
  await assert.rejects(() => run(root, 'eval', 'record', '--id', 'eval-a', ...args, '--result', 'pass'));
});
test('reject secret-like notes, invalid IDs, malformed field lists, and control characters', async t => {
  const root = await fixture(t);
  await assert.rejects(() => run(root, 'memory', 'log', 'password=dummy-password'), /secret material/);
  await assert.rejects(() => run(root, 'memory', 'next', 'fake token Bearer ABCDEFGHIJKLMNOP'), /secret material/);
  await assert.rejects(() => run(root, 'handoff', '..', 'not allowed'));
  await assert.rejects(() => run(root, 'handoff', 'CON', 'not portable'));
  await assert.rejects(() => run(root, 'memory', 'forget', '../progress'));
  await assert.rejects(() => run(root, 'memory', 'log', 'bad\x00control'));
  await assert.rejects(() => run(root, 'eval', 'record', '--id', '../escape'));
  await assert.rejects(() => run(root, 'eval', 'record', '--target', 'a', '--target', 'b'));
  assert.equal((await readdir(join(root, '.keel', 'memory'))).length, 0);
  assert.equal((await readdir(join(root, '.keel', 'evals'))).length, 0);
});
test('redact secret-like strings and sensitive fields in display-only state', async t => {
  const root = await fixture(t);
  await writeFile(join(root, '.keel', 'state.yaml'), JSON.stringify({
    summary:'password=dummy-password', api_key:'dummy-sensitive-value', ok:'synthetic'
  }));
  const snapshot = await run(root, 'memory', 'show');
  assert.equal(snapshot.state.summary, '[redacted secret-like content]');
  assert.equal(snapshot.state.api_key, '[redacted sensitive field]');
  assert.equal(snapshot.state.ok, 'synthetic');
});
test('never follow a symlink to write/read external records', async t => {
  const root = await fixture(t);
  const other = await mkdtemp(join(tmpdir(), 'keel-other-'));
  t.after(async () => { await rm(other, { recursive:true, force:true }); });
  try {
    await symlink(other, join(root, '.keel', 'memory', 'linked'), 'dir');
  } catch (e: any) {
    if (['EPERM','EACCES','ENOTSUP'].includes(e?.code)) { t.skip('Host disallows symlink creation'); return; }
    throw e;
  }
  await assert.rejects(() => run(root, 'memory', 'forget', 'linked/record'));
  assert.deepEqual(await readdir(other), []);
  // A memory-directory substitution must be rejected before an append.
  await rm(join(root, '.keel', 'memory'), { recursive:true, force:true });
  await symlink(other, join(root, '.keel', 'memory'), 'dir');
  await assert.rejects(() => run(root, 'memory', 'log', 'not written outside the repo'));
  assert.deepEqual(await readdir(other), []);
});
test('reject false claims of independently verified eval evidence and malformed records', async t => {
  const root = await fixture(t);
  await writeFile(join(root, '.keel', 'evals', 'forged.yaml'), JSON.stringify({
    schema_version:1,id:'forged',date:'2026-12-23',target:'test',method:'unit test',input:'sample',expected:'pass',
    result:'pass',provenance:'user-reported',verified:true
  }));
  await assert.rejects(() => run(root, 'eval', 'report'), /only unverified/);
  await writeFile(join(root, '.keel', 'memory', 'bad.yaml'), JSON.stringify({
    schema_version:1,id:'unexpected',kind:'note',date:'2026-12-23',note:'plain text'
  }));
  await assert.rejects(() => run(root, 'memory', 'show'), /filename and ID mismatch/);
});
test('does not implicitly initialize an unconfigured repository', async t => {
  const root = await mkdtemp(join(tmpdir(), 'keel-empty-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  await assert.rejects(() => run(root, 'memory', 'log', 'Do not write'));
  assert.deepEqual(await readdir(root), []);
});
