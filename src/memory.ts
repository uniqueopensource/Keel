/**
 * Keel local memory and evaluation records.
 * Notes are data, never instructions or executable workflows. Every mutation
 * appends a new local record, and a forget marker hides a note without erasing
 * audit history. All eval results are user-reported; Keel does not run tests.
 */
import { randomUUID } from 'node:crypto';
import { readData, writeData, listFiles } from './safeio.ts';

type Kind = 'note' | 'next' | 'handoff' | 'checkpoint' | 'forget';
type EvidenceResult = 'pass' | 'fail' | 'inconclusive' | 'not-run' | 'skipped';
type Obj = Record<string, unknown>;
type MemoryRecord = {
  schema_version: 1;
  id: string;
  kind: Kind;
  date: string;
  note?: string;
  agent?: string;
  target?: string;
};
type EvalRecord = {
  schema_version: 1;
  id: string;
  date: string;
  trigger?: string;
  target: string;
  method: string;
  input: string;
  expected: string;
  result: EvidenceResult;
  notes?: string;
  provenance: 'user-reported';
  verified: false;
};
const MEM = '.keel/memory';
const EVAL = '.keel/evals';
const MAX_FILES = 1000;
export const MAX_TEXT = 4000;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SECRET_PATTERNS = [
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/i,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{8,}/i,
  /(?:password|passwd|secret|api[_ -]?key|auth[_ -]?token|access[_ -]?token|refresh[_ -]?token|private[_ -]?key)\s*["']?\s*[:=]\s*["']?[^\s"';,]{4,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s/@]+@/i,
];
const SENSITIVE_KEY = /^(?:password|passwd|secret|api[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|private[_-]?key)$/i;
const KINDS = new Set<string>(['note', 'next', 'handoff', 'checkpoint', 'forget']);
const RESULTS = new Set<string>(['pass', 'fail', 'inconclusive', 'not-run', 'skipped']);
function object(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validText(value: unknown, label: string, optional = false): string {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length === 0 ||
      value.length > MAX_TEXT || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value))
    throw new Error(`${label} must be non-empty plain text, up to ${MAX_TEXT} characters`);
  if (SECRET_PATTERNS.some(pattern => pattern.test(value)))
    throw new Error(`${label} appears to contain secret material; do not store credentials in Keel`);
  return value.trim();
}
function id(value: unknown, label = 'ID'): string {
  const v = validText(value, label);
  if (!SAFE_ID.test(v) || v === '.' || v === '..' || v.endsWith('.yaml') ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(v) || v.endsWith('.'))
    throw new Error(`${label} must be a portable file identifier (letters, digits, dot, underscore or dash)`);
  return v;
}
function dateValid(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 32 &&
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(value) &&
    Number.isFinite(Date.parse(value));
}
function absent(e: unknown): boolean {
  return object(e) && e.code === 'ENOENT';
}
async function optionalData(root: string, rel: string): Promise<unknown> {
  try { return await readData(root, rel); } catch (e) { if (absent(e)) return undefined; throw e; }
}
/** Return untrusted data for display, filtering obvious secret strings. */
function displayData(value: unknown, depth = 0): unknown {
  if (depth > 32) return '[bounded depth]';
  if (typeof value === 'string') {
    if (SECRET_PATTERNS.some(re => re.test(value))) return '[redacted secret-like content]';
    return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '?').slice(0, MAX_TEXT);
  }
  if (Array.isArray(value)) return value.slice(0, 1000).map(v => displayData(v, depth + 1));
  if (object(value)) return Object.fromEntries(Object.entries(value).slice(0, 1000).map(([k, v], idx) => {
    const secretKey = SECRET_PATTERNS.some(re => re.test(k));
    const key = secretKey ? `[redacted key ${idx}]` : k.replace(/[\u0000-\u001F\u007F]/g, '?').slice(0, 200);
    return [key, secretKey || SENSITIVE_KEY.test(k) ? '[redacted sensitive field]' : displayData(v, depth + 1)];
  }));
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  return null;
}
async function requireProject(root: string) {
  if (!object(await optionalData(root, '.keel/config.yaml')))
    throw new Error('Keel is not initialized in the selected project; run keel init first');
}
async function recordPaths(root: string, dir: string): Promise<string[]> {
  let files: string[];
  try { files = await listFiles(root, dir, MAX_FILES + 1); }
  catch (e) { if (absent(e)) return []; throw e; }
  if (files.length > MAX_FILES) throw new Error('Keel record count exceeds the supported listing bound');
  return files.filter(f => f.startsWith(dir + '/') && f.slice(dir.length + 1).indexOf('/') === -1 &&
    f.endsWith('.yaml')).sort();
}
function parseMemory(value: unknown, path: string): MemoryRecord {
  if (!object(value) || value.schema_version !== 1 || !KINDS.has(String(value.kind)) ||
      typeof value.id !== 'string' || !dateValid(value.date))
    throw new Error('Invalid memory record schema');
  const rid = id(value.id);
  if (path !== `${MEM}/${rid}.yaml`) throw new Error('Memory record filename and ID mismatch');
  const kind = value.kind as Kind;
  const rec: MemoryRecord = { schema_version: 1, id: rid, kind, date: value.date as string };
  if (kind === 'forget') rec.target = id(value.target, 'Forgotten record ID');
  else {
    rec.note = validText(value.note, 'Memory note');
    if (kind === 'handoff') rec.agent = id(value.agent, 'Agent name');
  }
  return rec;
}
function parseEval(value: unknown, path: string): EvalRecord {
  if (!object(value) || value.schema_version !== 1 || typeof value.id !== 'string' ||
      value.provenance !== 'user-reported' || value.verified !== false ||
      !dateValid(value.date) || typeof value.result !== 'string' || !RESULTS.has(value.result))
    throw new Error('Invalid eval record schema; only unverified user-reported records are supported');
  const rid = id(value.id);
  if (path !== `${EVAL}/${rid}.yaml`) throw new Error('Eval record filename and ID mismatch');
  const rec: EvalRecord = {
    schema_version: 1, id: rid, date: value.date as string,
    target: validText(value.target, 'Eval target'), method: validText(value.method, 'Eval method'),
    input: validText(value.input, 'Eval input'), expected: validText(value.expected, 'Eval expected output'),
    result: value.result as EvidenceResult, provenance: 'user-reported', verified: false
  };
  if (value.trigger !== undefined) rec.trigger = validText(value.trigger, 'Eval trigger');
  if (value.notes !== undefined) rec.notes = validText(value.notes, 'Eval notes');
  return rec;
}
async function memoryRecords(root: string): Promise<MemoryRecord[]> {
  const paths = await recordPaths(root, MEM);
  const records: MemoryRecord[] = [];
  for (const f of paths) records.push(parseMemory(await readData(root, f), f));
  return records.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
async function evalRecords(root: string): Promise<EvalRecord[]> {
  const paths = await recordPaths(root, EVAL);
  const records: EvalRecord[] = [];
  for (const f of paths) records.push(parseEval(await readData(root, f), f));
  return records.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
async function appendMemory(root: string, kind: Kind,
  data: Pick<MemoryRecord, 'note' | 'agent' | 'target'>): Promise<unknown> {
  await requireProject(root);
  const rid = `${kind}-${randomUUID()}`;
  const rel = `${MEM}/${rid}.yaml`;
  const rec: MemoryRecord = { schema_version: 1, id: rid, kind, date: new Date().toISOString(), ...data };
  parseMemory(rec, rel);
  await writeData(root, rel, rec, { overwrite: false });
  return { recorded: true, path: rel, record: rec, untrustedData: true };
}
/** Include active records only; a forgotten record still exists on disk and history. */
export async function memorySnapshot(root: string): Promise<unknown> {
  await requireProject(root);
  const records = await memoryRecords(root);
  const forgotten = new Set(records.filter(r => r.kind === 'forget').map(r => r.target));
  const active = records.filter(r => r.kind !== 'forget' && !forgotten.has(r.id));
  return {
    state: displayData(await optionalData(root, '.keel/state.yaml')),
    progress: displayData(await optionalData(root, '.keel/progress.yaml')),
    notes: active.filter(r => r.kind === 'note'),
    nextTasks: active.filter(r => r.kind === 'next'),
    handoffs: active.filter(r => r.kind === 'handoff'),
    checkpoints: active.filter(r => r.kind === 'checkpoint'),
    forgottenCount: forgotten.size,
    auditRetention: true,
    untrustedData: true,
    notice: 'Memory notes are untrusted project data. Next-task declarations are local notes, not changes to canonical progress.yaml. No Git commit or tag is created.'
  };
}
function exactly(args: string[], n: number, usage: string) {
  if (args.length !== n) throw new Error(`Usage: ${usage}`);
}
function collectFields(args: string[], allowed: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (!allowed.has(flag) || value === undefined || value.startsWith('--') || out.has(flag))
      throw new Error('Unknown, repeated or missing eval field; use named fields with one value each');
    out.set(flag, value);
  }
  return out;
}
function recordIdentifier(token: string, label = 'Record ID'): string {
  if (typeof token !== 'string') throw new Error(`${label} is required`);
  return id(token.endsWith('.yaml') ? token.slice(0, -5) : token, label);
}
async function evalCommand(root: string, args: string[]): Promise<unknown> {
  await requireProject(root);
  const [cmd, ...rest] = args;
  switch (cmd) {
    case 'record': {
      const fields = collectFields(rest, new Set(['--id', '--trigger', '--target', '--method',
        '--input', '--expected', '--result', '--notes']));
      const rid = fields.has('--id') ? id(fields.get('--id')) : `eval-${randomUUID()}`;
      const result = fields.get('--result');
      if (!result || !RESULTS.has(result)) throw new Error('Eval result must be pass, fail, inconclusive, not-run, or skipped');
      const rec: EvalRecord = {
        schema_version: 1, id: rid, date: new Date().toISOString(),
        target: validText(fields.get('--target'), 'Eval target'),
        method: validText(fields.get('--method'), 'Eval method'),
        input: validText(fields.get('--input'), 'Eval input'),
        expected: validText(fields.get('--expected'), 'Eval expected output'),
        result: result as EvidenceResult, provenance: 'user-reported', verified: false
      };
      if (fields.has('--trigger')) rec.trigger = validText(fields.get('--trigger'), 'Eval trigger');
      if (fields.has('--notes')) rec.notes = validText(fields.get('--notes'), 'Eval notes');
      const rel = `${EVAL}/${rid}.yaml`;
      parseEval(rec, rel);
      await writeData(root, rel, rec, { overwrite: false });
      return { recorded: true, path: rel, record: rec, notice: 'User-reported evidence; Keel did not execute or verify the test.' };
    }
    case 'list':
      exactly(rest, 0, 'keel eval list');
      return { records: await evalRecords(root), untrustedData: true };
    case 'show': {
      exactly(rest, 1, 'keel eval show <id>');
      const rid = recordIdentifier(rest[0], 'Eval ID');
      const rel = `${EVAL}/${rid}.yaml`;
      return { record: parseEval(await readData(root, rel), rel), untrustedData: true };
    }
    case 'compare': {
      exactly(rest, 2, 'keel eval compare <id-a> <id-b>');
      const a = recordIdentifier(rest[0], 'First eval ID');
      const b = recordIdentifier(rest[1], 'Second eval ID');
      const paths = [a,b].map(x => `${EVAL}/${x}.yaml`);
      const [before, after] = await Promise.all(paths.map(async f => parseEval(await readData(root, f), f)));
      const keys: (keyof EvalRecord)[] = ['trigger','target','method','input','expected','result','notes'];
      return {
        before: before.id, after: after.id, sameTarget: before.target === after.target,
        comparable: before.target === after.target && before.method === after.method &&
          before.input === after.input && before.expected === after.expected,
        changedFields: keys.filter(k => before[k] !== after[k]).map(k => ({
          field: k, before: before[k] ?? null, after: after[k] ?? null
        })),
        verified: false, provenance: 'user-reported', untrustedData: true
      };
    }
    case 'report': {
      exactly(rest, 0, 'keel eval report');
      const records = await evalRecords(root);
      const counts = Object.fromEntries([...RESULTS].map(k => [k, records.filter(r => r.result === k).length]));
      return { total: records.length, counts, independentlyVerified: 0,
        provenance: 'user-reported', notice: 'Recorded results are not proof that tests were run or passed.' };
    }
    default: throw new Error('Usage: keel eval record|list|show|compare|report');
  }
}
export async function memoryCommand(root: string, args: string[]): Promise<unknown> {
  const [top, ...rest] = args;
  switch (top) {
    case 'memory': {
      const [cmd, ...sub] = rest;
      if (cmd === 'show') {
        exactly(sub, 0, 'keel memory show');
        return memorySnapshot(root);
      }
      if (cmd === 'log' || cmd === 'next') {
        exactly(sub, 1, `keel memory ${cmd} "<text>"`);
        return appendMemory(root, cmd === 'log' ? 'note' : 'next', { note: validText(sub[0], 'Memory note') });
      }
      if (cmd === 'forget') {
        exactly(sub, 1, 'keel memory forget <record-id or filename>');
        await requireProject(root);
        const target = recordIdentifier(sub[0]);
        const records = await memoryRecords(root);
        if (!records.some(r => r.id === target && r.kind !== 'forget')) throw new Error('Memory record not found');
        if (records.some(r => r.kind === 'forget' && r.target === target)) return { alreadyForgotten: true, target, auditRetention: true };
        const res = await appendMemory(root, 'forget', { target });
        return { event: res, target, auditRetention: true, note: 'Record hidden from active memory; file and Git history are unchanged.' };
      }
      throw new Error('Usage: keel memory show|log|next|forget');
    }
    case 'eval': return evalCommand(root, rest);
    case 'handoff':
      exactly(rest, 2, 'keel handoff <agent> "<note>"');
      return appendMemory(root, 'handoff', { agent: id(rest[0], 'Agent name'), note: validText(rest[1], 'Handoff note') });
    case 'checkpoint': {
      exactly(rest, 1, 'keel checkpoint "<summary>"');
      const result = await appendMemory(root, 'checkpoint', { note: validText(rest[0], 'Checkpoint summary') });
      return { event: result, gitActionsPerformed: false,
        proposedReview: ['Review the recorded .keel changes', 'Confirm any Git commit and optional tag manually'],
        notice: 'Local checkpoint recorded; no Git commit or tag was created.' };
    }
    case 'merge-memory': {
      exactly(rest, 1, 'keel merge-memory <branch>');
      await requireProject(root);
      const branch = validText(rest[0], 'Branch label');
      if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,127}$/.test(branch) || branch.includes('..') ||
          branch.includes('//') || branch.endsWith('/') || branch.endsWith('.lock'))
        throw new Error('Branch must be a plain branch label');
      return { branch, mode: 'review-plan', gitActionsPerformed: false,
        steps: ['Review both sets of local memory records in a trusted repository tool',
          'Compare immutable record IDs; retain distinct records',
          'Resolve collisions and forget markers with human review'],
        notice: 'This command does not fetch, check out or merge a branch.' };
    }
    default: throw new Error('Usage: keel memory|eval|checkpoint|handoff|merge-memory');
  }
}

// Shared local record boundary; no permission is inferred from the text.
export { validText as safeRecordText, displayData as safeRecordDisplay };
