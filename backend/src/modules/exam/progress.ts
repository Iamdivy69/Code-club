import { Prisma } from '@prisma/client';
import type { ExamAnalytics, ExamProgress } from '../practice/contracts.js';

function percentage(score: number, maxScore: number) {
  return maxScore > 0 ? Math.round(1000 * score / maxScore) / 10 : 0;
}

/** A student's exam record, kept apart from practice and roadmap progress. */
export async function examProgress(db: Prisma.TransactionClient, userId: string): Promise<ExamProgress> {
  const candidates = await db.practiceExamCandidate.findMany({
    where: { userId, exam: { status: { not: 'DRAFT' }, university: { isActive: true } } },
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

/** University-wide exam usage for the admin analytics page. Only released exams expose scores. */
export async function examAnalytics(db: Prisma.TransactionClient): Promise<ExamAnalytics> {
  const [totals] = await db.$queryRaw<Array<{ taken: number; released: number }>>(Prisma.sql`
    SELECT COUNT(*) FILTER (WHERE c.started_at IS NOT NULL)::int AS taken,
      COUNT(DISTINCT c.exam_id) FILTER (WHERE e.status = 'RESULTS_RELEASED')::int AS released
    FROM practice_exam_candidates c
    JOIN practice_exams e ON e.id = c.exam_id
    JOIN universities u ON u.id = e.university_id AND u.is_active
  `);
  const results = await db.$queryRaw<Array<{ id: string; title: string; startsAt: Date; resultsReleasedAt: Date | null;
    candidates: number; averagePercent: number }>>(Prisma.sql`
    WITH best AS (
      SELECT DISTINCT ON (s.exam_id, s.user_id, s.problem_id)
        s.exam_id, s.user_id, s.problem_id, s.hidden_passed, s.hidden_total
      FROM practice_submissions s
      JOIN practice_exams e ON e.id = s.exam_id AND e.status = 'RESULTS_RELEASED' AND e.show_results
      ORDER BY s.exam_id, s.user_id, s.problem_id, s.hidden_passed DESC, s.created_at, s.id
    ), scored AS (
      SELECT c.exam_id, c.user_id,
        SUM(COALESCE(m.marks, CASE WHEN b.hidden_total > 0
          THEN p.marks::numeric * b.hidden_passed / b.hidden_total END, 0)) AS final_score,
        SUM(p.marks) AS max_score
      FROM practice_exam_candidates c
      JOIN practice_exams e ON e.id = c.exam_id AND e.status = 'RESULTS_RELEASED' AND e.show_results
      JOIN practice_exam_problems p ON p.exam_id = c.exam_id
      LEFT JOIN best b ON b.exam_id = c.exam_id AND b.user_id = c.user_id AND b.problem_id = p.problem_id
      LEFT JOIN practice_exam_marks m ON m.exam_id = c.exam_id AND m.user_id = c.user_id AND m.problem_id = p.problem_id
      WHERE c.submitted_at IS NOT NULL AND c.status <> 'DISQUALIFIED'
      GROUP BY c.exam_id, c.user_id
    )
    SELECT e.id, e.title, e.starts_at AS "startsAt", e.results_released_at AS "resultsReleasedAt",
      COUNT(s.user_id)::int AS candidates,
      COALESCE(AVG(s.final_score / NULLIF(s.max_score, 0) * 100), 0)::float8 AS "averagePercent"
    FROM practice_exams e
    JOIN scored s ON s.exam_id = e.id
    GROUP BY e.id
    ORDER BY e.results_released_at DESC NULLS LAST, e.starts_at DESC
    LIMIT 10
  `);
  const candidates = results.reduce((sum, row) => sum + row.candidates, 0);
  return {
    taken: totals?.taken ?? 0,
    released: totals?.released ?? 0,
    averagePercent: candidates ? Math.round(1000 * results.reduce((sum, row) => sum + row.averagePercent * row.candidates, 0) / candidates) / 1000 : null,
    results: results.map((row) => ({ id: row.id, title: row.title, startsAt: row.startsAt.toISOString(),
      resultsReleasedAt: row.resultsReleasedAt?.toISOString() ?? null, candidates: row.candidates,
      averagePercent: Math.round(row.averagePercent * 10) / 10 })),
  };
}
