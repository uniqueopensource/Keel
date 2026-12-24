'use strict';
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_BYTES = 1024 * 1024;
const MAX_ITEMS = 10000;
const KNOWN = Object.freeze(['config.yaml', 'architecture.yaml', 'run.yaml', 'state.yaml', 'progress.yaml']);
const LANGUAGES = Object.freeze(['Python', 'JavaScript', 'TypeScript', 'Go', 'Rust', 'Java', 'C', 'C++', 'C#', 'Kotlin', 'Ruby', 'Swift', 'PHP', 'Shell', 'Unknown']);
const STATE = Object.freeze(['unknown', 'planned', 'active', 'in-progress', 'blocked', 'complete', 'done']);
const TASKS = Object.freeze(['todo', 'doing', 'done', 'blocked']);
function fail(message) { throw new Error(message); }
function object(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function absent(e) { return e && e.code === 'ENOENT'; }
function list(v) {
  if (!Array.isArray(v) || v.length > MAX_ITEMS) fail('Invalid or oversized metadata list.');
  return v;
}
function ordinaryFile(st) { return st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size <= MAX_BYTES; }
function sameFile(a,b) { return a.dev === b.dev && a.ino === b.ino; }
async function readMetadata(root, name) {
  if (!KNOWN.includes(name)) fail('Only fixed Keel metadata files can be inspected.');
  const file = path.join(root, name);
  let st;
  try { st = await fs.lstat(file); } catch (e) { if (absent(e)) return null; throw e; }
  if (!ordinaryFile(st)) fail('Metadata must be bounded ordinary files without links.');
  // O_NOFOLLOW prevents final-component symlink traversal where available.
  // O_NONBLOCK prevents an unexpected FIFO open from waiting on its writer.
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const actual = await handle.stat();
    if (!ordinaryFile(actual) || !sameFile(st, actual)) fail('Metadata changed or is not an ordinary file.');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > MAX_BYTES) fail('Metadata exceeded size limit.');
    const end = await fs.lstat(file);
    const endRoot = await fs.lstat(root);
    if (!ordinaryFile(end) || !sameFile(actual, end) || !endRoot.isDirectory() || endRoot.isSymbolicLink()) fail('Metadata changed during inspection.');
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, offset)));
    } catch {
      fail('Invalid JSON-compatible YAML metadata.');
    }
    if (!object(parsed) || parsed.schema_version !== 1) fail('Unsupported metadata schema.');
    return parsed;
  } finally { await handle.close(); }
}
function knownState(value) { return STATE.includes(value) ? value : 'unrecognized'; }
function observedLanguages(value) {
  const seen = new Set();
  for (const entry of list(value)) if (LANGUAGES.includes(entry)) seen.add(entry);
  return LANGUAGES.filter(name => seen.has(name));
}
function dataSummary(config, architecture, run, state, progress) {
  if (!config) fail('Selected folder is missing config.yaml.');
  const result = { schema: 1, architecture: null, run: null, state: null, progress: null };
  if (architecture) {
    if (!object(architecture.project)) fail('Invalid architecture metadata.');
    result.architecture = {
      languages: observedLanguages(architecture.project.languages),
      modules: list(architecture.modules).length,
      dependencies: list(architecture.dependencies).length,
      observationComplete: object(architecture.observation) && architecture.observation.complete === true
    };
  }
  if (run) {
    if (!object(run.commands) || !object(run.environment)) fail('Invalid run metadata.');
    let recorded = 0;
    for (const key of ['install','run','test','build','deploy']) if (object(run.commands[key])) recorded++;
    result.run = { documentedCommands: recorded, environmentNames: list(run.environment.required).length };
  }
  if (state) {
    result.state = { status: knownState(state.status), built: list(state.built).length, pending: list(state.pending).length, blocked: list(state.blocked).length };
  }
  if (progress) {
    const counts = { todo: 0, doing: 0, done: 0, blocked: 0, other: 0 };
    for (const task of list(progress.tasks)) {
      if (!object(task)) fail('Invalid progress record.');
      const key = TASKS.includes(task.status) ? task.status : 'other';
      counts[key]++;
    }
    result.progress = counts;
  }
  return result;
}
async function inspectMetadata(selectedDirectory) {
  if (typeof selectedDirectory !== 'string' || !path.isAbsolute(selectedDirectory) || path.basename(selectedDirectory) !== '.keel') fail('Select an explicit local .keel directory.');
  const selected = path.resolve(selectedDirectory);
  const original = await fs.lstat(selected);
  if (!original.isDirectory() || original.isSymbolicLink()) fail('Selected .keel directory cannot be a symbolic link.');
  const root = await fs.realpath(selected);
  // In particular, a canonical location must still be the selected metadata folder.
  if (path.basename(root) !== '.keel') fail('Selected directory did not resolve to .keel.');
  const start = await fs.lstat(root);
  if (!start.isDirectory() || !sameFile(original,start)) fail('Selected directory changed.');
  const values = [];
  for (const name of KNOWN) {
    values.push(await readMetadata(root,name));
    const current = await fs.lstat(root);
    if (!current.isDirectory() || current.isSymbolicLink() || !sameFile(start,current)) fail('Selected directory changed during inspection.');
  }
  return dataSummary(...values);
}
function renderSummary(s) {
  const lines = [
    'Keel local metadata overview',
    'Read-only declared metadata; not code verification.',
    'No commands executed. No remote calls or files changed.',
    ''
  ];
  if (s.architecture) lines.push('Architecture', `  Known language labels: ${s.architecture.languages.join(', ') || 'None recognized'}`, `  Declared module count: ${s.architecture.modules}`, `  Declared dependency count: ${s.architecture.dependencies}`, `  Recorded observation complete: ${s.architecture.observationComplete ? 'yes' : 'no'}`, '');
  else lines.push('Architecture metadata unavailable.', '');
  if (s.run) lines.push('Run metadata', `  Documented command plans: ${s.run.documentedCommands}`, `  Declared environment name count: ${s.run.environmentNames}`, '');
  else lines.push('Run metadata unavailable.', '');
  if (s.state) lines.push('State metadata', `  Recorded status: ${s.state.status}`, `  Built / pending / blocked counts: ${s.state.built} / ${s.state.pending} / ${s.state.blocked}`, '');
  else lines.push('State metadata unavailable.', '');
  if (s.progress) lines.push('Progress metadata', `  Todo / doing / done / blocked / other: ${s.progress.todo} / ${s.progress.doing} / ${s.progress.done} / ${s.progress.blocked} / ${s.progress.other}`);
  else lines.push('Progress metadata unavailable.');
  lines.push('', 'File paths, notes, command text, environment names and values, credential-like content, memories, playbooks and links are not displayed.');
  return lines.join('\n');
}
module.exports = { inspectMetadata, renderSummary };
