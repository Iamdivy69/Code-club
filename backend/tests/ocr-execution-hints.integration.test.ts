import { createHash, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase } from '../src/database.js';
import { AppError } from '../src/errors.js';
import { localDay } from '../src/modules/study/progress-metrics.js';
import { mockInterviewRoutes } from '../src/modules/practice/mock-interviews.js';
import { solverHintRoutes } from '../src/modules/practice/ai-hints.js';

const provider = vi.hoisted(() => ({ complete: vi.fn() }));
vi.mock('../src/modules/ai/structured-completion.js', () => ({
  coachingConnection: () => ({ model: 'ocr-local-fixture' }),
  structuredCompletion: provider.complete,
  parseCompletionJson: JSON.parse,
}));
const connection = process.env.PRACTICE_TEST_DATABASE_URL;
describe.skipIf(!connection)('OCR hint reservations with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  const userId = randomUUID();
  const problemId = randomUUID();
  const slug = 'ocr-hint-' + randomUUID();
  const app = Fastify();
  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') throw new Error('Use disposable local practice_test.');
    db = createDatabase(connection!);
    await db.user.create({ data: { id: userId, email: userId + '@ocr.test', name: 'OCR hint fixture', passwordHash: 'unused', role: 'STUDENT' } });
    await db.problem.create({ data: {
      id: problemId, slug, title: 'OCR hint fixture', description: 'Count the values.', topic: 'Arrays', difficulty: 'EASY', isPublished: true,
      hints: [], starterCode: { javascript: 'function solve(n) {}' },
      practiceContract: { create: { functionName: 'solve', parameterOrder: ['n'], enabled: true } },
    } });
    app.setErrorHandler((error, _request, reply) => reply.code(error instanceof AppError ? error.statusCode : 500).send({ code: error instanceof AppError ? error.code : 'ERROR' }));
    await app.register(solverHintRoutes, { db, authenticate: async () => ({ id: userId }), billingEnabled: true });
    await app.register(mockInterviewRoutes, { prefix: '/interviews', db, authenticate: async () => ({ id: userId }), billingEnabled: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    if (db) {
      await db.problem.deleteMany({ where: { id: problemId } });
      await db.user.deleteMany({ where: { id: userId } });
      await db.$disconnect();
    }
  });
  const hint = (level: number) => app.inject({ method: 'POST', url: '/problems/' + slug + '/hints', payload: { level } });
  it('reserves the last allowance before contacting a provider, and refunds failed generation', async () => {
    const day = localDay(new Date());
    await db.practiceHintAllowance.create({ data: { userId, day, used: 2 } });
    let started!: () => void;
    let finish!: (value: string) => void;
    const begun = new Promise<void>((resolve) => { started = resolve; });
    provider.complete.mockImplementationOnce(() => { started(); return new Promise<string>((resolve) => { finish = resolve; }); });
    const first = hint(1).then((response) => response);
    await begun;
    const second = await hint(2);
    expect(second.statusCode).toBe(402);
    expect(provider.complete).toHaveBeenCalledTimes(1);
    finish('{"hint":"Compare each value with the threshold."}');
    expect((await first).statusCode).toBe(200);
    expect((await db.practiceHintAllowance.findUniqueOrThrow({ where: { userId_day: { userId, day } } })).used).toBe(3);
    await db.practiceHintAllowance.update({ where: { userId_day: { userId, day } }, data: { used: 2 } });
    provider.complete.mockRejectedValueOnce(new Error('fixture provider failure'));
    expect((await hint(3)).statusCode).toBe(502);
    expect((await db.practiceHintAllowance.findUniqueOrThrow({ where: { userId_day: { userId, day } } })).used).toBe(2);
    expect((await hint(1)).statusCode).toBe(200); // Cached hints retain the documented per-delivery charge.
    expect(provider.complete).toHaveBeenCalledTimes(2);
    expect((await db.practiceHintAllowance.findUniqueOrThrow({ where: { userId_day: { userId, day } } })).used).toBe(3);
  });
  it('rejects contest-only AI hints without contacting the provider', async () => {
    provider.complete.mockClear();
    await db.practiceProblemContract.update({ where: { problemId }, data: { contestOnly: true } });
    try {
      expect((await app.inject('/problems/' + slug + '/hints')).statusCode).toBe(404);
      expect((await hint(1)).statusCode).toBe(404);
      expect(provider.complete).not.toHaveBeenCalled();
    } finally { await db.practiceProblemContract.update({ where: { problemId }, data: { contestOnly: false } }); }
  });
  it('caps provider followups while preserving idempotent replay of retained turns', async () => {
    provider.complete.mockClear();
    const answer = 'A retained interview answer';
    const requestKey = randomUUID();
    const startedAt = new Date();
    const interview = await db.practiceMockInterview.create({ data: {
      userId, problemId, requestKey: randomUUID(), problem: {}, startedAt,
      expiresAt: new Date(+startedAt + 60_000), turnCount: 25,
      turns: { create: { position: 25, requestKey, answer, question: 'Retained question', createdAt: startedAt,
        inputDigest: createHash('sha256').update(JSON.stringify([answer, null, null])).digest('hex') } },
    } });
    const response = await app.inject({ method: 'POST', url: '/interviews/' + interview.id + '/answer', payload: { answer, requestKey: randomUUID() } });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe('INTERVIEW_TURN_LIMIT');
    const replay = await app.inject({ method: 'POST', url: '/interviews/' + interview.id + '/answer', payload: { answer, requestKey } });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().turn).toMatchObject({ position: 25, question: 'Retained question' });
    expect(provider.complete).not.toHaveBeenCalled();
  });

});
