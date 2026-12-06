import { Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireAdmin } from '../../auth/rbac.js';
import type { AnalyticsScope, Difficulty, PracticeAnalytics, RoadmapAnalytics } from '../practice/contracts.js';
import { studentAccess } from '../placement/cohort-roster.js';
import { publishedPracticeFor } from '../practice/visibility.js';
import { examAnalytics } from '../exam/progress.js';
import { dayMs } from '../study/progress-metrics.js';
import { missing } from './scope.js';
import type { PracticeOptions } from '../practice/routes.js';

const intervals = ['daily', 'weekly', 'monthly'] as const;
type Bucket = typeof intervals[number];
type ProblemRank = { slug: string; title: string; difficulty: Difficulty; acceptedCount: number };

const analyticsQuery = z.object({ universityId: z.uuid().transform((value) => value.toLowerCase()).optional() });
const trendQuery = analyticsQuery.extend({ bucket: z.enum(intervals).default('daily') });

function utcDay(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function analyticsPeriods(bucket: Bucket, now: Date) {
  const duration = bucket === 'weekly' ? 7 : 1;
  const count = bucket === 'daily' ? 30 : 12;
  const edge = +utcDay(now) + dayMs;
  const month = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return Array.from({ length: count }, (_, index) => {
    const from = bucket === 'monthly' ? month(index - count + 1) : new Date(edge - (count - index) * duration * dayMs);
    const to = bucket === 'monthly' ? month(index - count + 2) : new Date(+from + duration * dayMs);
    const label = from.toISOString().slice(0, bucket === 'monthly' ? 7 : 10);
    return { start: from.toISOString(), end: to.toISOString(), label: bucket === 'weekly' ? 'Week of ' + label : label };
  });
}

function bucketKey(bucket: Bucket, first: string, column: Prisma.Sql) {
  const by = bucket === 'monthly'
    ? Prisma.sql`date_trunc('month', ${column} AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
    : Prisma.sql`date_bin(${bucket === 'weekly' ? 7 : 1}::int * interval '1 day', ${column}, ${first}::timestamptz)`;
  return Prisma.sql`to_char((${by}) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
}

/** Resolves the analytics page scope. A university ADMIN is always pinned to its own university. */
async function analyticsScope(db: PrismaClient, actorId: string, requested?: string): Promise<AnalyticsScope> {
  const admin = await requireAdmin(db, actorId);
  if (admin.universityId !== '*') {
    if (requested && requested !== admin.universityId) missing('University');
    const university = await db.university.findUnique({ where: { id: admin.universityId }, select: { name: true } });
    return { platform: false, universityId: admin.universityId, universityName: university?.name ?? null, universities: [] };
  }
  const universities = await db.university.findMany({
    where: { isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true, name: true },
  });
  if (!requested) return { platform: true, universityId: null, universityName: null, universities };
  const university = universities.find(({ id }) => id === requested);
  if (!university) missing('University');
  return { platform: true, universityId: university.id, universityName: university.name, universities };
}

async function trend(db: PrismaClient, bucket: Bucket, now: Date, universityId: string | null) {
  const periods = analyticsPeriods(bucket, now);
  const first = periods[0]!.start;
  const cutoff = now.toISOString();
  const registrationScope = universityId
    ? Prisma.sql`AND ${userInUniversityRaw(universityId)}`
    : Prisma.empty;
  const submissionScope = universityId
    ? Prisma.sql`AND ${userInUniversityColumn(universityId, Prisma.sql`s.user_id`)}`
    : Prisma.empty;
  const [accounts, practice] = await db.$transaction([
    db.$queryRaw<Array<{ day: string; registrations: number }>>(Prisma.sql`
      SELECT ${bucketKey(bucket, first, Prisma.sql`u.created_at`)} AS day, COUNT(*)::int AS registrations
      FROM users u
      WHERE u.created_at >= ${first}::timestamptz AND u.created_at < ${cutoff}::timestamptz ${registrationScope}
      GROUP BY 1`),
    db.$queryRaw<Array<{ day: string; submissions: number; accepted: number }>>(Prisma.sql`
      SELECT ${bucketKey(bucket, first, Prisma.sql`s.created_at`)} AS day, COUNT(*)::int AS submissions,
        COUNT(*) FILTER (WHERE s.verdict = 'ACCEPTED')::int AS accepted
      FROM practice_submissions s
      WHERE s.exam_id IS NULL AND s.created_at >= ${first}::timestamptz AND s.created_at < ${cutoff}::timestamptz ${submissionScope}
      GROUP BY 1`),
  ], { isolationLevel: 'RepeatableRead' });
  const byAccount = new Map(accounts.map((row) => [row.day, row.registrations]));
  const byPractice = new Map(practice.map((row) => [row.day, row]));
  return { bucket, periods: periods.map((period) => {
    const day = period.start.slice(0, 10);
    return { ...period, registrations: byAccount.get(day) ?? 0,
      submissions: byPractice.get(day)?.submissions ?? 0, accepted: byPractice.get(day)?.accepted ?? 0,
    };
  }) };
}

function userInUniversityColumn(universityId: string, column: Prisma.Sql) {
  return Prisma.sql`(
    EXISTS (SELECT 1 FROM students scoped_student WHERE scoped_student.user_id = ${column} AND scoped_student.university_id = ${universityId}::uuid)
    OR EXISTS (SELECT 1 FROM teachers scoped_teacher WHERE scoped_teacher.user_id = ${column} AND scoped_teacher.university_id = ${universityId}::uuid)
  )`;
}

function userInUniversityRaw(universityId: string) {
  // Account registrations cover both student and teacher accounts; practice activity uses the
  // same membership so the scoped dashboard numbers reconcile.
  return userInUniversityColumn(universityId, Prisma.sql`u.id`);
}

async function roadmapAnalytics(db: PrismaClient, universityId: string | null): Promise<RoadmapAnalytics> {
  const studentJoin = universityId
    ? Prisma.sql`JOIN students scoped_student ON scoped_student.user_id = p.student_id AND scoped_student.university_id = ${universityId}::uuid`
    : Prisma.empty;
  const chapterStudentJoin = universityId
    ? Prisma.sql`AND scoped_student.university_id = ${universityId}::uuid`
    : Prisma.empty;
  const [[totals], chapters, items] = await Promise.all([
    db.$queryRaw<Array<{ students: number; solved: number; attempted: number; inProgress: number }>>(Prisma.sql`
      SELECT COUNT(DISTINCT p.student_id)::int AS students,
        COUNT(*) FILTER (WHERE p.status = 'SOLVED')::int AS solved,
        COUNT(*) FILTER (WHERE p.status = 'ATTEMPTED')::int AS attempted,
        COUNT(*) FILTER (WHERE p.status = 'IN_PROGRESS')::int AS "inProgress"
      FROM roadmap_progress p ${studentJoin}`),
    db.$queryRaw<Array<{ id: string; title: string; order: number; items: number; solved: number }>>(Prisma.sql`
      SELECT c.id, c.title, c."order", COUNT(DISTINCT rp.id)::int AS items,
        COUNT(p.id) FILTER (WHERE scoped_student.user_id IS NOT NULL AND p.status = 'SOLVED')::int AS solved
      FROM roadmap_chapters c
      LEFT JOIN roadmap_problems rp ON rp.chapter_id = c.id
      LEFT JOIN roadmap_progress p ON p.roadmap_problem_id = rp.id
      LEFT JOIN students scoped_student ON scoped_student.user_id = p.student_id ${chapterStudentJoin}
      GROUP BY c.id, c.title, c."order"
      ORDER BY c."order" ASC, c.id ASC`),
    db.roadmapProblem.count(),
  ]);
  const row = totals!;
  return {
    items, students: row.students, solved: row.solved, attempted: row.attempted, inProgress: row.inProgress,
    completionPercent: row.students && items ? Math.round(1000 * row.solved / (row.students * items)) / 10 : null,
    chapters,
  };
}

async function overview(db: PrismaClient, now: Date, scope: AnalyticsScope): Promise<PracticeAnalytics> {
  const universityId = scope.universityId;
  // Bind ISO values so a database session's timezone cannot reinterpret UTC boundaries.
  const cutoff = now.toISOString();
  const today = utcDay(now).toISOString();
  const seven = new Date(+now - 7 * dayMs).toISOString();
  const fourteen = new Date(+now - 14 * dayMs).toISOString();
  const thirty = new Date(+now - 30 * dayMs).toISOString();
  const studentMembership = universityId ? { student: { universityId } } : {};
  const teacherMembership = universityId ? { teacher: { universityId } } : {};
  const [students, activeStudents, teachers, activeTeachers, recruiters, activeRecruiters, members, activeMembers,
    classes, activeClasses, registrationRows, pendingRecruiters, pendingOfficers, pendingTeachers, activity, languages,
    problemRows, published, roadmap, exams] = await Promise.all([
    db.user.count({ where: { role: 'STUDENT', deletedAt: null, ...studentMembership } }),
    db.user.count({ where: { ...studentAccess, role: 'STUDENT', ...studentMembership } }),
    db.user.count({ where: { role: 'TEACHER', deletedAt: null, ...teacherMembership } }),
    db.user.count({ where: { ...studentAccess, role: 'TEACHER', emailVerified: true, ...teacherMembership } }),
    universityId ? 0 : db.practiceRecruiter.count({ where: { user: { deletedAt: null } } }),
    universityId ? 0 : db.practiceRecruiter.count({ where: { status: 'APPROVED', user: studentAccess } }),
    universityId ? 0 : db.practicePlacementMember.count({ where: { teacher: { user: { deletedAt: null } } } }),
    universityId ? 0 : db.practicePlacementMember.count({ where: { university: { isActive: true },
      teacher: { user: { ...studentAccess, role: 'TEACHER', emailVerified: true } },
    } }),
    db.class.count({ where: { deletedAt: null, ...(universityId && { universityId }) } }),
    db.class.count({ where: { isActive: true, deletedAt: null, practiceCohortArchive: null,
      university: { isActive: true }, ...(universityId && { universityId }) } }),
    db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS count FROM users u
      WHERE u.created_at >= ${today}::timestamptz AND u.created_at < ${cutoff}::timestamptz
      ${universityId ? Prisma.sql`AND ${userInUniversityRaw(universityId)}` : Prisma.empty}`),
    universityId ? 0 : db.practiceRecruiter.count({ where: { status: 'PENDING', user: studentAccess } }),
    universityId ? 0 : db.practiceOfficerApplication.count({ where: { status: 'PENDING', applicant: studentAccess } }),
    db.user.count({ where: { role: 'TEACHER', approvalStatus: 'PENDING', deletedAt: null, ...teacherMembership } }),
    db.$queryRaw<Array<{ active7Days: number; active30Days: number; previous7Days: number; retained: number }>>(Prisma.sql`
      WITH engagement AS (
        SELECT s.user_id, bool_or(s.created_at >= ${seven}::timestamptz) AS current_week,
          bool_or(s.created_at >= ${fourteen}::timestamptz AND s.created_at < ${seven}::timestamptz) AS previous_week
        FROM practice_submissions s
        WHERE s.exam_id IS NULL AND s.created_at >= ${thirty}::timestamptz AND s.created_at < ${cutoff}::timestamptz
          ${universityId ? Prisma.sql`AND ${userInUniversityColumn(universityId, Prisma.sql`s.user_id`)}` : Prisma.empty}
        GROUP BY s.user_id
      )
      SELECT COUNT(*)::int AS "active30Days", COUNT(*) FILTER (WHERE current_week)::int AS "active7Days",
        COUNT(*) FILTER (WHERE previous_week)::int AS "previous7Days",
        COUNT(*) FILTER (WHERE previous_week AND current_week)::int AS retained FROM engagement`),
    db.$queryRaw<Array<{ language: string; submissions: number; accepted: number }>>(Prisma.sql`
      SELECT s.language, COUNT(*)::int AS submissions, COUNT(*) FILTER (WHERE s.verdict = 'ACCEPTED')::int AS accepted
      FROM practice_submissions s
      WHERE s.exam_id IS NULL AND s.created_at < ${cutoff}::timestamptz
        ${universityId ? Prisma.sql`AND ${userInUniversityColumn(universityId, Prisma.sql`s.user_id`)}` : Prisma.empty}
      GROUP BY s.language ORDER BY submissions DESC, s.language ASC`),
    db.$queryRaw<Array<{ neverSolved: number; mostSolved: ProblemRank[]; leastSolved: ProblemRank[] }>>(Prisma.sql`
      WITH counts AS (
        SELECT p.slug, p.title, p.difficulty::text AS difficulty, COUNT(s.id)::int AS "acceptedCount"
        FROM problems p
        JOIN practice_problem_contracts c ON c.problem_id = p.id
        LEFT JOIN practice_catalogue_entries ce ON ce.problem_id = p.id
        LEFT JOIN practice_submissions s ON s.problem_id = p.id AND s.exam_id IS NULL AND s.verdict = 'ACCEPTED'
          AND s.created_at < ${cutoff}::timestamptz
          ${universityId ? Prisma.sql`AND ${userInUniversityColumn(universityId, Prisma.sql`s.user_id`)}` : Prisma.empty}
        WHERE c.enabled AND NOT c.contest_only AND NOT c.teacher_private
          AND ((c.publication_scope IS NULL OR c.publication_scope = 'PLATFORM')
            AND (p.is_published OR ce.mapped_legacy)
            ${universityId ? Prisma.sql`OR (c.publication_scope = 'UNIVERSITY'
              AND c.bank_university_id = ${universityId}::uuid AND p.is_published)` : Prisma.empty})
        GROUP BY p.id
      )
      SELECT COUNT(*) FILTER (WHERE "acceptedCount" = 0)::int AS "neverSolved",
        (SELECT COALESCE(json_agg(entry ORDER BY entry."acceptedCount" DESC, entry.slug), '[]'::json)
          FROM (SELECT * FROM counts WHERE "acceptedCount" > 0 ORDER BY "acceptedCount" DESC, slug LIMIT 10) entry) AS "mostSolved",
        (SELECT COALESCE(json_agg(entry ORDER BY entry."acceptedCount", entry.slug), '[]'::json)
          FROM (SELECT * FROM counts WHERE "acceptedCount" > 0 ORDER BY "acceptedCount", slug LIMIT 10) entry) AS "leastSolved"
      FROM counts`),
    db.problem.count({ where: publishedPracticeFor(universityId) }),
    roadmapAnalytics(db, universityId),
    examAnalytics(db, universityId),
  ]);
  const engagement = activity[0]!;
  const problems = problemRows[0]!;
  const submissions = languages.reduce((sum, row) => sum + row.submissions, 0);
  const accepted = languages.reduce((sum, row) => sum + row.accepted, 0);
  return {
    scope,
    generatedAt: now.toISOString(),
    exams,
    accounts: {
      students, activeStudents, teachers, activeTeachers, recruiters, activeRecruiters, members, activeMembers,
      registrationsToday: registrationRows[0]!.count,
    },
    classes: { total: classes, active: activeClasses },
    approvals: { recruiters: pendingRecruiters, officers: pendingOfficers, teachers: pendingTeachers },
    practice: { published, submissions, accepted, acceptanceRate: submissions ? Math.round(accepted / submissions * 100) : null },
    engagement: { ...engagement, retentionPercent: engagement.previous7Days ? Math.round(engagement.retained / engagement.previous7Days * 100) : null },
    problems: { published, ...problems },
    roadmap,
    languages,
  };
}

export const practiceAnalyticsRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.get('/analytics', async (request, reply) => {
    const { id } = await authenticate(request);
    const scope = await analyticsScope(db, id, analyticsQuery.parse(request.query).universityId);
    reply.header('Cache-Control', 'private, no-store');
    return overview(db, new Date(), scope);
  });

  app.get('/analytics/trend', async (request, reply) => {
    const { id } = await authenticate(request);
    const { bucket, universityId } = trendQuery.parse(request.query);
    const scope = await analyticsScope(db, id, universityId);
    reply.header('Cache-Control', 'private, no-store');
    return trend(db, bucket, new Date(), scope.universityId);
  });
};
