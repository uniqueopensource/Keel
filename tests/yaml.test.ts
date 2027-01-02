import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKeelData, parseStrictJson } from '../src/yaml.ts';
import * as yaml from '../src/yaml.ts';

test('strict JSON supports nested ordinary data and no prototype mutation', () => {
  const doc = { config: { schema_version: 1, enabled: true, refs: ['a', 'b', null] }, count: 0.25 };
  const actual = parseKeelData(JSON.stringify(doc, null, 2));
  assert.deepEqual(actual, doc);
  assert.equal(Object.getPrototypeOf(actual), Object.prototype);
});
test('read realistic block YAML including compact sequence mappings', () => {
  const actual = parseKeelData(`# Explicit project data\nschema_version: 1\ntasks:\n  - id: setup\n    title: Review code\n    status: todo\n    files: [src/main.py, README.md]\n    decisions:\n      - decision-one\n  - id: design\n    title: 'Don''t overwrite'\n    status: doing\n    files: []\n    verified: false\n`);
  assert.deepEqual(actual, { schema_version: 1, tasks: [{ id: 'setup', title: 'Review code', status: 'todo', files: ['src/main.py','README.md'], decisions: ['decision-one'] }, { id: 'design', title: "Don't overwrite", status: 'doing', files: [], verified: false }] });
});
test('single quoted strings, quoted keys, CRLF, comments and full JSON flow values', () => {
  const s = 'name: "quoted # text" # remove this\r\n"display: key": \'a, b\'\r\nurl: https://example.invalid/path#fragment\r\nquote: It\'s a note # comment\r\nobjects: [{"nested": [1,2]}]\r\n';
  assert.deepEqual(parseKeelData(s), {name:'quoted # text','display: key':'a, b',url:'https://example.invalid/path#fragment',quote:"It's a note",objects:[{nested:[1,2]}]});
});
test('flat YAML flow list supports common scalar values and quoted commas', () => {
  assert.deepEqual(parseKeelData('[web, api, "x,y", \'Don\'\'t\', 42, true, null]'), ['web','api','x,y',"Don't",42,true,null]);
  assert.deepEqual(parseKeelData('members: [web, api] # owners\nempty: {}\nflags: []\n'), {members:['web','api'],empty:{},flags:[]});
});
test('YAML-specific implicit types are retained as text', () => {
  assert.deepEqual(parseKeelData('date: 2026-12-24\nyesno: yes\nonoff: off\noctal: 012\nhex: 0x10\nspecial: .inf\nfloat: 1.25\nboolean: true\nnone: null\n'), {date:'2026-12-24',yesno:'yes',onoff:'off',octal:'012',hex:'0x10',special:'.inf',float:1.25,boolean:true,none:null});
});
test('duplicate keys are rejected in block, quoted, compact and nested JSON objects', () => {
  const invalid = ['a: 1\na: 2', 'a: 1\n"a": 2', 'tasks:\n  - id: a\n    id: b', '{"a":1,"a":2}', '{"x":{"y":1,"y":2}}', 'a: {"x":1,"\\u0078":2}', '[{"a":1,"a":2}]'];
  for (const doc of invalid) assert.throws(() => parseKeelData(doc), /duplicate|nested YAML/);
});
test('reject anchors, aliases, custom tags, merge keys, directives and multi-documents', () => {
  for (const doc of ['a: &anchor\nb: *anchor', 'a: *alias', 'a: !custom x','a: !','a: &','a: *', 'a: |\n  text', 'a: >\n  text', '<<: {}', '"<<": {}', 'a: 1\n---\nb: 2','---\na: 1', 'a: 1\n...', '%YAML 1.2\na: 1','%TAG ! something\na: 1']) assert.throws(() => parseKeelData(doc));
});
test('dangerous object keys and fabricated nested flow mappings are rejected', () => {
  for(const doc of ['__proto__: x','constructor: x','"prototype": x','{"\\u005f_proto__": {"polluted":true}}', '{"__proto__":{"polluted":true}}', 'a: [{x: true}]','a: [one, {"constructor":{}}]', 'a: {x: y}']) assert.throws(() => parseKeelData(doc));
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});
test('malformed indentation, incomplete values, tabs and malformed collections fail closed', () => {
  for(const doc of [' root: x','a:\nnext: x','a: 1\n  wrong: 2','a:\n  - one\n  key: value','a:\n\tkey: value','a: [one, ]','a: [one,,two]','a: [one, "wrong\\]','a: "unfinished','a: \'unfinished','a: 1\nb:', '{"a":1,}', 'a: 1\rnext: 2','a: x\x00y', '[x\x00y]']) assert.throws(() => parseKeelData(doc));
});
test('bounds for deeply nested data, oversize documents and unsafe integer values', () => {
  for(const doc of ['['.repeat(33)+'0'+']'.repeat(33),'x: '+'y'.repeat(1024*1024),'{"a":9007199254740993}','a: 1e999','a: ['+'0,'.repeat(10000)+'0]','"'+ 'a'.repeat(257)+'": true']) assert.throws(() => parseKeelData(doc));
});
test('errors do not echo the source or supplied data', () => {
  assert.throws(() => parseKeelData('a: "fictional-value-without-closing-quote'), e=>e instanceof Error && !e.message.includes('fictional-value'));
});

test('sequences starting at the same indent as their parent key parse like indented sequences', () => {
  const sameIndent = parseKeelData(
    'schema_version: 1\nowners:\n- path: main.py\n  owner: team\nextra: true\n',
  );
  const indented = parseKeelData(
    'schema_version: 1\nowners:\n  - path: main.py\n    owner: team\nextra: true\n',
  );
  assert.deepEqual(sameIndent, indented);
  assert.deepEqual(sameIndent, {
    schema_version: 1,
    owners: [{ path: 'main.py', owner: 'team' }],
    extra: true,
  });
  assert.throws(() => parseKeelData('owners:\nother: 1\n'), /missing nested value/);
});

test('JSON-only mode never accepts YAML-shaped manifests or relaxed flow syntax', () => {
  for(const doc of ['name: fixture', '[web, api]', '{"a":1,"a":2}', '{"a":1,}']) {
    assert.throws(() => parseStrictJson(doc));
    assert.throws(() => parseKeelData(doc,{jsonOnly:true}));
  }
  assert.deepEqual(parseStrictJson('{"a":[1,"two"]}'),{a:[1,'two']});
});

test('unsupported block YAML reports its original physical line without echoing values', () => {
  const cases: Array<[string,number]> = [
    ['# note\r\n\r\na: &fictional-anchor\r\n',3],
    ['a: true\n# note\n  bad: false\n',3],
    ['a: 1\n\na: 2\n',3],
    ['tasks:\n  - id: first\n    # note\n    id: second\n',4],
    ['a: [one, "fictional-unfinished]\n',1],
    ['a: 1\n# note\n\tkey: x\n',3],
    ['a: true\n# note\n---\n',3],
    ['a: {"nested": }\n',1],
    ['\n{\n  "a": 1,\n  "a": 2\n}\n',4],
    ['\n[\n  1,\n  &fictional-anchor\n]\n',4],
  ];
  for(const [source,line] of cases) assert.throws(()=>parseKeelData(source),e=>
    e instanceof Error && new RegExp(`line ${line}\\b`).test(e.message)
      && !e.message.includes('fictional'),`expected physical line ${line}`);
});

test('comment metadata comes only from recognized block comments, not hashes inside scalar data', () => {
  const source=`name: "quoted # text"\r\nurl: https://example.invalid/path#fragment\r\nkey: 'Don''t # remove' # comment\r\n`;
  assert.deepEqual(yaml.parseKeelDataWithComments(source),{
    value:{name:'quoted # text',url:'https://example.invalid/path#fragment',key:"Don't # remove"},firstCommentLine:3
  });
  assert.equal(yaml.parseKeelDataWithComments('\n# note\nkey: example').firstCommentLine,2);
  assert.equal(yaml.parseKeelDataWithComments('key: "literal # text"\nurl: https://example.invalid/path#fragment').firstCommentLine,undefined);
  assert.equal(yaml.parseKeelDataWithComments('{"name":"literal # text"}').firstCommentLine,undefined);
  assert.throws(()=>yaml.parseKeelDataWithComments('# note\nname: value',{jsonOnly:true}));
});
