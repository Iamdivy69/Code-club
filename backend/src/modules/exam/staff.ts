import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireTeacherOrAdminActor } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { missing } from '../admin/scope.js';
import { executionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { versionTransaction } from '../practice/version-transaction.js';
import { mayRelease, queueDrafts } from './grading.js';
import { auditExam, builderOptions, canStart, candidateInput, examIdInput, examInput, lockCandidate, lockExam, minute,
  saveDraft, scheduleExam, scheduled, staffExam, summary, uuid } from './model.js';
import { dashboard, resultsCsv, staffDetail, staffResults } from './results.js';

const builderQuery = z.object({ universityId: uuid.optional() });
const detailQuery = z.object({ offset: z.coerce.number().int().min(0).max(100_000).default(0) });
const extendInput = z.strictObject({ candidateId: uuid.optional(), minutes: z.number().int().min(1).max(120) });
const statusInput = z.strictObject({ disqualified: z.boolean(), reason: z.string().trim().min(1).max(200) });
const releaseInput = z.strictObject({ release: z.boolean() });

export const examStaffRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'> & { wake: () => void }> = async (
  app, { db, authenticate, executionPolicy: policy = executionPolicy(), wake },
) => {
  app.get('/', async (request) => {
    const { id } = await authenticate(request);
    const scope = await requireTeacherOrAdminActor(db, id);
    const rows = await db.practiceExam.findMany({
      where: { university: { isActive: true }, ...(scope.universityId !== '*' && { universityId: scope.universityId }),
        ...(scope.role === 'TEACHER' && { ownerId: id }) }, orderBy: { startsAt: 'desc' }, take: 100,
    });
    const owned = scope.role === 'TEACHER' ? new Set((await db.class.findMany({
      where: { primaryTeacherId: id, universityId: scope.universityId }, select: { id: true },
    })).map((row) => row.id)) : null;
    const now = new Date();
    return { exams: rows.filter(({ classIds }) => !owned || classIds.every((classId) => owned.has(classId))).map((row) => summary(row, now)) };
  });

  app.get('/options', async (request) => {
    const { id } = await authenticate(request);
    return builderOptions(db, policy, id, builderQuery.parse(request.query).universityId);
  });

  app.post('/', async (request, reply) => {
    const { id } = await authenticate(request);
    const body = examInput.parse(request.body);
    const exam = await versionTransaction(db, (tx) => saveDraft(tx, policy, id, body));
    return reply.code(201).send(exam);
  });

  app.put('/:examId', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const body = examInput.parse(request.body);
    return versionTransaction(db, (tx) => saveDraft(tx, policy, id, body, examId));
  });

  app.post('/:examId/schedule', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return versionTransaction(db, (tx) => scheduleExam(tx, policy, id, examId));
  });

  app.get('/:examId/live', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => dashboard(tx, (await staffExam(tx, examId, id)).exam), { isolationLevel: 'RepeatableRead' });
  });

  app.post('/:examId/extend', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const { candidateId, minutes } = extendInput.parse(request.body);
    return db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const { exam } = await staffExam(tx, examId, id);
      if (candidateId && !await tx.practiceExamCandidate.findUnique({
        where: { examId_userId: { examId, userId: candidateId } }, select: { userId: true },
      })) missing('Candidate');
      const now = new Date();
      if (!scheduled(exam) || exam.endedEarlyAt) throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'This exam is closed.');
      const allowNotStarted = now < exam.startsAt || canStart(exam, now);
      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE practice_exam_candidates
        SET extension_minutes = extension_minutes + ${minutes}::int,
          deadline = deadline + ${minutes * minute}::int * interval '1 millisecond'
        WHERE exam_id = ${examId}::uuid ${candidateId ? Prisma.sql`AND user_id = ${candidateId}::uuid` : Prisma.empty}
          AND extension_minutes + ${minutes}::int <= 720
          AND ((status = 'IN_PROGRESS' AND deadline > ${now}) OR (status = 'NOT_STARTED' AND ${allowNotStarted}))
      `);
      if (!updated) throw new AppError(409, 'EXAM_EXTENSION_UNAVAILABLE', 'No selected candidates can receive that extension.');
      await auditExam(tx, id, 'practice_exam_extended', exam, candidateId ?? 'all', String(minutes) + ' minutes');
      return { updated };
    });
  });

  app.post('/:examId/end', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const { exam } = await staffExam(tx, examId, id);
      const now = new Date();
      if (!scheduled(exam) || exam.endedEarlyAt) throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'This exam is closed.');
      await tx.practiceExamCandidate.updateMany({ where: { examId, deadline: { gt: now } }, data: { deadline: now } });
      const ended = await tx.practiceExam.update({ where: { id: examId }, data: { endedEarlyAt: now, status: 'LIVE' } });
      await auditExam(tx, id, 'practice_exam_ended', ended);
      return summary(ended, now);
    });
    wake();
    return response;
  });

  app.post('/:examId/candidates/:candidateId/status', async (request) => {
    const { id } = await authenticate(request);
    const { examId, candidateId } = candidateInput.parse(request.params);
    const { disqualified, reason } = statusInput.parse(request.body);
    const response = await db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const { exam } = await staffExam(tx, examId, id);
      await lockCandidate(tx, examId, candidateId);
      const where = { examId_userId: { examId, userId: candidateId } };
      const candidate = await tx.practiceExamCandidate.findUnique({ where });
      if (!candidate) return missing('Candidate');
      if (exam.showResults) throw new AppError(409, 'EXAM_RESULTS_RELEASED', 'Unrelease results before changing candidate status.');
      if (disqualified === (candidate.status === 'DISQUALIFIED')) return { status: candidate.status };
      const now = new Date();
      const finalized = !disqualified && candidate.priorStatus === 'IN_PROGRESS' && candidate.deadline !== null && candidate.deadline <= now;
      const status = disqualified ? 'DISQUALIFIED' : finalized ? 'AUTO_SUBMITTED' : candidate.priorStatus ?? 'NOT_STARTED';
      await tx.practiceExamCandidate.update({ where, data: {
        status, priorStatus: disqualified ? candidate.status : null,
        ...(finalized && { submittedAt: candidate.deadline }),
      } });
      if (finalized && exam.autoSubmitDrafts) await queueDrafts(tx, examId, [candidateId], now);
      await auditExam(tx, id, disqualified ? 'practice_exam_disqualified' : 'practice_exam_reinstated', exam, candidateId, reason);
      return { status };
    });
    wake();
    return response;
  });

  app.get('/:examId/results', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => staffResults(tx, (await staffExam(tx, examId, id)).exam), { isolationLevel: 'RepeatableRead' });
  });

  app.get('/:examId/results.csv', async (request, reply) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const results = await db.$transaction(async (tx) => staffResults(tx, (await staffExam(tx, examId, id)).exam), { isolationLevel: 'RepeatableRead' });
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="exam-' + examId + '.csv"')
      .send(resultsCsv(results));
  });

  app.get('/:examId/candidates/:candidateId', async (request) => {
    const { id } = await authenticate(request);
    const { examId, candidateId } = candidateInput.parse(request.params);
    const { offset } = detailQuery.parse(request.query);
    return db.$transaction(async (tx) => staffDetail(tx, (await staffExam(tx, examId, id)).exam, candidateId, offset),
      { isolationLevel: 'RepeatableRead' });
  });

  app.post('/:examId/release', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const { release } = releaseInput.parse(request.body);
    return db.$transaction(async (tx) => {
      await lockExam(tx, examId, true);
      const { exam } = await staffExam(tx, examId, id);
      mayRelease(exam);
      if (exam.showResults === release) return summary(exam, new Date());
      if (release && await tx.practiceExamAttempt.findFirst({ where: { examId, completedAt: null }, select: { id: true } })) {
        throw new AppError(409, 'EXAM_GRADING_PENDING', 'Wait until submissions finish grading before releasing results.');
      }
      const updated = await tx.practiceExam.update({ where: { id: examId },
        data: { status: release ? 'RESULTS_RELEASED' : 'ENDED', showResults: release } });
      await auditExam(tx, id, release ? 'practice_exam_results_released' : 'practice_exam_results_unreleased', exam);
      return summary(updated, new Date());
    });
  });
};
