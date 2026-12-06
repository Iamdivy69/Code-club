import { Prisma, type ProgressStatus } from '@prisma/client';

// A shared lock lets learners write concurrently. Curriculum edits and backfills take
// the exclusive lock so new links cannot miss a submission or disappear during a write.
export async function lockRoadmap(tx: Prisma.TransactionClient, exclusive = false) {
  if (exclusive) {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('practice-roadmap', 0))`;
  } else {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended('practice-roadmap', 0))`;
  }
}

export async function recordRoadmapSubmission(tx: Prisma.TransactionClient, submission: {
  userId: string; problemId: string; createdAt: Date; verdict: string;
}) {
  const status: ProgressStatus = submission.verdict === 'ACCEPTED' ? 'SOLVED' : 'ATTEMPTED';
  const solvedAt = status === 'SOLVED' ? submission.createdAt : null;
  await tx.$executeRaw`
    INSERT INTO roadmap_progress (id, student_id, roadmap_problem_id, status, solved_at, updated_at)
    SELECT gen_random_uuid(), s.user_id, item.id, ${status}::"ProgressStatus", ${solvedAt}::timestamptz, ${submission.createdAt}
    FROM roadmap_problems item
    JOIN students s ON s.user_id = ${submission.userId}::uuid
    JOIN users u ON u.id = s.user_id AND u.role = 'STUDENT'
    WHERE item.problem_id = ${submission.problemId}::uuid
    ON CONFLICT (student_id, roadmap_problem_id) DO UPDATE SET
      status = EXCLUDED.status,
      solved_at = LEAST(roadmap_progress.solved_at, EXCLUDED.solved_at),
      updated_at = GREATEST(roadmap_progress.updated_at, EXCLUDED.updated_at)
    WHERE roadmap_progress.status < EXCLUDED.status OR
      (roadmap_progress.status = 'ATTEMPTED' AND EXCLUDED.status = 'ATTEMPTED' AND EXCLUDED.updated_at > roadmap_progress.updated_at) OR
      (EXCLUDED.status = 'SOLVED' AND (roadmap_progress.solved_at IS NULL OR EXCLUDED.solved_at < roadmap_progress.solved_at))
  `;
}

// Call while holding the exclusive roadmap lock. Exam submissions are intentionally excluded so
// roadmap progress stays separate from exam progress; reset-retained practice submissions still
// contribute.
export function backfillRoadmapProgress(tx: Prisma.TransactionClient, itemIds?: string[]) {
  if (itemIds?.length === 0) return Promise.resolve(0);
  return tx.$executeRaw(Prisma.sql`
    WITH history AS (
      SELECT s.user_id AS student_id, item.id AS roadmap_problem_id,
        MIN(s.created_at) FILTER (WHERE s.verdict = 'ACCEPTED') AS solved_at,
        MAX(s.created_at) AS last_attempt
      FROM roadmap_problems item
      JOIN practice_submissions s ON s.problem_id = item.problem_id AND s.exam_id IS NULL
      JOIN students student ON student.user_id = s.user_id
      JOIN users u ON u.id = student.user_id AND u.role = 'STUDENT'
      ${itemIds ? Prisma.sql`WHERE item.id IN (${Prisma.join(itemIds.map(id => Prisma.sql`${id}::uuid`))})` : Prisma.empty}
      GROUP BY s.user_id, item.id
    )
    INSERT INTO roadmap_progress (id, student_id, roadmap_problem_id, status, solved_at, updated_at)
    SELECT gen_random_uuid(), student_id, roadmap_problem_id,
      (CASE WHEN solved_at IS NULL THEN 'ATTEMPTED' ELSE 'SOLVED' END)::"ProgressStatus", solved_at, last_attempt
    FROM history
    ON CONFLICT (student_id, roadmap_problem_id) DO UPDATE SET
      status = GREATEST(roadmap_progress.status, EXCLUDED.status),
      solved_at = LEAST(roadmap_progress.solved_at, EXCLUDED.solved_at),
      updated_at = GREATEST(roadmap_progress.updated_at, EXCLUDED.updated_at)
    WHERE roadmap_progress.status < EXCLUDED.status OR
      (roadmap_progress.status = 'ATTEMPTED' AND EXCLUDED.status = 'ATTEMPTED' AND EXCLUDED.updated_at > roadmap_progress.updated_at) OR
      (EXCLUDED.status = 'SOLVED' AND (roadmap_progress.solved_at IS NULL OR EXCLUDED.solved_at < roadmap_progress.solved_at))
  `);
}
