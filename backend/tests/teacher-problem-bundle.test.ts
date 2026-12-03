import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { convertProblemBundle, ProblemBundleError } from '../src/modules/practice/catalogue-source.js';

const template = () => JSON.parse(readFileSync(new URL('../../frontend/public/teacher-problem-template.json', import.meta.url), 'utf8'));

it('converts the downloadable template using the inferred signature and all six languages', () => {
  const { spec, excludedLanguages } = convertProblemBundle(template());
  expect(spec).toMatchObject({
    slug: 'count-vowels', parameterOrder: ['word'], nativeSignature: { args: ['string'], returns: 'int' },
    difficulty: 'EASY', contestOnly: true, comparisonMode: 'EXACT',
    visible: [{ input: { word: 'Blue sky' }, expected: 2 }, { input: { word: '' }, expected: 0 }],
  });
  expect(spec.hidden).toHaveLength(3);
  expect(Object.keys(spec.starters).sort()).toEqual(['c', 'cpp', 'java', 'javascript', 'python', 'typescript']);
  expect(excludedLanguages).toEqual([]);
});

it.each([
  ['missing description', (bundle) => { delete bundle.description; }, /description:.*string/i],
  ['invalid difficulty', (bundle) => { bundle.meta.difficulty = 'Expert'; }, /meta\.difficulty:.*Easy/i],
  ['visibility override', (bundle) => { bundle.meta.visibility = 'public'; }, /meta:.*visibility/i],
  ['starter missing the function', (bundle) => { bundle.starter = { cpp: 'int other(std::string word) { return 0; }' }; }, /starter:.*countVowels/i],
  ['mismatched parameters', (bundle) => { bundle.hiddenTestcases[0].input = { text: 'AEIOU' }; }, /hiddenTestcases\.0\.input:.*parameter keys/i],
  ['wrong parameter type', (bundle) => { bundle.hiddenTestcases[0].input = { word: 42 }; }, /hiddenTestcases\.0:.*incompatible/i],
  ['too many visible cases', (bundle) => { bundle.testcases = Array(11).fill(bundle.testcases[0]); }, /testcases:.*10/i],
  ['too many hidden cases', (bundle) => { bundle.hiddenTestcases = Array(16).fill(bundle.hiddenTestcases[0]); }, /hiddenTestcases:.*15/i],
] as Array<[string, (bundle: any) => void, RegExp]>)('explains %s', (_label, change, message) => {
  const bundle = template();
  change(bundle);
  expect(() => convertProblemBundle(bundle)).toThrow(ProblemBundleError);
  expect(() => convertProblemBundle(bundle)).toThrow(message);
});

it('reports an incompatible starter when another language still works', () => {
  const bundle = template();
  bundle.starter.python = 'def wrong_function(word):\n    return 0';
  const { spec, excludedLanguages } = convertProblemBundle(bundle);
  expect(spec.starters.python).toBeUndefined();
  expect(excludedLanguages).toEqual(['python']);
});

it('infers a class contract and normalizes cases without a constructor result', () => {
  const { spec } = convertProblemBundle({
    meta: { slug: 'ticket-roll', title: 'Ticket roll', difficulty: 'Easy', topic: 'Classes', functionName: 'TicketRoll',
      operationSequence: { enabled: true, resultMode: 'all' } },
    description: 'Track the number of tickets on a roll.', constraints: [], hints: [], examples: [],
    testcases: [{ input: { operations: ['TicketRoll', 'take', 'remaining'], arguments: [[7], [2], []] }, expectedOutput: [null, 5] }],
    hiddenTestcases: [{ input: { initial: 15, ops: [['take', 10], ['remaining']] }, expectedOutput: [null, 5] }],
    starter: { cpp: 'class TicketRoll {\npublic:\n TicketRoll(int count) {}\n void take(int count) {}\n int remaining() { return 0; }\n};' },
  });
  expect(spec.designContract).toMatchObject({
    className: 'TicketRoll', resultMode: 'all', includeConstructor: false,
    signatures: { constructorArgs: ['int'], methods: { take: { args: ['int'], returns: 'void' }, remaining: { args: [], returns: 'int' } } },
  });
  expect(spec.hidden[0]!.input).toEqual({ operations: ['TicketRoll', 'take', 'remaining'], arguments: [[15], [10], []] });
});


it('round-trips the nested mode and preserves absence of the checker for legacy specs', () => {
  const original = convertProblemBundle(template()).spec;
  expect(JSON.stringify(original)).not.toContain('"checker"');
  const bundle = template();
  bundle.meta.comparisonMode = 'unordered-nested';
  bundle.meta.checker = 'decimal-1e-5';
  expect(convertProblemBundle(bundle).spec).toMatchObject({ comparisonMode: 'UNORDERED_NESTED', checker: 'decimal-1e-5' });
});

it.each(['not-registered', 'toString', '__proto__'])('rejects the unknown checker %s', (name) => {
  const bundle = template();
  bundle.meta.checker = name;
  expect(() => convertProblemBundle(bundle)).toThrow(/meta\.checker: Unknown answer checker/);
});
