import { z } from 'zod';
import { AppError } from '../../errors.js';
import { convertProblemBundle, ProblemBundleError } from './catalogue-source.js';
import { findChecker } from './checkers.js';
import { outputsMatch } from './evaluation.js';
import { languageKey, startersSchema } from './languages.js';
import { expectedValueMatches, type Suite } from './drivers.js';
import { validateDrivers, type ProblemSpec, type ProblemTestSuite } from './problem-spec.js';

export const bankExamples = z.array(z.object({
  input: z.string(), output: z.string(), explanation: z.string().optional(),
})).max(10).refine((items) => items.every(({ input, output, explanation }) =>
  input.length <= 20_000 && output.length <= 20_000 && (explanation?.length ?? 0) <= 1000), 'An example exceeds the size limit.');
const authoredCase = z.object({ input: z.record(z.string(), z.json()), expectedOutput: z.json() });
export const bankTests = z.strictObject({
  testcases: z.array(authoredCase).min(1).max(10),
  hiddenTestcases: z.array(authoredCase).min(5).max(15),
});
export const bankSlugs = z.object({ meta: z.object({ slug: z.string() }) });

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return '{' + entries.map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function limitBundleDepth(value: unknown, depth = 0): void {
  if (depth > 32) throw new ProblemBundleError('JSON values cannot be nested more than 32 levels.');
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) limitBundleDepth(item, depth + 1);
  }
}

function exampleInput(text: string) {
  const input = text.trim();
  if (input.startsWith('{')) return JSON.parse(input);
  // Convert name = JSON notation while leaving quoted JSON strings untouched.
  return JSON.parse('{' + input.replace(/"(?:\\.|[^"\\])*"|([\w$]+)\s*=/g,
    (token, key?: string) => key ? JSON.stringify(key) + ':' : token) + '}');
}

function validateCases(spec: ProblemTestSuite, examples: z.infer<typeof bankExamples>) {
  const byInput = new Map<string, ProblemSpec['visible'][number]>();
  const publicInputs = new Set(spec.visible.map(({ input }) => canonical(input)));
  const checker = spec.checker && findChecker(spec.checker);
  const matches = (test: ProblemSpec['visible'][number], actual: unknown) => checker
    ? checker(test.input, test.expected, actual)
    : outputsMatch(canonical(test.expected), canonical(actual), spec.comparisonMode);
  for (const [group, tests] of [['testcases', spec.visible], ['hiddenTestcases', spec.hidden]] as const) {
    for (const [index, test] of tests.entries()) {
      const key = canonical(test.input);
      const previous = byInput.get(key);
      if (!expectedValueMatches(spec, test.input, test.expected) ||
        (checker && !matches(test, test.expected)) || (previous && !matches(previous, test.expected))) {
        throw new ProblemBundleError(group + '.' + index + '.expectedOutput: This output is inconsistent for the given input.');
      }
      byInput.set(key, test);
    }
  }
  for (const [index, example] of examples.entries()) {
    try {
      const input = exampleInput(example.input);
      const actual = JSON.parse(example.output);
      limitBundleDepth(input);
      limitBundleDepth(actual);
      const key = canonical(input);
      if (publicInputs.has(key) && matches(byInput.get(key)!, actual)) continue;
    } catch { /* Invalid example syntax is reported without echoing test data. */ }
    throw new ProblemBundleError('examples.' + index + ': Match a public test input and output using JSON values.');
  }
}

export function parseBankBundle(input: unknown) {
  limitBundleDepth(input);
  const { referenceSolutions, ...bundle } = z.record(z.string(), z.unknown()).parse(input);
  const { spec, examples, excludedLanguages } = convertProblemBundle(bundle, true);
  if (excludedLanguages.length) throw new ProblemBundleError('Incompatible starters: ' + excludedLanguages.join(', ') + '.');
  const solutions = startersSchema.safeParse(referenceSolutions === undefined ? {} : referenceSolutions);
  if (!solutions.success || Object.entries(solutions.data).some(([language, code]) =>
    !spec.starters[languageKey.parse(language)] || !code.trim())) {
    throw new ProblemBundleError('referenceSolutions: Supply nonempty code only for languages with a starter.');
  }
  validateCases(spec, examples);
  return { spec, examples, solutions: solutions.data };
}

export function updatedBankTests(contract: Suite & { starters: ProblemSpec['starters'] }, tests: z.infer<typeof bankTests>, examples: z.infer<typeof bankExamples>) {
  const normalize = ({ input, expectedOutput }: z.infer<typeof authoredCase>) => ({ input, expected: expectedOutput });
  const spec = { ...contract, visible: tests.testcases.map(normalize), hidden: tests.hiddenTestcases.map(normalize) };
  const order = spec.designContract ? ['operations', 'arguments'] : spec.parameterOrder;
  for (const { input } of [...spec.visible, ...spec.hidden]) {
    if (Object.keys(input).length !== order.length || order.some((key) => !Object.hasOwn(input, key))) {
      throw new AppError(400, 'INVALID_BUNDLE', 'Test inputs must use the original parameter names.');
    }
  }
  validateCases(spec, examples);
  validateDrivers(spec);
  return spec;
}
