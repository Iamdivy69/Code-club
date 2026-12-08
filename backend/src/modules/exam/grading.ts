import { randomUUID } from 'node:crypto';
import { Prisma, type PracticeExam, type PracticeExamAttempt, type PracticeVerdict, type PrismaClient } from '@prisma/client';
import { AppError } from '../../errors.js';
import { evaluate, publicDiagnostic } from '../practice/evaluation.js';
import type { ExecutionPolicy } from '../practice/execution-policy.js';
import type { Execute } from '../practice/judge.js';
import { languageKey } from '../practice/languages.js';
import { examLanguage, examProblem, graceMs, lockCandidate, lockExam } from './model.js';

const leaseMs = 120_000;
const workers = 8;

export async function queueDrafts(tx: Prisma.TransactionClient, examId: string, userIds: string[], now: Date) {
  if (!userIds.length) return;
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO practice_exam_attempts (id, exam_id, user_id, problem_id, language, code, request_key, digest, automatic, created_at, available_at)
    SELECT gen_random_uuid(), draft.exam_id, draft.user_id, draft.problem_id, draft.language, draft.code,
      gen_random_uuid(), 'automatic', TRUE, ${now}, ${now}
    FROM (
      SELECT DISTINCT ON (d.user_id, d.problem_id) d.*
      FROM practice_exam_drafts d
      WHERE d.exam_id = ${examId}::uuid AND d.user_id IN (${Prisma.join(userIds.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY d.user_id, d.problem_id, d.updated_at DESC, d.language
    ) draft
    WHERE length(btrim(draft.code, E' \n\r\t')) > 0 AND NOT EXISTS (
      SELECT 1 FROM practice_exam_attempts previous WHERE previous.exam_id = draft.exam_id
        AND previous.user_id = draft.user_id AND previous.problem_id = draft.problem_id
    )
  `);
}

export async function sweepExams(db: PrismaClient, now = new Date()) {
  await db.practiceExam.updateMany({
    where: { status: 'SCHEDULED', startsAt: { lte: now } }, data: { status: 'LIVE' },
  });
  const expired = await db.practiceExamCandidate.findMany({
    where: { status: 'IN_PROGRESS', deadline: { lte: now } },
    orderBy: { deadline: 'asc' }, take: 500, distinct: ['examId'], select: { examId: true },
  });
  for (const { examId } of expired) {
    await db.$transaction(async (tx) => {
      await lockExam(tx, examId);
      const exam = await tx.practiceExam.findUniqueOrThrow({ where: { id: examId }, select: { autoSubmitDrafts: true, submitGraceSeconds: true } });
      const cutoff = new Date(+now - graceMs(exam));
      const finalized = await tx.$queryRaw<{ userId: string }[]>`
        UPDATE practice_exam_candidates SET status = 'AUTO_SUBMITTED', submitted_at = deadline
        WHERE (exam_id, user_id) IN (
          SELECT exam_id, user_id FROM practice_exam_candidates
          WHERE exam_id = ${examId}::uuid AND status = 'IN_PROGRESS' AND deadline <= ${cutoff}
          ORDER BY user_id FOR UPDATE SKIP LOCKED LIMIT 500
        )
        RETURNING user_id AS "userId"
      `;
      if (exam.autoSubmitDrafts) await queueDrafts(tx, examId, finalized.map(({ userId }) => userId), now);
    });
  }
  await db.$executeRaw(Prisma.sql`
    UPDATE practice_exams e SET status = 'ENDED'
    WHERE e.status = 'LIVE'
      AND COALESCE(e.ended_early_at, e.ends_at) + make_interval(secs => e.submit_grace_seconds) <= ${now}
      AND NOT EXISTS (SELECT 1 FROM practice_exam_candidates c WHERE c.exam_id = e.id AND c.status = 'IN_PROGRESS')
  `);
}

type Claimed = Pick<PracticeExamAttempt, 'id' | 'examId' | 'userId' | 'problemId' | 'language' | 'code' | 'failures' | 'createdAt' | 'digest'>;

async function claim(db: PrismaClient, lease: string, now: Date) {
  const [row] = await db.$queryRaw<Claimed[]>`
    UPDATE practice_exam_attempts AS job SET lease = ${lease}::uuid, lease_until = ${new Date(+now + leaseMs)}
    WHERE job.id = (
      SELECT task.id FROM practice_exam_attempts task
      WHERE task.completed_at IS NULL AND task.available_at <= ${now}
        AND (task.lease_until IS NULL OR task.lease_until <= ${now})
        AND NOT EXISTS (
          SELECT 1 FROM practice_exam_attempts previous
          WHERE previous.exam_id = task.exam_id AND previous.user_id = task.user_id AND previous.completed_at IS NULL
            AND (previous.created_at, previous.id) < (task.created_at, task.id)
        )
      ORDER BY task.created_at, task.id FOR UPDATE OF task SKIP LOCKED LIMIT 1
    )
    RETURNING job.id, job.exam_id AS "examId", job.user_id AS "userId", job.problem_id AS "problemId",
      job.language, job.code, job.failures, job.created_at AS "createdAt", job.digest
  `;
  return row;
}

async function grade(db: PrismaClient, execute: Execute, policy: ExecutionPolicy, job: Claimed, checkLease: () => void) {
  const exam = await db.practiceExam.findUniqueOrThrow({ where: { id: job.examId } });
  const problem = await examProblem(db, job.examId, job.userId, job.problemId, true);
  const language = languageKey.parse(job.language);
  examLanguage(policy, exam, problem, language);
  const { contract } = problem;
  const hiddenTotal = contract.cases.filter((test) => test.hidden).length;
  if (!hiddenTotal || contract.cases.length > 25) throw new AppError(503, 'SUITE_INVALID', 'Official grading is temporarily unavailable.');
  let visiblePassed = 0;
  let hiddenPassed = 0;
  let verdict: PracticeVerdict = 'ACCEPTED';
  let runtimeMs: number | null = null;
  let memoryKb: number | null = null;
  let diagnostic: string | null = null;
  // Each candidate yields the shared execution slot between test cases.
  const prioritized: Execute = (source, key, stdin) => execute(source, key, stdin, exam.status === 'LIVE' && !exam.endedEarlyAt ? 'exam' : undefined);
  for (const test of contract.cases) {
    checkLease();
    const item = await evaluate(prioritized, contract, test, job.code, language);
    if (item.execution.time !== null) runtimeMs = Math.max(runtimeMs ?? 0, Math.round(item.execution.time * 1000));
    if (item.execution.memory !== null) memoryKb = Math.max(memoryKb ?? 0, item.execution.memory);
    if (item.verdict === 'ACCEPTED') {
      if (test.hidden) hiddenPassed++;
      else visiblePassed++;
    } else if (verdict === 'ACCEPTED') {
      verdict = item.verdict;
      if (!test.hidden) diagnostic = publicDiagnostic(item);
    }
    if (item.verdict === 'COMPILATION_ERROR') break;
  }
  if (verdict !== 'ACCEPTED') { runtimeMs = null; memoryKb = null; }
  return { verdict, visiblePassed, hiddenPassed, hiddenTotal, passed: visiblePassed + hiddenPassed, total: contract.cases.length,
    runtimeMs, memoryKb, diagnostic, problemVersion: contract.contentVersion };
}

export async function bestExamAttempts(db: Prisma.TransactionClient, examId: string, userId?: string) {
  return db.$queryRaw<{
    userId: string; problemId: string; verdict: PracticeVerdict; hiddenPassed: number; hiddenTotal: number; awarded: number;
  }[]>(Prisma.sql`
    SELECT DISTINCT ON (s.user_id, s.problem_id) s.user_id AS "userId", s.problem_id AS "problemId", s.verdict,
      s.hidden_passed AS "hiddenPassed", s.hidden_total AS "hiddenTotal",
      (p.marks::numeric * s.hidden_passed / s.hidden_total)::float8 AS awarded
    FROM practice_submissions s
    JOIN practice_exam_problems p ON p.exam_id = s.exam_id AND p.problem_id = s.problem_id
    WHERE s.exam_id = ${examId}::uuid ${userId ? Prisma.sql`AND s.user_id = ${userId}::uuid` : Prisma.empty}
    ORDER BY s.user_id, s.problem_id, s.hidden_passed DESC, s.created_at, s.id
  `);
}

async function updateScore(tx: Prisma.TransactionClient, { examId, userId }: Claimed) {
  await tx.$executeRaw`
    WITH attempts AS (
      SELECT problem_id, hidden_passed, hidden_total, created_at, verdict, id FROM practice_submissions
      WHERE exam_id = ${examId}::uuid AND user_id = ${userId}::uuid
    ), best AS (
      SELECT DISTINCT ON (problem_id) problem_id, hidden_passed, hidden_total, created_at
      FROM attempts ORDER BY problem_id, hidden_passed DESC, created_at, id
    ), score AS (
      SELECT COALESCE(SUM(p.marks::numeric * best.hidden_passed / best.hidden_total), 0) AS total,
        MAX(best.created_at) FILTER (WHERE best.hidden_passed > 0) AS reached_at
      FROM best JOIN practice_exam_problems p ON p.exam_id = ${examId}::uuid AND p.problem_id = best.problem_id
    )
    UPDATE practice_exam_candidates SET score = score.total, best_score_at = score.reached_at,
      problems_solved = (SELECT count(DISTINCT problem_id)::int FROM attempts WHERE verdict = 'ACCEPTED')
    FROM score WHERE exam_id = ${examId}::uuid AND user_id = ${userId}::uuid
  `;
}

export function examWorker(db: PrismaClient, execute: Execute, policy: ExecutionPolicy, report: (error: unknown) => void) {
  let stopped = false;
  let active: Promise<void> | undefined;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let sweepTimer: ReturnType<typeof setInterval> | undefined;
  let sweeping: Promise<void> | undefined;

  async function processOne() {
    const lease = randomUUID();
    const job = await claim(db, lease, new Date());
    if (!job) return false;
    const where = { id: job.id, lease, completedAt: null };
    let leaseLost = false;
    let renewing: Promise<void> | undefined;
    const heartbeat = setInterval(() => {
      if (renewing || leaseLost) return;
      const now = new Date();
      renewing = db.practiceExamAttempt.updateMany({
        where: { ...where, leaseUntil: { gt: now } }, data: { leaseUntil: new Date(+now + leaseMs) },
      }).then(({ count }) => { leaseLost = count !== 1; }).catch(() => { leaseLost = true; })
        .finally(() => { renewing = undefined; });
    }, 20_000);
    heartbeat.unref();
    try {
      const evaluation = await grade(db, execute, policy, job, () => {
        if (leaseLost || stopped) throw new Error('Exam grading lease ended.');
      });
      clearInterval(heartbeat);
      await renewing;
      if (leaseLost) return true;
      await db.$transaction(async (tx) => {
        await lockCandidate(tx, job.examId, job.userId);
        const now = new Date();
        const updated = await tx.practiceExamAttempt.updateMany({ where: { ...where, leaseUntil: { gt: now } },
          data: { completedAt: now, lease: null, leaseUntil: null, code: '' } });
        if (!updated.count) return;
        await tx.practiceSubmission.create({
          data: {
            ...evaluation, examId: job.examId, userId: job.userId, problemId: job.problemId, language: job.language,
            code: job.code, requestKey: job.id, requestDigest: job.digest, progressEligible: false, createdAt: job.createdAt,
          },
        });
        await updateScore(tx, job);
      });
    } catch (error) {
      clearInterval(heartbeat);
      await renewing;
      const failures = job.failures + Number(!stopped);
      const failed = failures >= 6;
      const now = new Date();
      if (!leaseLost) await db.practiceExamAttempt.updateMany({
        where, data: { lease: null, leaseUntil: null, failures, failed, completedAt: failed ? now : null,
          availableAt: new Date(+now + (stopped ? 0 : Math.min(30_000, 500 * 2 ** failures))) },
      });
      if (failed) report(error);
    } finally {
      clearInterval(heartbeat);
    }
    return true;
  }

  function wake() {
    if (stopped || active || wakeTimer) return;
    wakeTimer = setTimeout(() => {
      wakeTimer = undefined;
      active = Promise.allSettled(Array.from({ length: workers }, async () => {
        while (!stopped && await processOne()) { /* Drain ready work. */ }
      })).then((results) => { for (const result of results) if (result.status === 'rejected') report(result.reason); })
        .finally(() => { active = undefined; });
    }, 25);
    wakeTimer.unref();
  }
  return {
    wake,
    start() {
      sweepTimer = setInterval(() => {
        if (sweeping) return;
        sweeping = sweepExams(db).catch(report).finally(() => { sweeping = undefined; wake(); });
      }, 1_000);
      sweepTimer.unref();
      wake();
    },
    async close() {
      stopped = true;
      clearInterval(sweepTimer);
      clearTimeout(wakeTimer);
      await Promise.all([active, sweeping]);
    },
  };
}

export function mayRelease(exam: PracticeExam) {
  if (exam.status !== 'ENDED' && exam.status !== 'RESULTS_RELEASED') {
    throw new AppError(409, 'EXAM_STILL_OPEN', 'Wait until the exam window and extended deadlines close before releasing results.');
  }
}
