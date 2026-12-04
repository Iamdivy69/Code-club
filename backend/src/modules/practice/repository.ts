import { lockPracticeProgress } from '../admin/progress-reset.js';
import { Prisma, type PrismaClient, type PracticeSubmission } from '@prisma/client';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import type { ProblemEvent, Submission, SubmissionResult } from './contracts.js';
import { verdictLabel } from './evaluation.js';
import { languageKey } from './languages.js';
import { importedDisplay } from './problem-spec.js';
import { awardAssessmentSolve } from '../placement/assessment.js';
import { qualifyReferral } from '../community/credits.js';
import { pinnedBankProblem } from './pinned-problems.js';
import { bankDraftOwner, contestSolverProblem, publishedPracticeForUser } from './visibility.js';

const problemFields = { id: true, slug: true, title: true, topic: true, difficulty: true } as const;
const displayFields = { ...problemFields, description: true, starterCode: true, constraints: true, hints: true } as const;

export async function listProblems(db: PrismaClient, userId: string) {
  return db.problem.findMany({
    where: publishedPracticeForUser(userId),
    orderBy: [{ difficulty: 'asc' }, { title: 'asc' }],
    take: 500,
    select: { ...problemFields, starterCode: true, practiceContract: { select: { catalogue: { select: { display: true, sourceSlug: true, contentDigest: true } } } }, practiceStudyItems: { where: { userId }, select: { saved: true } }, progress: { where: { studentId: userId }, select: { status: true } }, practiceProgress: { where: { userId }, select: { status: true } } },
  });
}

export async function submissionProblemScope(db: Prisma.TransactionClient, userId: string, event: ProblemEvent = {}): Promise<Prisma.ProblemWhereInput> {
  return { OR: [
    { practiceContract: { publicationScope: null } },
    publishedPracticeForUser(userId),
    bankDraftOwner(userId),
    ...await pinnedBankProblem(db, userId, event, true),
  ] };
}

export async function getProblem(db: Prisma.TransactionClient, slug: string, userId: string, withHidden: boolean,
  scope: 'practice' | 'solver' | 'judge' = 'practice', event: ProblemEvent = {}) {
  const visible = [publishedPracticeForUser(userId)];
  if (scope !== 'practice') {
    visible.push(contestSolverProblem(userId),
      ...await pinnedBankProblem(db, userId, event, scope === 'solver'));
  }
  if (scope === 'solver') visible.push(bankDraftOwner(userId));
  const item = await db.problem.findFirst({
    where: { slug, OR: visible },
    select: {
      ...displayFields,
      practiceStudyItems: { where: { userId }, select: { saved: true, note: true } },
      practiceProgress: { where: { userId }, select: { status: true } },
      progress: { where: { studentId: userId }, select: { status: true } },
      practiceContract: { select: {
        functionName: true, parameterOrder: true, nativeSignature: true, designContract: true, comparisonMode: true, checker: true,
        editorial: true, contentVersion: true, hiddenSetEnabled: true, contestOnly: true, publicationScope: true, bankExamples: true,
        catalogue: { select: { display: true, visualizerPath: true, sourceSlug: true, contentDigest: true } },
        cases: {
          where: withHidden ? undefined : { hidden: false },
          orderBy: [{ hidden: 'asc' }, { position: 'asc' }],
        },
      } },
    },
  });
  if (!item?.practiceContract) throw new AppError(404, 'NOT_FOUND', 'Practice problem not found.');
  const imported = importedDisplay.safeParse(item.practiceContract.catalogue?.display).data;
  return {
    ...item,
    ...(imported && { description: imported.description, hints: imported.hints, constraints: imported.constraints.join('\n'), starterCode: imported.starters }),
    contract: item.practiceContract,
  };
}

export async function existingSubmission(db: PrismaClient, userId: string, requestKey: string, requestDigest: string) {
  const record = await db.practiceSubmission.findUnique({ where: { userId_requestKey: { userId, requestKey } } });
  if (record && record.requestDigest !== requestDigest) {
    throw new AppError(409, 'SUBMISSION_CONFLICT', 'That submission reference was already used for different code.');
  }
  return record;
}

export async function saveSubmission(db: PrismaClient, data: Prisma.PracticeSubmissionUncheckedCreateInput, options: {
  competitionId?: string; assessmentId?: string; contestOnly: boolean; resetGeneration?: string | null;
}) {
  const { competitionId, assessmentId, contestOnly } = options;
  try {
    return await db.$transaction(async (tx) => {
      await lockPracticeProgress(tx, data.userId);
      const reset = await tx.practiceProgressEpoch.findUnique({ where: { userId: data.userId }, select: { resetId: true } });
      const beforeReset = options.resetGeneration !== undefined && options.resetGeneration !== (reset?.resetId ?? null);
      const record = await tx.practiceSubmission.create({ data: { ...data, progressEligible: !beforeReset, progressEpoch: beforeReset ? null : reset?.resetId ?? null } });
      const { userId, problemId, createdAt } = record;
      const accepted = record.verdict === 'ACCEPTED';
      if (!contestOnly) {
        const status = accepted ? 'SOLVED' : 'ATTEMPTED';
        if (!beforeReset) {
        await tx.practiceProgress.upsert({
          where: { userId_problemId: { userId, problemId } },
          create: {
            userId, problemId, status, lastAttemptAt: createdAt, attemptCount: 1,
            acceptedCount: accepted ? 1 : 0, firstSolvedAt: accepted ? createdAt : null,
          },
          update: {
            lastAttemptAt: createdAt, attemptCount: { increment: 1 },
            ...(accepted ? { status: 'SOLVED', acceptedCount: { increment: 1 } } : {}),
          },
        });
        if (accepted) await tx.practiceProgress.updateMany({
          where: { userId, problemId, firstSolvedAt: null },
          data: { firstSolvedAt: createdAt },
        });

        }
        const student = await tx.student.findUnique({ where: { userId }, select: { userId: true } });
        if (student) {
          await tx.studentProgress.upsert({
            where: { studentId_problemId: { studentId: userId, problemId } },
            create: {
              studentId: userId, problemId, status, attempts: 1, lastAttemptedAt: createdAt,
              solvedAt: accepted ? createdAt : null, codeSubmission: record.code,
              bestTimeMs: accepted ? record.runtimeMs : null,
            },
            update: {
              attempts: { increment: 1 }, lastAttemptedAt: createdAt, codeSubmission: record.code,
              ...(accepted ? { status: 'SOLVED' } : {}),
            },
          });
          if (accepted) {
            await tx.studentProgress.updateMany({
              where: { studentId: userId, problemId, solvedAt: null }, data: { solvedAt: createdAt },
            });
            if (record.runtimeMs !== null) await tx.studentProgress.updateMany({
              where: { studentId: userId, problemId, OR: [{ bestTimeMs: null }, { bestTimeMs: { gt: record.runtimeMs } }] },
              data: { bestTimeMs: record.runtimeMs },
            });
            const links = await tx.roadmapProblem.findMany({ where: { problemId }, select: { id: true }, orderBy: { id: 'asc' } });
            const roadmapProblemIds = links.map(({ id }) => id);
            if (roadmapProblemIds.length) {
              await tx.roadmapProgress.createMany({
                data: roadmapProblemIds.map((roadmapProblemId) => ({ studentId: userId, roadmapProblemId, status: 'SOLVED' as const, solvedAt: createdAt })),
                skipDuplicates: true,
              });
              await tx.roadmapProgress.updateMany({
                where: { studentId: userId, roadmapProblemId: { in: roadmapProblemIds } }, data: { status: 'SOLVED' },
              });
              await tx.roadmapProgress.updateMany({
                where: { studentId: userId, roadmapProblemId: { in: roadmapProblemIds }, solvedAt: null }, data: { solvedAt: createdAt },
              });
            }
          }
        }
      }
      const scoringOpen = competitionId && accepted ? await tx.practiceCompetition.findFirst({
        where: {
          id: competitionId, startsAt: { lte: createdAt }, endsAt: { gt: createdAt },
          players: { some: { userId } },
          OR: [{ battleDurationMinutes: null }, { players: { some: { userId, team: { not: null } } } }],
        }, select: { id: true },
      }) : null;
      if (scoringOpen && competitionId) {
        await tx.practiceCompetitionSolve.createMany({
          data: [{ competitionId, userId, problemId, submissionId: record.id, points: 100, solvedAt: createdAt }],
          skipDuplicates: true,
        });
      }
      if (accepted && !contestOnly && !competitionId && !assessmentId) await qualifyReferral(tx, userId, createdAt);
      if (assessmentId && accepted) await awardAssessmentSolve(tx, assessmentId, userId, problemId, record.id);
      return record;
    });
  } catch (error) {
    if (isUniqueViolation(error, 'user_id', 'request_key')) {
      const record = await existingSubmission(db, data.userId, data.requestKey, data.requestDigest);
      if (record) return record;
    }
    throw error;
  }
}

export function toSubmission(record: PracticeSubmission): Submission {
  return {
    id: record.id,
    verdict: verdictLabel[record.verdict],
    language: languageKey.parse(record.language),
    passed: record.passed,
    total: record.total,
    visiblePassed: record.visiblePassed,
    hiddenPassed: record.hiddenPassed,
    createdAt: record.createdAt.toISOString(),
    runtimeMs: record.runtimeMs,
    memoryKb: record.memoryKb,
    diagnostic: record.diagnostic,
    reflectionRating: record.reflectionRating,
  };
}

export async function toSubmissionResult(db: PrismaClient, record: PracticeSubmission): Promise<SubmissionResult> {
  const submission = toSubmission(record);
  if (record.verdict !== 'ACCEPTED') return { ...submission, percentiles: null };
  const { problemId, problemVersion, language, userId, runtimeMs, memoryKb } = record;
  const empty = { runtime: null, memory: null };
  if (runtimeMs === null && memoryKb === null) return { ...submission, percentiles: empty };

  // Compare both metrics with the same peer row. Prefer the fastest run and break ties by recency.
  const [percentiles] = await db.$queryRaw<NonNullable<SubmissionResult['percentiles']>[]>`
    SELECT
      CASE WHEN COUNT(runtime_ms) >= 5 THEN
        ROUND(100.0 * COUNT(*) FILTER (WHERE runtime_ms > ${runtimeMs}::int) / COUNT(runtime_ms), 2)::double precision
      END AS runtime,
      CASE WHEN COUNT(memory_kb) >= 5 THEN
        ROUND(100.0 * COUNT(*) FILTER (WHERE memory_kb > ${memoryKb}::int) / COUNT(memory_kb), 2)::double precision
      END AS memory
    FROM (
      SELECT DISTINCT ON (user_id) runtime_ms, memory_kb
      FROM practice_submissions
      WHERE problem_id = ${problemId}::uuid AND problem_version = ${problemVersion}
        AND language = ${language} AND verdict = 'ACCEPTED' AND user_id <> ${userId}::uuid
      ORDER BY user_id, runtime_ms ASC NULLS LAST, created_at DESC, id DESC
    ) AS peers
  `;
  return { ...submission, percentiles: {
    runtime: runtimeMs === null ? null : percentiles?.runtime ?? null,
    memory: memoryKb === null ? null : percentiles?.memory ?? null,
  } };
}
