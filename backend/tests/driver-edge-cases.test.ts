import { describe, expect, it } from 'vitest';
import { buildProgram, expectedValueMatches } from '../src/modules/practice/drivers.js';
import { evaluateSource } from '../src/modules/practice/evaluation.js';
import { validateDrivers } from '../src/modules/practice/problem-spec.js';

const starter = 'function solve(n) { return n; }';
function suite(overrides: Record<string, unknown> = {}) {
  return {
    functionName: 'solve', parameterOrder: ['n'], comparisonMode: 'EXACT',
    starters: { javascript: starter },
    visible: [{ input: { n: 1 }, expected: 1 }],
    hidden: [{ input: { n: 1 }, expected: 1 }],
    ...overrides,
  } as never;
}

describe('answer checker validation', () => {
  it('rejects a checker that cannot accept the stored expected output', () => {
    expect(() => validateDrivers(suite({ checker: 'decimal-1e-5', visible: [{ input: { n: 1 }, expected: '1' }] })))
      .toThrow(expect.objectContaining({ code: 'CHECKER_CONTRACT' }));
    expect(() => validateDrivers(suite({ checker: 'decimal-1e-5' }))).not.toThrow();
  });

  it('accepts a valid checker output above the old 64 KiB cap and still bounds it', async () => {
    const execute = async () => ({ status: 3, stdout: '1' + ' '.repeat(70_000), stderr: '', compileOutput: '', time: 0.001, memory: 1024 });
    const test = { position: 0, hidden: false, inputJson: '{"n":1}', expectedOutputJson: '1' };
    const accepted = await evaluateSource(execute as never, { checker: 'decimal-1e-5' } as never, test, 'code', 'javascript');
    expect(accepted.verdict).toBe('ACCEPTED');
    const huge = async () => ({ status: 3, stdout: '1' + ' '.repeat(2 * 1024 * 1024), stderr: '', compileOutput: '', time: 0.001, memory: 1024 });
    const rejected = await evaluateSource(huge as never, { checker: 'decimal-1e-5' } as never, test, 'code', 'javascript');
    expect(rejected.verdict).toBe('WRONG_ANSWER');
  });
});

describe('spilled dynamic arguments', () => {
  it('reads stdin without eval or a CommonJS require shim', () => {
    const input = JSON.stringify({ values: Array.from({ length: 5000 }, (_, index) => index) });
    const program = buildProgram('javascript', suite({ parameterOrder: ['values'] }) as never, input, starter, '0');
    expect(program.source).toContain('typeof require === "function"');
    expect(program.source).toContain('process.getBuiltinModule("node:fs")');
    expect(program.source).not.toContain('eval(');
    expect(program.stdin.endsWith('\n')).toBe(true);
    expect(JSON.parse(program.stdin)).toEqual([JSON.parse(input).values]);
  });
});

describe('node value expectations', () => {  it('validates a tree-result expectation as the emitted scalar value', () => {
    const treeResult = { nativeSignature: { args: ['TreeNode'], returns: 'TreeNode', treeResult: 'value' } } as never;
    expect(expectedValueMatches(treeResult, {}, 7)).toBe(true);
    expect(expectedValueMatches(treeResult, {}, null)).toBe(false);
    const listTail = { nativeSignature: { args: ['ListNode', 'ListNode', 'int', 'int', 'int'], returns: 'ListNode', fixture: 'sharedListTail' } } as never;
    expect(expectedValueMatches(listTail, {}, 4)).toBe(true);
    expect(expectedValueMatches(listTail, {}, [1, 2])).toBe(false);
  });
});
