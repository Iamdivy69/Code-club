import { Prisma } from '@prisma/client';
import type { ExamAnalytics, ExamProgress } from '../practice/contracts.js';

function percentage(score: number, maxScore: number) {
  return maxScore > 0 ? Math.round(1000 * score / maxScore) / 10 : 0;
}

/** A student's exam record, kept apart from practice and roadmap progress. */
export type ExamProgressScope = { ownerId?: string; classIds?: string[] };
export async function examProgress(db: Prisma.TransactionClient, userId: string, scope?: ExamProgressScope): Promise<ExamProgress> {
  // A teacher report must see only exams they own or exams that cover one of their classes.
  const examScope = scope && scope.ownerId && scope.classIds?.length
    ? { OR: [{ ownerId: scope.ownerId }, { classIds: { hasSome: scope.classIds } }] }
    : scope?.ownerId ? { ownerId: scope.ownerId }
    : scope?.classIds?.length ? { classIds: { hasSome: scope.classIds } }
    : scope ? { id: { in: [] } } : {};
  const candidates = await db.practiceExamCandidate.findMany({
    where: { userId, exam: { status: { not: 'DRAFT' }, university: { isActive: true }, ...examScope } },
    select: { examId: true, startedAt: true, submittedAt: true, status: true, decision: true,
      exam: { select: { id: true, title: true, status: true, showResults: true, resultsReleasedAt: true, endsAt: true,
        problems: { select: { problemId: true, marks: true } } } } },
    orderBy: { exam: { startsAt: 'desc' } }, take: 100,
  });
  const taken = candidates.filter(({ startedAt }) => startedAt !== null).length;
  const released = candidates.filter(({ exam, submittedAt, status }) => exam.status === 'RESULTS_RELEASED' && exam.showResults &&
    (submittedAt !== null || status === 'SUBMITTED' || status === 'AUTO_SUBMITTED' || status === 'DISQUALIFIED'));
  if (!released.length) return { taken, released: [] };
  const examIds = released.map(({ examId }) => examId);
  const [best, finalMarks] = await Promise.all([
    db.$queryRaw<Array<{ examId: string; problemId: string; awarded: number }>>(Prisma.sql`
      SELECT DISTINCT ON (s.exam_id, s.problem_id) s.exam_id AS "examId", s.problem_id AS "problemId",
        (p.marks::numeric * s.hidden_passed / s.hidden_total)::float8 AS awarded
      FROM practice_submissions s
      JOIN practice_exam_problems p ON p.exam_id = s.exam_id AND p.problem_id = s.problem_id
      WHERE s.user_id = ${userId}::uuid AND s.exam_id IN (${Prisma.join(examIds.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY s.exam_id, s.problem_id, s.hidden_passed DESC, s.created_at, s.id
    `),
    db.practiceExamMark.findMany({ where: { userId, examId: { in: examIds } },
      select: { examId: true, problemId: true, marks: true } }),
  ]);
  const suggested = new Map(best.map((row) => [row.examId + ':' + row.problemId, row.awarded]));
  const manual = new Map(finalMarks.map((row) => [row.examId + ':' + row.problemId, row.marks.toNumber()]));
  return {
    taken,
    released: released.map(({ examId, decision, exam }) => {
      let score = 0;
      let suggestedScore = 0;
      let maxScore = 0;
      for (const problem of exam.problems) {
        const key = examId + ':' + problem.problemId;
        const auto = suggested.get(key) ?? 0;
        suggestedScore += auto;
        score += manual.get(key) ?? auto;
        maxScore += problem.marks;
      }
      return { id: examId, title: exam.title, score, suggestedScore, maxScore,
        percentage: percentage(score, maxScore), decision, releasedAt: exam.resultsReleasedAt?.toISOString() ?? null };
    }).sort((left, right) => (right.releasedAt ?? '').localeCompare(left.releasedAt ?? '')),
  };
}

/** Exam usage for the admin analytics page, scoped to a university when supplied. Only released exams expose scores. */
export async function examAnalytics(db: Prisma.TransactionClient, universityId: string | null = null): Promise<ExamAnalytics> {
  const scope = universityId ? Prisma.sql`AND e.university_id = ${universityId}::uuid` : Prisma.empty;
  const now = new Date();
  const [totals] = await db.$queryRaw<Array<{ held: number; participants: number; taken: number; released: number;
    passed: number; failed: number }>>(Prisma.sql`
    SELECT COUNT(DISTINCT e.id) FILTER (WHERE e.status <> 'DRAFT' AND e.starts_at <= ${now}::timestamptz)::int AS held,
      COUNT(c.user_id) FILTER (WHERE e.status <> 'DRAFT')::int AS participants,
      COUNT(c.user_id) FILTER (WHERE c.started_at IS NOT NULL)::int AS taken,
      COUNT(DISTINCT e.id) FILTER (WHERE e.status = 'RESULTS_RELEASED')::int AS released,
      COUNT(c.user_id) FILTER (WHERE e.status = 'RESULTS_RELEASED' AND e.show_results
        AND c.submitted_at IS NOT NULL AND c.status <> 'DISQUALIFIED' AND c.decision = 'PASS')::int AS passed,
      COUNT(c.user_id) FILTER (WHERE e.status = 'RESULTS_RELEASED' AND e.show_results
        AND c.submitted_at IS NOT NULL AND c.status <> 'DISQUALIFIED' AND c.decision = 'FAIL')::int AS failed
    FROM practice_exams e
    JOIN universities u ON u.id = e.university_id AND u.is_active
    LEFT JOIN practice_exam_candidates c ON c.exam_id = e.id
    WHERE TRUE ${scope}
  `);
  const scoredCte = Prisma.sql`
    WITH best AS (
      SELECT DISTINCT ON (s.exam_id, s.user_id, s.problem_id)
        s.exam_id, s.user_id, s.problem_id, s.hidden_passed, s.hidden_total
      FROM practice_submissions s
      JOIN practice_exams e ON e.id = s.exam_id AND e.status = 'RESULTS_RELEASED' AND e.show_results ${scope}
      ORDER BY s.exam_id, s.user_id, s.problem_id, s.hidden_passed DESC, s.created_at, s.id
    ), scored AS (
      SELECT c.exam_id, c.user_id, c.decision,
        SUM(COALESCE(m.marks, CASE WHEN b.hidden_total > 0
          THEN p.marks::numeric * b.hidden_passed / b.hidden_total END, 0)) AS final_score,
        SUM(p.marks) AS max_score
      FROM practice_exam_candidates c
      JOIN practice_exams e ON e.id = c.exam_id AND e.status = 'RESULTS_RELEASED' AND e.show_results ${scope}
      JOIN practice_exam_problems p ON p.exam_id = c.exam_id
      LEFT JOIN best b ON b.exam_id = c.exam_id AND b.user_id = c.user_id AND b.problem_id = p.problem_id
      LEFT JOIN practice_exam_marks m ON m.exam_id = c.exam_id AND m.user_id = c.user_id AND m.problem_id = p.problem_id
      WHERE c.submitted_at IS NOT NULL AND c.status <> 'DISQUALIFIED'
      GROUP BY c.exam_id, c.user_id, c.decision
    )`;
  const results = await db.$queryRaw<Array<{ id: string; title: string; startsAt: Date; resultsReleasedAt: Date | null;
    candidates: number; averagePercent: number; passed: number; failed: number }>>(Prisma.sql`
    ${scoredCte}
    SELECT e.id, e.title, e.starts_at AS "startsAt", e.results_released_at AS "resultsReleasedAt",
      COUNT(s.user_id)::int AS candidates,
      COUNT(s.user_id) FILTER (WHERE s.decision = 'PASS')::int AS passed,
      COUNT(s.user_id) FILTER (WHERE s.decision = 'FAIL')::int AS failed,
      COALESCE(AVG(s.final_score / NULLIF(s.max_score, 0) * 100), 0)::float8 AS "averagePercent"
    FROM practice_exams e
    JOIN scored s ON s.exam_id = e.id
    WHERE TRUE ${scope}
    GROUP BY e.id
    ORDER BY e.results_released_at DESC NULLS LAST, e.starts_at DESC
    LIMIT 10
  `);
  // The headline average must cover every released exam, not only the ten listed rows.
  const [overall] = await db.$queryRaw<Array<{ candidates: number; averagePercent: number }>>(Prisma.sql`
    ${scoredCte}
    SELECT COUNT(s.user_id)::int AS candidates,
      COALESCE(AVG(s.final_score / NULLIF(s.max_score, 0) * 100), 0)::float8 AS "averagePercent"
    FROM practice_exams e JOIN scored s ON s.exam_id = e.id WHERE TRUE ${scope}
  `);
  return {
    held: totals?.held ?? 0,
    participants: totals?.participants ?? 0,
    taken: totals?.taken ?? 0,
    released: totals?.released ?? 0,
    passed: totals?.passed ?? 0,
    failed: totals?.failed ?? 0,
    averagePercent: overall?.candidates ? Math.round(overall.averagePercent * 10) / 10 : null,
    results: results.map((row) => ({ id: row.id, title: row.title, startsAt: row.startsAt.toISOString(),
      resultsReleasedAt: row.resultsReleasedAt?.toISOString() ?? null, candidates: row.candidates,
      passed: row.passed, failed: row.failed, averagePercent: Math.round(row.averagePercent * 10) / 10 })),
  };
}
