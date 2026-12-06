import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireTeacherOrAdminActor } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import { missing } from '../admin/scope.js';
import { executionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { versionTransaction } from '../practice/version-transaction.js';
import { mayRelease, queueDrafts } from './grading.js';
import { auditExam, builderOptions, canStart, candidateInScope, candidateInput, eligibleStudent, examIdInput, examInput, lockCandidate, lockExam,
  minute, saveDraft, scheduleExam, scheduled, staffExam, summary, uuid } from './model.js';
import { openPracticeClass } from '../placement/cohort-roster.js';
import { dashboard, resultsCsv, staffDetail, staffResults } from './results.js';

const builderQuery = z.object({ universityId: uuid.optional() });
const detailQuery = z.object({ offset: z.coerce.number().int().min(0).max(100_000).default(0) });
const extendInput = z.strictObject({ candidateId: uuid.optional(), minutes: z.number().int().min(1).max(120) });
const statusInput = z.strictObject({ disqualified: z.boolean(), reason: z.string().trim().min(1).max(200) });
const releaseInput = z.strictObject({ release: z.boolean() });
const addCandidateInput = z.strictObject({
  studentId: uuid, extensionMinutes: z.number().int().min(0).max(720), reason: z.string().trim().min(1).max(200),
});
const gradeInput = z.strictObject({
  marks: z.array(z.strictObject({ problemId: uuid, marks: z.number().min(0).max(1000).nullable() })).max(50)
    .refine((rows) => new Set(rows.map(({ problemId }) => problemId)).size === rows.length).optional(),
  decision: z.enum(['PASS', 'FAIL']).nullable().optional(),
  comment: z.string().trim().max(2000).optional(),
}).refine((value) => value.marks !== undefined || value.decision !== undefined || value.comment !== undefined,
  { message: 'Send marks, a decision or a comment.' });
const attemptInput = examIdInput.extend({ attemptId: uuid });
const mutationLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

type ExamScope = Awaited<ReturnType<typeof staffExam>>;

/** Exam-wide actions (end early, release) need every class in the exam, not just one teacher's class. */
function requireExamWide(scope: ExamScope) {
  if (scope.ownedClassIds && scope.ownedClassIds.length !== scope.exam.classIds.length) missing('Exam');
}

export const examStaffRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'> & { wake: () => void }> = async (
  app, { db, authenticate, executionPolicy: policy = executionPolicy(), wake },
) => {
  app.get('/', async (request) => {
    const { id } = await authenticate(request);
    const scope = await requireTeacherOrAdminActor(db, id);
    const owned = scope.role === 'TEACHER' ? (await db.class.findMany({
      where: { primaryTeacherId: id, universityId: scope.universityId, ...openPracticeClass }, select: { id: true },
    })).map((row) => row.id) : null;
    const rows = await db.practiceExam.findMany({
      where: { university: { isActive: true }, ...(scope.universityId !== '*' && { universityId: scope.universityId }),
        ...(owned && { OR: [{ ownerId: id }, { classIds: { hasSome: owned } }] }) },
      orderBy: { startsAt: 'desc' }, take: 100,
    });
    const now = new Date();
    return { exams: rows.filter((row) => !owned || row.ownerId === id || row.status !== 'DRAFT')
      .map((row) => ({ ...summary(row, now), canManage: scope.role !== 'TEACHER' || row.ownerId === id })) };
  });

  app.get('/options', async (request) => {
    const { id } = await authenticate(request);
    return builderOptions(db, policy, id, builderQuery.parse(request.query).universityId);
  });

  app.post('/', mutationLimit, async (request, reply) => {
    const { id } = await authenticate(request);
    const body = examInput.parse(request.body);
    const exam = await versionTransaction(db, (tx) => saveDraft(tx, policy, id, body));
    return reply.code(201).send(exam);
  });

  app.put('/:examId', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const body = examInput.parse(request.body);
    return versionTransaction(db, (tx) => saveDraft(tx, policy, id, body, examId));
  });

  app.post('/:examId/schedule', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return versionTransaction(db, (tx) => scheduleExam(tx, policy, id, examId));
  });

  app.get('/:examId/live', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => {
      const scope = await staffExam(tx, examId, id);
      return dashboard(tx, scope.exam, scope.ownedClassIds, scope.canManage);
    }, { isolationLevel: 'RepeatableRead' });
  });

  app.get('/:examId/roster', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => {
      const scope = await staffExam(tx, examId, id);
      const classIds = scope.ownedClassIds ?? scope.exam.classIds;
      const [rows, candidates] = await Promise.all([
        tx.classStudent.findMany({
          where: { classId: { in: classIds },
            class: { ...openPracticeClass, universityId: scope.exam.universityId },
            student: { universityId: scope.exam.universityId, user: eligibleStudent } },
          select: { classId: true, studentId: true, class: { select: { name: true } },
            student: { select: { registerNumber: true, user: { select: { name: true } } } } },
          orderBy: [{ student: { user: { name: 'asc' } } }, { studentId: 'asc' }], take: 501,
        }),
        tx.practiceExamCandidate.findMany({ where: { examId, ...(scope.ownedClassIds && {
          user: { student: { enrollments: { some: { classId: { in: scope.ownedClassIds } } } } } }) }, select: { userId: true } }),
      ]);
      const enrolled = new Set(candidates.map(({ userId }) => userId));
      const byStudent = new Map<string, { id: string; name: string; registerNumber: string | null; classNames: string[] }>();
      for (const row of rows) {
        const item = byStudent.get(row.studentId) ?? {
          id: row.studentId, name: row.student.user.name, registerNumber: row.student.registerNumber, classNames: [],
        };
        item.classNames.push(row.class.name);
        byStudent.set(row.studentId, item);
      }
      return { students: [...byStudent.values()].slice(0, 500).map((row) => ({
        ...row, classNames: [...new Set(row.classNames)].sort(), enrolled: enrolled.has(row.id),
      })), capped: rows.length > 500 };
    }, { isolationLevel: 'RepeatableRead' });
  });

  app.post('/:examId/candidates', mutationLimit, async (request, reply) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const body = addCandidateInput.parse(request.body);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      const now = new Date();
      if (scope.exam.status === 'DRAFT' || !scheduled(scope.exam) || scope.exam.endedEarlyAt || now >= scope.exam.endsAt) {
        throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'This exam is closed.');
      }
      const allowedClassIds = scope.ownedClassIds ?? scope.exam.classIds;
      const memberships = await tx.classStudent.findMany({
        where: { studentId: body.studentId, classId: { in: scope.exam.classIds },
          class: { ...openPracticeClass, universityId: scope.exam.universityId },
          student: { universityId: scope.exam.universityId, user: eligibleStudent } },
        select: { classId: true, class: { select: { name: true } } },
      });
      if (!memberships.some(({ classId }) => allowedClassIds.includes(classId))) return missing('Student');
      const existing = await tx.practiceExamCandidate.findUnique({
        where: { examId_userId: { examId, userId: body.studentId } }, select: { userId: true },
      });
      if (existing) throw new AppError(409, 'EXAM_CANDIDATE_EXISTS', 'That student is already enrolled in this exam.');
      try {
        await tx.practiceExamCandidate.create({ data: { examId, userId: body.studentId,
          classNames: [...new Set(memberships.map((row) => row.class.name))].sort(),
          lateAddedAt: now, addedByUserId: id, extensionMinutes: body.extensionMinutes } });
      } catch (error) {
        if (isUniqueViolation(error, 'exam_id', 'user_id')) {
          throw new AppError(409, 'EXAM_CANDIDATE_EXISTS', 'That student is already enrolled in this exam.');
        }
        throw error;
      }
      await auditExam(tx, id, 'practice_exam_candidate_added', scope.exam, body.studentId, body.reason);
      return { userId: body.studentId, extensionMinutes: body.extensionMinutes };
    }, { isolationLevel: 'Serializable' });
    return reply.code(201).send(response);
  });

  app.post('/:examId/extend', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const { candidateId, minutes } = extendInput.parse(request.body);
    return db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      if (candidateId && !await candidateInScope(tx, examId, candidateId, scope.ownedClassIds)) missing('Candidate');
      const now = new Date();
      if (!scheduled(scope.exam) || scope.exam.endedEarlyAt) throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'This exam is closed.');
      const allowNotStarted = now < scope.exam.startsAt || canStart(scope.exam, now);
      const classFilter = scope.ownedClassIds === null ? Prisma.empty : Prisma.sql`AND user_id IN (
        SELECT student_id FROM class_students WHERE class_id IN (${Prisma.join(scope.ownedClassIds.map((item) => Prisma.sql`${item}::uuid`))})
      )`;
      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE practice_exam_candidates
        SET extension_minutes = extension_minutes + ${minutes}::int,
          deadline = deadline + ${minutes * minute}::int * interval '1 millisecond'
        WHERE exam_id = ${examId}::uuid ${candidateId ? Prisma.sql`AND user_id = ${candidateId}::uuid` : classFilter}
          AND extension_minutes + ${minutes}::int <= 720
          AND ((status = 'IN_PROGRESS' AND deadline > ${now}) OR (status = 'NOT_STARTED' AND (late_added_at IS NOT NULL OR ${allowNotStarted})))
      `);
      if (!updated) throw new AppError(409, 'EXAM_EXTENSION_UNAVAILABLE', 'No selected candidates can receive that extension.');
      await auditExam(tx, id, 'practice_exam_extended', scope.exam, candidateId ?? (scope.ownedClassIds ? 'classes' : 'all'), String(minutes) + ' minutes');
      return { updated };
    });
  });

  app.post('/:examId/end', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      requireExamWide(scope);
      const now = new Date();
      if (!scheduled(scope.exam) || scope.exam.endedEarlyAt) throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'This exam is closed.');
      await tx.practiceExamCandidate.updateMany({ where: { examId, deadline: { gt: now } }, data: { deadline: now } });
      const ended = await tx.practiceExam.update({ where: { id: examId }, data: { endedEarlyAt: now, status: 'LIVE' } });
      await auditExam(tx, id, 'practice_exam_ended', ended);
      return summary(ended, now);
    });
    wake();
    return response;
  });

  app.post('/:examId/candidates/:candidateId/status', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId, candidateId } = candidateInput.parse(request.params);
    const { disqualified, reason } = statusInput.parse(request.body);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      if (!await candidateInScope(tx, examId, candidateId, scope.ownedClassIds)) return missing('Candidate');
      await lockCandidate(tx, examId, candidateId);
      const where = { examId_userId: { examId, userId: candidateId } };
      const candidate = await tx.practiceExamCandidate.findUnique({ where });
      if (!candidate) return missing('Candidate');
      if (scope.exam.showResults) throw new AppError(409, 'EXAM_RESULTS_RELEASED', 'Unrelease results before changing candidate status.');
      if (disqualified === (candidate.status === 'DISQUALIFIED')) return { status: candidate.status };
      const now = new Date();
      const finalized = !disqualified && candidate.priorStatus === 'IN_PROGRESS' && candidate.deadline !== null && candidate.deadline <= now;
      const status = disqualified ? 'DISQUALIFIED' : finalized ? 'AUTO_SUBMITTED' : candidate.priorStatus ?? 'NOT_STARTED';
      await tx.practiceExamCandidate.update({ where, data: {
        status, priorStatus: disqualified ? candidate.status : null,
        ...(finalized && { submittedAt: candidate.deadline }),
      } });
      if (finalized && scope.exam.autoSubmitDrafts) await queueDrafts(tx, examId, [candidateId], now);
      await auditExam(tx, id, disqualified ? 'practice_exam_disqualified' : 'practice_exam_reinstated', scope.exam, candidateId, reason);
      return { status };
    });
    wake();
    return response;
  });

  app.put('/:examId/candidates/:candidateId/grades', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId, candidateId } = candidateInput.parse(request.params);
    const input = gradeInput.parse(request.body);
    const marks = input.marks ?? [];
    return db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      if (!await candidateInScope(tx, examId, candidateId, scope.ownedClassIds)) missing('Candidate');
      if (scope.exam.showResults) throw new AppError(409, 'EXAM_RESULTS_RELEASED', 'Unrelease results before changing final marks.');
      const problems = await tx.practiceExamProblem.findMany({ where: { examId }, select: { problemId: true, marks: true } });
      const byProblem = new Map(problems.map((row) => [row.problemId, row.marks]));
      for (const row of marks) {
        const total = byProblem.get(row.problemId);
        if (total === undefined) throw new AppError(400, 'EXAM_MARK_PROBLEM', 'That problem is not part of this exam.');
        if (row.marks !== null && row.marks > total) {
          throw new AppError(400, 'EXAM_MARK_RANGE', 'A final mark cannot exceed the problem marks.');
        }
      }
      const now = new Date();
      for (const row of marks) {
        const key = { examId_userId_problemId: { examId, userId: candidateId, problemId: row.problemId } };
        if (row.marks === null) await tx.practiceExamMark.deleteMany({ where: { examId, userId: candidateId, problemId: row.problemId } });
        else await tx.practiceExamMark.upsert({ where: key, create: { ...key.examId_userId_problemId, marks: row.marks, updatedBy: id },
          update: { marks: row.marks, updatedBy: id } });
      }
      await tx.practiceExamCandidate.update({ where: { examId_userId: { examId, userId: candidateId } }, data: {
        reviewedAt: now, reviewedByUserId: id,
        ...(input.decision !== undefined && { decision: input.decision }),
        ...(input.comment !== undefined && { comment: input.comment || null }),
      } });
      const state = marks.map((row) => row.problemId + '=' + (row.marks === null ? 'suggested' : row.marks)).join(', ');
      await auditExam(tx, id, 'practice_exam_graded', scope.exam, candidateId,
        [state, input.decision && 'decision ' + input.decision].filter(Boolean).join('; ').slice(0, 2000) || 'Review saved');
      return { reviewedAt: now.toISOString(), marks };
    }, { isolationLevel: 'Serializable' });
  });

  app.post('/:examId/attempts/:attemptId/regrade', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId, attemptId } = attemptInput.parse(request.params);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      if (scope.exam.showResults) throw new AppError(409, 'EXAM_RESULTS_RELEASED', 'Unrelease results before queueing a re-grade.');
      const attempt = await tx.practiceExamAttempt.findFirst({
        where: { id: attemptId, examId, failed: true }, select: { id: true, userId: true },
      });
      if (!attempt) return missing('Attempt');
      if (!await candidateInScope(tx, examId, attempt.userId, scope.ownedClassIds)) return missing('Attempt');
      const now = new Date();
      await tx.practiceExamAttempt.update({ where: { id: attemptId }, data: {
        failed: false, failures: 0, completedAt: null, availableAt: now, lease: null, leaseUntil: null,
      } });
      await auditExam(tx, id, 'practice_exam_regrade_queued', scope.exam, attempt.userId, 'Attempt ' + attemptId);
      return { queued: true };
    });
    wake();
    return response;
  });

  app.get('/:examId/results', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => {
      const scope = await staffExam(tx, examId, id);
      return staffResults(tx, scope.exam, scope.ownedClassIds, scope.canManage);
    }, { isolationLevel: 'RepeatableRead' });
  });

  app.get('/:examId/results.csv', async (request, reply) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const results = await db.$transaction(async (tx) => {
      const scope = await staffExam(tx, examId, id);
      return staffResults(tx, scope.exam, scope.ownedClassIds, scope.canManage);
    }, { isolationLevel: 'RepeatableRead' });
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="exam-' + examId + '.csv"')
      .send(resultsCsv(results));
  });

  app.get('/:examId/candidates/:candidateId', async (request) => {
    const { id } = await authenticate(request);
    const { examId, candidateId } = candidateInput.parse(request.params);
    const { offset } = detailQuery.parse(request.query);
    return db.$transaction(async (tx) => {
      const scope = await staffExam(tx, examId, id);
      return staffDetail(tx, scope.exam, candidateId, offset, scope.ownedClassIds);
    }, { isolationLevel: 'RepeatableRead' });
  });

  app.post('/:examId/release', mutationLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const { release } = releaseInput.parse(request.body);
    return db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const scope = await staffExam(tx, examId, id);
      requireExamWide(scope);
      mayRelease(scope.exam);
      if (scope.exam.showResults === release) return summary(scope.exam, new Date());
      if (release && await tx.practiceExamAttempt.findFirst({ where: { examId, completedAt: null, failed: false }, select: { id: true } })) {
        throw new AppError(409, 'EXAM_GRADING_PENDING', 'Wait until submissions finish grading before releasing results.');
      }
      const updated = await tx.practiceExam.update({ where: { id: examId },
        data: { status: release ? 'RESULTS_RELEASED' : 'ENDED', showResults: release, resultsReleasedAt: release ? new Date() : null } });
      await auditExam(tx, id, release ? 'practice_exam_results_released' : 'practice_exam_results_unreleased', scope.exam);
      return summary(updated, new Date());
    });
  });
};
