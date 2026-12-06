import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildDriver, buildProgram, spillChars, spillItems, type Suite } from '../src/modules/practice/drivers.js';
import { fixtureEdgeCases, specialDrivers } from './special-driver-fixtures.js';
import { inferSignature, matchingStarter } from '../src/modules/practice/catalogue-signatures.js';
import { checkWeightedOutput, weightedSampleCount } from '../src/modules/practice/weighted-sampling.js';

function run(suite: Suite, input: Record<string, unknown>, code: string) {
  let stdout: string | undefined;
  runInNewContext(buildDriver('javascript', suite, JSON.stringify(input), code), {
    console: { log: (value: string) => { stdout = value; } },
  }, { timeout: 1_000 });
  return JSON.parse(stdout!);
}

const references: Suite = {
  functionName: 'byIdentity', parameterOrder: ['target', 'root'], comparisonMode: 'EXACT',
  nativeSignature: {
    args: ['int', 'TreeNode'], returns: 'TreeNode',
    treeReferences: [{ argument: 0, root: 1 }], treeResult: 'value',
  },
};

describe('weighted indices', () => {
  it('takes a weighted distribution and rejects a uniform, malformed, or out-of-range sample', () => {
    const plan = { method: 'draw', weights: [3, 1] };
    const output = (indices: number[]) => checkWeightedOutput(JSON.stringify(indices), plan).passed;
    const indices = (zeroCount: number) => Array.from({ length: weightedSampleCount }, (_, i) => i < zeroCount ? 0 : 1);
    expect(output(indices(weightedSampleCount * 3 / 4))).toBe(true);
    expect(output(indices(weightedSampleCount / 2))).toBe(false);
    expect(output(indices(weightedSampleCount))).toBe(false);
    expect(output([0, 1, 1])).toBe(false);
    expect(output([...indices(weightedSampleCount * 3 / 4).slice(0, -1), 2])).toBe(false);
    expect(checkWeightedOutput('not JSON', plan).passed).toBe(false);
  });
});

describe('advanced execution contracts', () => {
  it('passes the selected node from the same tree and projects the returned value', () => {
    const code = 'function byIdentity(target, root) { return target === root.right ? root : null; }';
    expect(run(references, { root: [17, null, 2], target: 2 }, code)).toBe(17);
    expect(run(references, { root: [17, null, 2], target: 17 }, code)).toBeNull();
  });

  it('rejects unavailable or ambiguous node selectors before execution', () => {
    const code = 'function byIdentity() {}';
    for (const input of [{ root: [17], target: 2 }, { root: [1, 2, 2], target: 2 }]) {
      expect(() => buildDriver('javascript', references, JSON.stringify(input), code)).toThrow(expect.objectContaining({ code: 'SUITE_INVALID' }));
    }
  });

  it('compares the restored tree while allowing the codec to choose its own text format', () => {
    const suite: Suite = {
      functionName: 'save', parameterOrder: ['root'], comparisonMode: 'EXACT',
      nativeSignature: { args: ['TreeNode'], returns: 'TreeNode', treeCodec: { deserialize: 'load', className: 'Codec' } },
    };
    const code = 'function save(node) { return "v1|" + JSON.stringify(node); }\nfunction load(text) { return JSON.parse(text.slice(3)); }';
    expect(run(suite, { root: [4, null, 7, -3] }, code)).toEqual([4, null, 7, -3]);
    expect(run(suite, { root: [] }, code)).toEqual([]);
  });

  it('emits Java array values without java.lang.reflect so any judge can compile it', () => {
    const suite: Suite = {
      functionName: 'doubleAll', parameterOrder: ['values'], comparisonMode: 'EXACT',
      nativeSignature: { args: ['int[]'], returns: 'int[]' },
    };
    const code = 'class Solution {\n  public int[] doubleAll(int[] values) {\n    int[] out = new int[values.length];\n    for (int i = 0; i < values.length; i++) out[i] = values[i] * 2;\n    return out;\n  }\n}';
    const javaSource = buildDriver('java', suite, JSON.stringify({ values: [1, 2] }), code);
    expect(javaSource).not.toContain('java.lang.reflect');
    expect(javaSource).toContain('static Object[] boxed(Object v)');
  });

  it('converts arrays for Java parameters the learner declares as List, and leaves arrays alone', () => {
    const suite: Suite = {
      functionName: 'accountsMerge', parameterOrder: ['accounts', 'limit'], comparisonMode: 'EXACT',
      nativeSignature: { args: ['string[][]', 'int'], returns: 'int' },
    };
    const input = JSON.stringify({ accounts: [['John', 'a@x']], limit: 1 });
    const asList = buildDriver('java', suite, input,
      'class Solution {\n  public int accountsMerge(List<List<String>> accounts, final int limit) { return accounts.size(); }\n}');
    expect(asList).toContain('solution.accountsMerge(PracticeLists.of(_practice_arg_0), _practice_arg_1)');
    expect(asList).toContain('static List<List<String>> of(String[][] a)');
    const generic = buildDriver('java', suite, input,
      'class Solution {\n  public int accountsMerge(java.util.List<java.util.List<String>> accounts, int limit) { return 0; }\n}');
    expect(generic).toContain('PracticeLists.of(_practice_arg_0)');
    const asArray = buildDriver('java', suite, input,
      'class Solution {\n  public int accountsMerge(String[][] accounts, int limit) { return accounts.length; }\n}');
    expect(asArray).toContain('solution.accountsMerge(_practice_arg_0, _practice_arg_1)');
    expect(asArray).not.toContain('class PracticeLists');
  });
});


describe('special grader inputs', () => {
  it.each([...specialDrivers, ...fixtureEdgeCases])('generates the $name fixture', ({ suite, input, code, output }) => {
    expect(run(suite, input, code.javascript)).toEqual(output);
  });

  it('rejects out-of-range selectors and inconsistent graph or shared-tail inputs', () => {
    const bad = [
      { index: 0, input: { count: 2, first: 9 } },
      { index: 1, input: { head: [9], position: 1 } },
      { index: 2, input: { left: [4, 8], right: [5, 8], intersect: 4, skipLeft: 0, skipRight: 1 } },
      { index: 4, input: { word: 4294967296 } },
      { index: 5, input: { edges: [[3], [1]] } },
    ];
    for (const { index, input } of bad) {
      const { suite, code } = specialDrivers[index]!;
      expect(() => buildDriver('javascript', suite, JSON.stringify(input), code.javascript))
        .toThrow(expect.objectContaining({ code: 'SUITE_INVALID' }));
    }
  });
});

describe('large inputs on stdin', () => {
  const suite: Suite = {
    functionName: 'countPairs', parameterOrder: ['nums', 'target'], comparisonMode: 'EXACT',
    nativeSignature: { args: ['int[]', 'int'], returns: 'int' },
  };
  const nums = Array.from({ length: Math.max(spillItems + 1, spillChars / 2) }, (_, i) => i - 500);
  const input = JSON.stringify({ nums, target: 7 });
  const newline = String.fromCharCode(10);

  it('moves a long int[] to stdin in native drivers and keeps small inputs inline', () => {
    for (const language of ['java', 'cpp', 'c'] as const) {
      const program = buildProgram(language, suite, input, 'int countPairs() { return 0; }');
      expect(program.stdin).toBe([nums.length, ...nums, 7].join(newline) + newline);
      expect(program.source.length).toBeLessThan(10_000);
    }
    const small = buildProgram('java', suite, JSON.stringify({ nums: [1, 2], target: 3 }), 'class Solution {}');
    expect(small.stdin).toBe('');
    expect(small.source).toContain('new int[]{1, 2}');
    expect(small.source).not.toContain('class PracticeInput');
  });

  it('moves nested arrays with many values to stdin even when the inline source is small', () => {
    const grid: Suite = {
      functionName: 'minCostConnectPoints', parameterOrder: ['points'], comparisonMode: 'EXACT',
      nativeSignature: { args: ['int[][]'], returns: 'int' },
    };
    const points = Array.from({ length: Math.ceil(spillItems / 2) }, (_, i) => [i, i % 7]);
    for (const language of ['java', 'cpp', 'c'] as const) {
      const program = buildProgram(language, grid, JSON.stringify({ points }), 'int minCostConnectPoints() { return 0; }');
      expect(program.stdin.length).toBeGreaterThan(0);
      expect(program.source).not.toContain('{' + points.at(-1)!.join(', ') + '}');
    }
    const small = buildProgram('cpp', grid, JSON.stringify({ points: [[0, 0], [1, 1]] }), 'int minCostConnectPoints() { return 0; }');
    expect(small.stdin).toBe('');
  });

  it('reads the whole argument list from stdin in dynamic drivers past the threshold', () => {
    const program = buildProgram('javascript', suite, input, 'function countPairs(nums, target) { return nums.length + target; }');
    expect(program.stdin).toBe(JSON.stringify([nums, 7]) + newline);
    let stdout: string | undefined;
    runInNewContext(program.source, {
      JSON,
      console: { log: (value: string) => { stdout = value; } },
      process: { getBuiltinModule: () => ({ readFileSync: () => program.stdin }) },
    }, { timeout: 1_000 });
    expect(JSON.parse(stdout!)).toBe(nums.length + 7);
    const python = buildProgram('python', suite, input, ['class Solution:', '    def countPairs(self, nums, target): return 0'].join(newline));
    expect(python.source).toContain("__import__('sys').stdin.read()");
    expect(buildDriver('python', suite, JSON.stringify({ nums: [1], target: 1 }), 'x = 1')).not.toContain('stdin');
  });
});

describe('string-list codec', () => {
  const starters = {
    cpp: 'class Solution {\npublic:\n    string encode(vector<string>& strs) { return ""; }\n    vector<string> decode(string s) { return {}; }\n};',
    python: 'class Solution:\n    def encode(self, strs):\n        pass\n\n    def decode(self, s):\n        pass',
  };

  it('infers an encode/decode round trip and grades the decoded list', () => {
    const signature = inferSignature('encode', starters, ['strs'], [{ input: { strs: ['a'] }, expected: ['a'] }], {});
    expect(signature).toEqual({ args: ['string[]'], returns: 'string[]', treeCodec: { deserialize: 'decode', className: 'Solution' } });
    const suite: Suite = { functionName: 'encode', parameterOrder: ['strs'], comparisonMode: 'EXACT', nativeSignature: signature };
    const code = 'function encode(strs) { return strs.map((s) => s.length + "#" + s).join(""); }\n' +
      'function decode(s) { const out = []; for (let i = 0; i < s.length;) { const j = s.indexOf("#", i); const n = Number(s.slice(i, j)); out.push(s.slice(j + 1, j + 1 + n)); i = j + 1 + n; } return out; }';
    expect(run(suite, { strs: ['we', 'say', ':', '#yes'] }, code)).toEqual(['we', 'say', ':', '#yes']);
    expect(buildDriver('java', suite, JSON.stringify({ strs: ['x'] }), 'class Solution {}')).toContain('emit(solution.decode(solution.encode(');
    expect(buildDriver('c', suite, JSON.stringify({ strs: ['x'] }), '')).toContain('decode(_practice_encoded ? _practice_encoded');
  });

  it('requires the decoder in every starter', () => {
    const signature = inferSignature('encode', starters, ['strs'], [], {})!;
    expect(matchingStarter('typescript', 'function encode(strs: string[]): string { return ""; }', 'encode', signature, undefined, {})).toBe(false);
    expect(matchingStarter('typescript', 'function encode(strs: string[]): string { return ""; }\nfunction decode(s: string): string[] { return []; }',
      'encode', signature, undefined, {})).toBe(true);
    expect(matchingStarter('c', 'char* encode(char** strs, int strsSize) { return ""; }', 'encode', signature, undefined, {})).toBe(false);
    expect(matchingStarter('c', 'char* encode(char** strs, int strsSize) { return ""; }\nchar** decode(char* s, int* returnSize) { return 0; }',
      'encode', signature, undefined, {})).toBe(true);
  });
});
