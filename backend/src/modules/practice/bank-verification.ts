import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Prisma, PrismaClient, PracticeVerificationState } from '@prisma/client';
import { AppError } from '../../errors.js';
import { recordPracticeAudit } from '../admin/audit.js';
import type { ProblemBankVerification } from './contracts.js';
import { buildProgram } from './drivers.js';
import { evaluate, executionVerdict, verdictLabel } from './evaluation.js';
import type { Execute } from './judge.js';
import { languageKey, startersSchema } from './languages.js';

export const requestVerification = () => ({
  verificationState: 'PENDING' as const, verificationRequestedAt: new Date(),
  verificationLease: null, verificationLeaseUntil: null,
});

export async function writeBankScope(tx: Prisma.TransactionClient, actorId: string, problem: {
  id: string; slug: string; practiceContract: { bankUniversityId: string | null };
}, scope: 'DRAFT' | 'PLATFORM' | 'UNIVERSITY') {
  await tx.problem.update({ where: { id: problem.id }, data: {
    isPublished: scope !== 'DRAFT', practiceContract: { update: { publicationScope: scope } },
  } });
  await recordPracticeAudit(tx, actorId, scope === 'DRAFT' ? 'practice_problem_unpublished' : 'practice_problem_published',
    { type: 'problem', id: problem.id, label: problem.slug, state: scope, universityId: problem.practiceContract.bankUniversityId ?? undefined });
}

export function bankVerificationWorker(app: FastifyInstance, db: PrismaClient, execute: Execute) {
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout;
  let closing = false;
  const lowPriority: Execute = (source, language, stdin) => execute(source, language, stdin, 'verification');

  async function runNext() {
    const lease = randomUUID();
    // Each process works on one problem. Expired claims survive a process restart.
    const [claim] = await db.$queryRaw<Array<{ problem_id: string }>>`
      UPDATE practice_problem_contracts
      SET verification_lease = ${lease}::uuid, verification_lease_until = NOW() + INTERVAL '5 minutes'
      WHERE problem_id = (
        SELECT problem_id FROM practice_problem_contracts
        WHERE verification_state = 'PENDING' AND verification_requested_at <= NOW()
          AND (verification_lease_until IS NULL OR verification_lease_until <= NOW())
        ORDER BY verification_requested_at, problem_id
        LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING problem_id
    `;
    if (!claim) return;
    const where = { problemId: claim.problem_id, verificationLease: lease };
    const item = await db.practiceProblemContract.findFirst({
      where, include: { problem: { select: { starterCode: true } }, cases: { orderBy: [{ hidden: 'asc' }, { position: 'asc' }] } },
    });
    if (!item) return;
    const languages: ProblemBankVerification['languages'] = [];
    let state: PracticeVerificationState;
    try {
      const starters = startersSchema.parse(item.problem.starterCode);
      const solutions = startersSchema.parse(item.referenceSolutions);
      for (const [key, starter] of Object.entries(starters)) {
        const language = languageKey.parse(key);
        const solution = solutions[language];
        const started = performance.now();
        let failure: string | undefined;
        for (const test of item.cases) {
          if (closing) break;
          const renewed = await db.practiceProblemContract.updateMany({
            where, data: { verificationLeaseUntil: new Date(Date.now() + 300_000) },
          });
          if (!renewed.count) return;
          const method = solution ? 'reference' : 'starter';
          let verdict: ReturnType<typeof executionVerdict>;
          if (solution) {
            verdict = (await evaluate(lowPriority, item, test, solution, language)).verdict;
          } else {
            const program = buildProgram(language, item, test.inputJson, starter, test.expectedOutputJson);
            verdict = executionVerdict(await lowPriority(program.source, language, program.stdin));
          }
          if (verdict !== 'ACCEPTED') {
            failure = (method === 'starter' ? 'Starter: ' : 'Reference: ') + verdictLabel[verdict];
            break;
          }
        }
        languages.push({ language, status: failure ? 'failed' : 'passed', durationMs: Math.round(performance.now() - started),
          method: solution ? 'reference' : 'starter', ...(failure && { reason: failure }) });
        if (closing) break;
      }
      state = languages.some(({ status }) => status === 'failed') ? 'FAILED'
        : Object.keys(solutions).length ? 'VERIFIED' : 'UNVERIFIED';
    } catch (error) {
      // A client AppError is a programming error and should surface. Everything else (a ZodError
      // from stored starters, a judge/network failure) marks this verification failed instead of
      // leaving the lease to expire silently.
      if (error instanceof AppError && error.statusCode < 500) throw error;
      // Capacity pressure should defer a job instead of invalidating an earlier verification.
      if (error instanceof AppError && (error.code === 'JUDGE_BUSY' || error.code === 'JUDGE_UNAVAILABLE')) {
        await db.practiceProblemContract.updateMany({ where, data: {
          ...requestVerification(), verificationRequestedAt: new Date(Date.now() + 10_000),
        } });
        return;
      }
      const starters = startersSchema.parse(item.problem.starterCode);
      const solutions = startersSchema.parse(item.referenceSolutions);
      for (const key of Object.keys(starters)) {
        const language = languageKey.parse(key);
        if (languages.some((result) => result.language === language)) continue;
        languages.push({ language, status: 'failed', durationMs: 0,
          method: solutions[language] ? 'reference' : 'starter', reason: 'Verification could not complete.' });
      }
      state = 'FAILED';
    }
    if (closing) {
      await db.practiceProblemContract.updateMany({ where, data: { verificationLease: null, verificationLeaseUntil: null } });
      return;
    }

    await db.$transaction(async (tx) => {
      const saved = await tx.practiceProblemContract.updateMany({ where, data: {
        verificationState: state, verification: { contentVersion: item.contentVersion, checkedAt: new Date().toISOString(), languages },
        verificationLease: null, verificationLeaseUntil: null, verificationRequestedAt: null,
      } });
      if (!saved.count || state !== 'FAILED') return;
      const problem = await tx.problem.findUniqueOrThrow({ where: { id: item.problemId }, select: {
        id: true, slug: true, createdByUserId: true, isPublished: true,
      } });
      if (problem.isPublished && problem.createdByUserId) {
        await writeBankScope(tx, problem.createdByUserId, { ...problem, practiceContract: item }, 'DRAFT');
      }
    });
  }

  function wake() {
    if (closing || running) return;
    running = runNext().catch((error: unknown) => {
      app.log.error({ kind: error instanceof Error ? error.name : 'UnknownError' }, 'Problem Bank verification could not complete');
    }).finally(() => { running = undefined; });
  }
  app.addHook('onReady', async () => { timer = setInterval(wake, 1_000); timer.unref(); });
  app.addHook('onClose', async () => { closing = true; clearInterval(timer); await running; });
  return wake;
}
