import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../src/features/practice/solver-format.ts', import.meta.url))],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
});

const module = { exports: {} };
new Function('module', 'exports', compiled.outputFiles[0].text)(module, module.exports);
const {
  EMPTY_FIELD_MESSAGE, EXPECTED_INVALID_MESSAGE, INVALID_LITERAL_MESSAGE,
  buildInputObject, expectedError, fieldError, fieldsFromInput, formatExampleInput,
  formatExampleOutput, inputParameterNames, parseExpectedOutput, rawInputError,
} = module.exports;

function roundTrip(raw) {
  const names = inputParameterNames([{ input: raw }]);
  const fields = fieldsFromInput(raw, names);
  const built = buildInputObject(fields);
  assert.equal(built.ok, true, 'fields should build for ' + raw);
  assert.deepEqual(built.value, JSON.parse(raw));
  return { names, fields, built };
}

test('single-parameter cases render LeetCode style and round-trip', () => {
  const { names, fields } = roundTrip('{"n":2}');
  assert.deepEqual(names, ['n']);
  assert.deepEqual(fields, [{ name: 'n', value: '2' }]);
  assert.equal(formatExampleInput('{"n":2}'), 'n = 2');
  assert.equal(formatExampleOutput('2'), '2');
});

test('multiple parameters keep API order and round-trip', () => {
  const raw = '{"nums":[2,7,11,15],"target":9}';
  const { names } = roundTrip(raw);
  assert.deepEqual(names, ['nums', 'target']);
  assert.equal(formatExampleInput(raw), 'nums = [2,7,11,15], target = 9');
  assert.equal(formatExampleOutput('[0,1]'), '[0,1]');
});

test('nested arrays round-trip', () => {
  const raw = '{"matrix":[[1,2,3],[4,5,6],[7,8,9]]}';
  roundTrip(raw);
  assert.equal(formatExampleInput(raw), 'matrix = [[1,2,3],[4,5,6],[7,8,9]]');
});

test('strings, booleans, and null round-trip as code literals', () => {
  const raw = '{"s":"A man, a plan, a canal: Panama","flag":true,"missing":null}';
  const { fields } = roundTrip(raw);
  assert.deepEqual(fields, [
    { name: 's', value: '"A man, a plan, a canal: Panama"' },
    { name: 'flag', value: 'true' },
    { name: 'missing', value: 'null' },
  ]);
  assert.equal(
    formatExampleInput(raw),
    's = "A man, a plan, a canal: Panama", flag = true, missing = null',
  );
  assert.equal(formatExampleOutput('"abc"'), '"abc"');
});

test('escaped strings survive the field round-trip', () => {
  const raw = JSON.stringify({ s: 'line\n"quoted"\\tail' });
  const { fields } = roundTrip(raw);
  assert.equal(fields[0].value, '"line\\n\\"quoted\\"\\\\tail"');
});

test('design problems expose operations and arguments as separate fields', () => {
  const raw = '{"operations":["MyHashMap","put","get"],"arguments":[[],[1,1],[1]]}';
  const { names } = roundTrip(raw);
  assert.deepEqual(names, ['operations', 'arguments']);
  assert.equal(formatExampleInput(raw), 'operations = ["MyHashMap","put","get"], arguments = [[],[1,1],[1]]');
  assert.equal(formatExampleOutput('[null,null,1]'), '[null,null,1]');
});

test('tree and linked-list inputs use their single parameter name', () => {
  const tree = '{"root":[4,2,7,1,3,6,9]}';
  assert.deepEqual(inputParameterNames([{ input: tree }]), ['root']);
  roundTrip(tree);
  assert.equal(formatExampleInput(tree), 'root = [4,2,7,1,3,6,9]');

  const list = '{"head":[1,2,3,4,5]}';
  assert.deepEqual(inputParameterNames([{ input: list }]), ['head']);
  roundTrip(list);
  assert.equal(formatExampleInput(list), 'head = [1,2,3,4,5]');
});

test('negative, decimal, and large numbers round-trip by value', () => {
  const raw = '{"a":-3,"b":2.5,"c":1000}';
  const { fields } = roundTrip(raw);
  assert.deepEqual(fields.map((field) => field.value), ['-3', '2.5', '1000']);
});

test('parameter names are the ordered union across public cases', () => {
  assert.deepEqual(inputParameterNames([
    { input: '{"a":1,"b":2}' },
    { input: '{"a":3,"b":4,"c":5}' },
  ]), ['a', 'b', 'c']);
  assert.deepEqual(fieldsFromInput('{"a":1}', ['a', 'b']), [
    { name: 'a', value: '1' },
    { name: 'b', value: '' },
  ]);
});

test('empty fields and invalid literals fail build with per-field messages', () => {
  const built = buildInputObject([{ name: 'n', value: '' }, { name: 'nums', value: 'not json' }]);
  assert.equal(built.ok, false);
  assert.equal(built.errors.n, EMPTY_FIELD_MESSAGE);
  assert.equal(built.errors.nums, INVALID_LITERAL_MESSAGE);
  assert.equal(fieldError('2'), '');
  assert.equal(fieldError('[1,2]'), '');
  assert.equal(fieldError('"abc"'), '');
});

test('the expected output is optional and blank maps to null', () => {
  const blank = parseExpectedOutput('   ');
  assert.equal(blank.ok, true);
  assert.equal(blank.value, null);
  assert.equal(expectedError(''), '');
  assert.deepEqual(parseExpectedOutput('[0,1]'), { ok: true, value: [0, 1] });
  assert.equal(parseExpectedOutput('nope').ok, false);
  assert.equal(parseExpectedOutput('nope').error, EXPECTED_INVALID_MESSAGE);
  assert.equal(expectedError('nope'), EXPECTED_INVALID_MESSAGE);
});

test('non-object inputs fall back to pretty JSON and invalid text is preserved', () => {
  assert.equal(formatExampleInput('[1,2,3]'), '[\n  1,\n  2,\n  3\n]');
  assert.equal(formatExampleInput('not json'), 'not json');
  assert.equal(formatExampleOutput('not json'), 'not json');
  assert.equal(formatExampleInput('{}'), '{}');
  assert.equal(formatExampleOutput('null'), 'null');
  assert.equal(formatExampleOutput('true'), 'true');
});

test('the raw JSON fallback still validates a JSON object', () => {
  assert.equal(rawInputError('{"n":2}'), '');
  assert.match(rawInputError('[1,2]'), /JSON object/);
  assert.match(rawInputError('nope'), /JSON object/);
  assert.match(rawInputError(''), /JSON object/);
});
