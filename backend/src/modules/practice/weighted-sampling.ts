import { z } from 'zod';
import { AppError } from '../../errors.js';
import { weightedExpectation } from './contracts.js';

export const weightedExpectationJson = JSON.stringify(weightedExpectation);
export const weightedSampleCount = 8192;
// A weight list larger than this cannot be validated meaningfully by the draw sample: the
// per-index margin would exceed the expected count, so a biased sampler would pass.
const maxWeightOutcomes = 2048;
const falsePositiveRate = 1e-9;

export const weightedSampling = z.object({
  method: z.string().regex(/^[A-Za-z_$][\w$]*$/).max(100),
  weightArgument: z.number().int().nonnegative().max(15),
});

export type WeightedPlan = { method: string; weights: number[] };

const inputs = z.object({
  operations: z.array(z.string()).min(2),
  arguments: z.array(z.array(z.unknown())),
});
const positiveWeights = z.array(z.number().int().min(1).max(100_000)).min(1).max(10_000);

export function isWeightedTest(design: unknown, expectedOutputJson?: string): design is { weightedSampling: unknown } {
  return expectedOutputJson === weightedExpectationJson && typeof design === 'object' && design !== null && 'weightedSampling' in design;
}

export function weightedPlan(design: unknown, inputJson: string, expectedOutputJson?: string): WeightedPlan | null {
  if (!isWeightedTest(design, expectedOutputJson)) return null;
  const sampling = weightedSampling.safeParse(design.weightedSampling);
  let raw: unknown;
  try { raw = JSON.parse(inputJson); } catch { throw new AppError(503, 'SUITE_INVALID', 'The stored test input is invalid.'); }
  const input = inputs.safeParse(raw);
  if (sampling.success && input.success) {
    const { method, weightArgument } = sampling.data;
    const { operations, arguments: args } = input.data;
    const weights = positiveWeights.safeParse(args[0]?.[weightArgument]);
    if (weights.success && weights.data.length <= maxWeightOutcomes && operations.length === args.length &&
        operations.slice(1).every((name) => name === method) && args.slice(1).every((parameters) => parameters.length === 0)) {
      return { method, weights: weights.data };
    }
  }
  throw new AppError(503, 'SUITE_INVALID', 'The weighted test requires positive weights (at most ' + maxWeightOutcomes + ') and calls to its draw method.');
}

export function checkWeightedOutput(actual: string, { weights }: WeightedPlan): { passed: boolean; output: string } {
  let samples: unknown;
  try { samples = JSON.parse(actual); } catch { /* Rejected below. */ }
  if (!Array.isArray(samples) || samples.length !== weightedSampleCount) {
    return { passed: false, output: 'Expected ' + weightedSampleCount + ' integer draws.' };
  }
  const counts = Array.from(weights, () => 0);
  for (const index of samples) {
    if (!Number.isInteger(index) || index < 0 || index >= counts.length) {
      return { passed: false, output: 'A draw returned an invalid index.' };
    }
    counts[index]!++;
  }
  const weightTotal = weights.reduce((total, weight) => total + weight, 0);
  // Two-sided Bernstein bound per index, adjusted across all indices.
  const log = Math.log(2 * weights.length / falsePositiveRate);
  const individual = counts.every((count, i) => {
    const probability = weights[i]! / weightTotal;
    const margin = Math.sqrt(2 * weightedSampleCount * probability * (1 - probability) * log) + 2 * log / 3;
    return Math.abs(count - weightedSampleCount * probability) <= margin;
  });
  // DKW bounds the complete empirical CDF, independent of the number of indices.
  const cdfMargin = Math.sqrt(Math.log(2 / falsePositiveRate) / (2 * weightedSampleCount));
  let observed = 0;
  let expected = 0;
  const cumulative = counts.every((count, index) => {
    observed += count / weightedSampleCount;
    expected += weights[index]! / weightTotal;
    return Math.abs(observed - expected) <= cdfMargin;
  });
  // Distinct outcomes is 1-Lipschitz in each independent draw. McDiarmid detects
  // samplers concentrated on subsets even when those subsets are interleaved.
  const expectedDistinct = weights.reduce((total, weight) =>
    total - Math.expm1(weightedSampleCount * Math.log1p(-weight / weightTotal)), 0);
  const observedDistinct = counts.filter((count) => count > 0).length;
  const distinctMargin = Math.sqrt(weightedSampleCount * Math.log(1 / falsePositiveRate) / 2);
  const diverse = observedDistinct >= expectedDistinct - distinctMargin;
  return { passed: individual && cumulative && diverse, output: JSON.stringify({ draws: weightedSampleCount, counts }) };
}
