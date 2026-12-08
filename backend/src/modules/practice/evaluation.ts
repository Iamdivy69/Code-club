import type { PracticeVerdict } from '@prisma/client';
import { AppError } from '../../errors.js';
import { judgeMemoryLimitKb, type Execute, type Execution } from './judge.js';
import type { ExecutionPriority } from './execution-queue.js';
import { findChecker } from './checkers.js';
import type { PracticeLanguage } from './contracts.js';
import { buildProgram, type Suite } from './drivers.js';
import { checkWeightedOutput, weightedPlan } from './weighted-sampling.js';

export type TestCase = { position: number; hidden: boolean; inputJson: string; expectedOutputJson: string };


const normalize = (output: string) => output.trim().replace(/\r\n/g, '\n');

export function outputsMatch(expected: string, actual: string, mode: Suite['comparisonMode']) {
  try {
    const left: unknown = JSON.parse(expected);
    const right: unknown = JSON.parse(actual);
    if (mode !== 'EXACT' && Array.isArray(left) && Array.isArray(right)) {
      const innerKey = (values: unknown[]) => JSON.stringify(values.map((value) => JSON.stringify(value)).sort());
      const key = (values: unknown[]) => mode === 'UNORDERED' ? innerKey(values) : JSON.stringify(values.map((value) =>
        Array.isArray(value) ? innerKey(value) : JSON.stringify(value)).sort());
      return key(left) === key(right);
    }
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return normalize(expected) === normalize(actual);
  }
}

export type CaseEvaluation = { verdict: PracticeVerdict; execution: Execution; publicOutput?: string };
export function executionVerdict(execution: Execution): PracticeVerdict {
  if (execution.status === 13 || execution.status < 3 || execution.status > 14) {
    throw new AppError(503, 'JUDGE_UNAVAILABLE', 'The runner did not return a verdict. Try again shortly.');
  }
  const { status, memory, exitSignal, memoryLimitExceeded } = execution;
  if (status === 3) return 'ACCEPTED';
  if (status === 6) return 'COMPILATION_ERROR';
  if (status === 8 && execution.outputLimitExceeded) return 'WRONG_ANSWER';
  // Codebox also maps SIGKILL to status 5. A plain timeout can have high memory use.
  const runtimeFailure = status !== 4 && (status !== 5 || exitSignal === 9);
  if (memoryLimitExceeded || (runtimeFailure && memory !== null && memory >= judgeMemoryLimitKb * 0.95)) {
    return 'MEMORY_LIMIT_EXCEEDED';
  }
  return status === 5 ? 'TIME_LIMIT_EXCEEDED' : 'RUNTIME_ERROR';
}

export async function evaluateSource(execute: Execute, suite: Suite, test: TestCase, source: string, language: PracticeLanguage, stdin = '', priority?: ExecutionPriority): Promise<CaseEvaluation> {
  const execution = await execute(source, language, stdin, priority);
  let verdict = executionVerdict(execution);
  if (verdict === 'ACCEPTED') {
    const sample = weightedPlan(suite.designContract, test.inputJson, test.expectedOutputJson);
    if (sample) {
      const { passed, output } = checkWeightedOutput(execution.stdout, sample);
      return { verdict: passed ? 'ACCEPTED' : 'WRONG_ANSWER', execution, publicOutput: output };
    }
    const passed = suite.checker ? checkerMatches(suite.checker, test, execution.stdout)
      : outputsMatch(test.expectedOutputJson, execution.stdout, suite.comparisonMode);
    if (!passed) verdict = 'WRONG_ANSWER';
  }
  return { verdict, execution };
}

const checkerOutputLimitBytes = (() => {
  const configured = Number(process.env.PRACTICE_CHECKER_OUTPUT_LIMIT_BYTES);
  return Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, 8 * 1024 * 1024) : 1024 * 1024;
})();

function checkerMatches(name: string, test: TestCase, output: string) {
  const checker = findChecker(name);
  if (!checker) throw new AppError(503, 'SUITE_INVALID', 'This problem has an unknown answer checker.');
  if (Buffer.byteLength(output) > checkerOutputLimitBytes) return false;
  let actual: unknown;
  try { actual = JSON.parse(output); } catch { return false; }
  let input: unknown, expected: unknown;
  try { input = JSON.parse(test.inputJson); expected = JSON.parse(test.expectedOutputJson); }
  catch { throw new AppError(503, 'SUITE_INVALID', 'This problem has malformed test data.'); }
  return checker(input as Record<string, unknown>, expected, actual);
}

export function evaluate(execute: Execute, suite: Suite, test: TestCase, code: string, language: PracticeLanguage, priority?: ExecutionPriority) {
  const { source, stdin } = buildProgram(language, suite, test.inputJson, code, test.expectedOutputJson);
  return evaluateSource(execute, suite, test, source, language, stdin, priority);
}

export const verdictLabel = {
  ACCEPTED: 'Accepted',
  WRONG_ANSWER: 'Wrong Answer',
  COMPILATION_ERROR: 'Compilation Error',
  RUNTIME_ERROR: 'Runtime Error',
  TIME_LIMIT_EXCEEDED: 'Time Limit Exceeded',
  MEMORY_LIMIT_EXCEEDED: 'Memory Limit Exceeded',
} as const satisfies Record<PracticeVerdict, string>;

export function publicDiagnostic(item: CaseEvaluation) {
  if (item.verdict === 'ACCEPTED' || item.verdict === 'WRONG_ANSWER') return null;
  if (item.verdict === 'MEMORY_LIMIT_EXCEEDED') return verdictLabel[item.verdict];
  return (item.execution.compileOutput || item.execution.stderr || verdictLabel[item.verdict]).slice(0, 2000);
}
