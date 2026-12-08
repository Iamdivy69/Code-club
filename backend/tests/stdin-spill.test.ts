import { existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { buildProgram, type Suite, type Value } from '../src/modules/practice/drivers.js';

const largeText = 'a\n\r\t\\"é🙂'.repeat(3_000);
const values = Array.from({ length: 4_500 }, (_, i) => -1_000_000_000 + i);
const chars = Array.from({ length: 11_000 }, () => '\n');
const cases: [string, Value][] = [
  ['int', -2_147_483_648], ['uint32', 4_294_967_295], ['long', Number.MAX_SAFE_INTEGER],
  ['double', 5e-324], ['bool', true], ['char', '\r'], ['string', largeText],
  ['int[]', values], ['int[][]', [[], values]], ['char[]', chars], ['char[][]', [[], chars]],
  ['string[]', ['', largeText]], ['string[][]', [[], [largeText]]], ['ListNode', values],
  ['TreeNode', [values[0]!, null, ...values.slice(1)]],
  ['GraphNode', [[...Array<number>(15_000).fill(2)], [1]]],
  ['ListNode[]', [[], values]],
];

function decode(bytes: Buffer) {
  let offset = 0;
  function number() {
    const end = bytes.indexOf(10, offset);
    if (end < 0) throw new Error('Missing numeric token');
    const value = Number(bytes.toString('ascii', offset, end));
    offset = end + 1;
    return value;
  }
  function read(type: string): Value {
    if (type === 'string' || type === 'char') {
      const size = number();
      const value = bytes.toString('utf8', offset, offset + size);
      offset += size;
      return value;
    }
    if (type.endsWith('[]')) return Array.from({ length: number() }, () => read(type.slice(0, -2)));
    if (type === 'GraphNode') return read('int[][]');
    if (type === 'ListNode') return read('int[]');
    if (type === 'TreeNode') return (read('long[]') as number[]).map((n) => n === 2_147_483_648 ? null : n);
    return type === 'bool' ? number() === 1 : number();
  }
  return { read, done: () => offset === bytes.length };
}

describe.each(['java', 'cpp', 'c'] as const)('%s native stdin', (language) => {
  it.each(cases)('spills and round-trips %s', (type, value) => {
    // Scalars use a second, oversized argument to trigger the same spill path.
    const padded = ['int', 'uint32', 'long', 'double', 'bool', 'char'].includes(type);
    const suite: Suite = { functionName: 'check', parameterOrder: padded ? ['value', 'padding', 'after'] : ['value', 'after'],
      comparisonMode: 'EXACT', nativeSignature: { args: padded ? [type, 'string', 'int'] : [type, 'int'], returns: 'int' } };
    const input = JSON.stringify({ value, ...(padded && { padding: largeText }), after: -21 });
    const { source, stdin } = buildProgram(language, suite, input, '');
    expect(Buffer.byteLength(source)).toBeLessThan(40_000);
    expect(stdin).not.toBe('');
    const inputReader = decode(Buffer.from(stdin));
    expect(inputReader.read(type)).toEqual(value);
    if (padded) expect(inputReader.read('string')).toEqual(largeText);
    expect(inputReader.read('int')).toBe(-21);
    expect(inputReader.done()).toBe(true);
  });
});

const operations = ['Echo', ...Array.from({ length: 499 }, () => ['set', 'get']).flat()];
const args = [['seed'], ...operations.slice(1).map((name, i) => name === 'set' ? ['\n\r"é\\ ' + i + ':'.repeat(40)] : [])];
const design: Suite = { functionName: 'Echo', parameterOrder: [], comparisonMode: 'EXACT', designContract: {
  className: 'Echo', resultMode: 'all', includeConstructor: false,
  signatures: { constructorArgs: ['string'], methods: { set: { args: ['string'], returns: 'void' }, get: { args: [], returns: 'string' } } },
} };

it.each(['java', 'cpp', 'c'] as const)('streams long %s operation sequences with one branch per method', (language) => {
  const { source, stdin } = buildProgram(language, design, JSON.stringify({ operations, arguments: args }), '');
  expect(source).toContain('case 0:');
  expect(source).toContain('case 1:');
  expect(Buffer.byteLength(source)).toBeLessThan(40_000);
  const inputReader = decode(Buffer.from(stdin));
  expect(inputReader.read('string')).toBe('seed');
  for (const [i, op] of operations.slice(1).entries()) {
    expect(inputReader.read('int')).toBe(op === 'set' ? 0 : 1);
    if (op === 'set') expect(inputReader.read('string')).toBe(args[i + 1]![0]);
  }
  expect(inputReader.done()).toBe(true);
});

it.each(['javascript', 'typescript'] as const)('runs the spilled %s design preserving operation order and void results', (language) => {
  const code = language === 'typescript' ? 'class Echo { constructor(private s: string) {} set(s: string) { this.s = s; } get() { return this.s; } }'
    : 'class Echo { constructor(s) { this.s = s; } set(s) { this.s = s; } get() { return this.s; } }';
  const { source, stdin } = buildProgram(language, design, JSON.stringify({ operations, arguments: args }), code);
  expect(Buffer.byteLength(source)).toBeLessThan(40_000);
  let output: string | undefined;
  runInNewContext(language === 'typescript' ? ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText : source, {
    console: { log: (value: string) => { output = value; } },
    process: { getBuiltinModule: () => ({ readFileSync: () => stdin }) },
  }, { timeout: 1_000 });
  expect(JSON.parse(output!)).toEqual(operations.slice(1).map((name, i) => name === 'set' ? null : args[i]![0]));
});

it('uses the same spilled operation sequence in Python', () => {
  const { source, stdin } = buildProgram('python', design, JSON.stringify({ operations, arguments: args }), 'class Echo: pass');
  expect(Buffer.byteLength(source)).toBeLessThan(40_000);
  expect(JSON.parse(stdin)).toEqual([operations, args]);
  expect(source).toContain("__import__('sys').stdin.read()");
  expect(source).toContain('_practice_obj.set(_practice_values[_practice_i][0])');
});

// The driver must compile both ways: Codebox adds --types node, while the Judge0 fallback may compile
// without Node types. transpileModule alone does not type-check.
function typeErrors(source: string, types: string[] = []) {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, noEmit: true, types };
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, version) => name === 'main.ts' ? ts.createSourceFile(name, source, version) : read(name, version);
  return ts.getPreEmitDiagnostics(ts.createProgram(['main.ts'], options, host)).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

it('type-checks spilled TypeScript function and design drivers with and without Node type definitions', () => {
  expect(existsSync(new URL('../node_modules/@types/node', import.meta.url)), 'backend/node_modules/@types/node is required for the Node-types compile check').toBe(true);
  const fn: Suite = { functionName: 'total', parameterOrder: ['nums'], comparisonMode: 'EXACT' };
  const spilledFn = buildProgram('typescript', fn, JSON.stringify({ nums: values }), 'function total(nums: number[]): number { return nums.length; }');
  expect(spilledFn.stdin).not.toBe('');
  expect(typeErrors(spilledFn.source)).toEqual([]);
  expect(typeErrors(spilledFn.source, ['node'])).toEqual([]);
  const spilledDesign = buildProgram('typescript', design, JSON.stringify({ operations, arguments: args }),
    'class Echo { constructor(private s: string) {} set(s: string) { this.s = s; } get() { return this.s; } }');
  expect(typeErrors(spilledDesign.source)).toEqual([]);
  expect(typeErrors(spilledDesign.source, ['node'])).toEqual([]);
});

it('type-checks a non-spilled TypeScript function driver with and without Node type definitions', () => {
  const linked: Suite = { functionName: 'count', parameterOrder: ['head'], comparisonMode: 'EXACT',
    nativeSignature: { args: ['ListNode'], returns: 'int' } };
  const fn = buildProgram('typescript', linked, JSON.stringify({ head: [1, 2, 3] }), 'function count(head: ListNode | null): number { return 0; }');
  expect(fn.stdin).toBe('');
  expect(typeErrors(fn.source)).toEqual([]);
  expect(typeErrors(fn.source, ['node'])).toEqual([]);
});
