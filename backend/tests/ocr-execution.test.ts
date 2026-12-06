import Fastify from 'fastify';
import type { Prisma } from '@prisma/client';
import { AppError } from '../src/errors.js';
import { practiceProblemDetail } from '../src/modules/practice/service.js';
import { profileProofRoutes } from '../src/modules/study/profile-proof.js';
import { matchingStarter } from '../src/modules/practice/catalogue-signatures.js';
import { describe, expect, it } from 'vitest';
import { buildDriver } from '../src/modules/practice/drivers.js';
import { evaluateSource } from '../src/modules/practice/evaluation.js';
import { checkWeightedOutput, weightedPlan, weightedSampleCount, weightedExpectationJson } from '../src/modules/practice/weighted-sampling.js';

const suite = { functionName: 'solve', parameterOrder: ['n'], comparisonMode: 'EXACT' as const };
describe('OCR execution regressions', () => {
  it('uses process status and stdout when a successful solution writes diagnostics to stderr', async () => {
    const test = { position: 0, hidden: false, inputJson: '{"n":2}', expectedOutputJson: '4' };
    const execute = async () => ({ status: 3, stdout: '4', stderr: 'debug: n=2', compileOutput: '', time: .1, memory: 10 });
    expect((await evaluateSource(execute, suite, test, 'fixture', 'javascript')).verdict).toBe('ACCEPTED');
    expect((await evaluateSource(async () => ({ ...await execute(), status: 11 }), suite, test, 'fixture', 'javascript')).verdict).toBe('RUNTIME_ERROR');
  });

  it('reports malformed stored JSON as a suite configuration error', () => {
    expect(() => buildDriver('javascript', suite, '{', 'function solve(n) { return n; }')).toThrowError(expect.objectContaining({ code: 'SUITE_INVALID', statusCode: 503 }));
    expect(() => weightedPlan({ weightedSampling: { method: 'pick', weightArgument: 0 } }, '{', weightedExpectationJson)).toThrowError(expect.objectContaining({ code: 'SUITE_INVALID', statusCode: 503 }));
  });

  it('rejects concentrated samplers across 10000 equal weights while accepting independent uniform draws', () => {
    const weights = Array.from({ length: 10000 }, () => 1);
    let state = 13;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    const samples = Array.from({ length: weightedSampleCount }, () => Math.floor(random() * weights.length));
    expect(checkWeightedOutput(JSON.stringify(samples), { method: 'pick', weights }).passed).toBe(true);
    expect(checkWeightedOutput(JSON.stringify(samples.map((index) => Math.floor(index / 2))), { method: 'pick', weights }).passed).toBe(false);
    expect(checkWeightedOutput(JSON.stringify(samples.map((index) => index - index % 2)), { method: 'pick', weights }).passed).toBe(false);
  });
});


describe('OCR public content boundaries', () => {
  it('locks a dedicated active contest editorial regardless of billing', async () => {
    const item = {
      id: 'fixture', slug: 'fixture', title: 'Fixture', topic: 'Arrays', difficulty: 'EASY', description: 'Fixture',
      constraints: '', hints: [], starterCode: { javascript: 'function solve() {}' }, practiceStudyItems: [], practiceProgress: [], progress: [],
      practiceContract: { contestOnly: true, editorial: 'private answer', cases: [], catalogue: null },
    };
    let open = true;
    const db = {
      problem: { findFirst: async () => item }, practiceSubmission: { findFirst: async () => null },
      practiceCompetitionProblem: { findFirst: async () => open ? { problemId: 'fixture' } : null },
      practiceExamProblem: { findFirst: async () => null },
    } as unknown as Prisma.TransactionClient;
    expect(await practiceProblemDetail(db, 'owner', 'fixture', 'solver', false)).toMatchObject({ editorial: null, editorialLocked: true });
    open = false;
    expect(await practiceProblemDetail(db, 'owner', 'fixture', 'solver', false)).toMatchObject({ editorial: 'private answer' });
  });

  it('reports unavailable proof verification without asserting a signed proof is invalid', async () => {
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => reply.code(error instanceof AppError ? error.statusCode : 500).send({ code: error instanceof AppError ? error.code : 'ERROR' }));
    await app.register(profileProofRoutes, { db: {} as never, authenticate: async () => ({ id: 'unused' }) });
    try {
      const result = await app.inject('/profile/verify/00000000-0000-4000-8000-000000000001');
      expect(result.statusCode).toBe(503);
      expect(result.json()).toEqual({ code: 'PROOF_UNAVAILABLE' });
    } finally { await app.close(); }
  });

  it('escapes malformed external method names instead of constructing an invalid regexp', () => {
    expect(() => matchingStarter('java', 'class Solution {}', 'broken[', { args: [], returns: 'int' }, undefined, {})).not.toThrow();
    expect(matchingStarter('java', 'class Solution {}', 'broken[', { args: [], returns: 'int' }, undefined, {})).toBe(false);
  });
});
