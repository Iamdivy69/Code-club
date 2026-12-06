import { createHash } from 'node:crypto';
import { PracticeExamEventType } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { missing } from '../admin/scope.js';
import { executionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { runSamples } from '../practice/service.js';
import { auditExam, canStart, candidateFor, deadlineFor, eventCap, examCode, examIdInput, examLanguage, examLanguageFor, examProblem,
  examProblemInput, examSource, examTransaction, graceMs, lobby, problemCard, receipt, receiptSelect, requireWork, scheduled, summary,
  syncExamEnrollments, touchesDeadline, uuid } from './model.js';
import { examProgress } from './progress.js';
import { queueDrafts } from './grading.js';
import { studentResult } from './results.js';

const student = requireRole('STUDENT');
const adverseEvent = (type: PracticeExamEventType) => type === 'FOCUS_LOST' || type === 'FULLSCREEN_EXIT';
const event = z.strictObject({ type: z.enum(PracticeExamEventType), detail: z.string().trim().max(200).optional() });
const submit = examCode.extend({ requestKey: uuid });
const receiptInput = examIdInput.extend({ attemptId: uuid });
// Draft autosave batches every dirty problem (up to 20) every 10 s, so its ceiling is the highest.
const startLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
const draftLimit = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
const submitLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
const finishLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

export const examStudentRoutes: FastifyPluginAsync<PracticeOptions & { wake: () => void }> = async (
  app, { db, execute, authenticate, executionPolicy: policy = executionPolicy(), wake },
) => {
  const received = new WeakMap<object, Date>();
  app.addHook('onRequest', async (request) => { if (request.method === 'POST') received.set(request, new Date()); });

  app.get('/mine', async (request) => {
    const { id } = await authenticate(request);
    await student(db, id);
    await syncExamEnrollments(db, id);
    const profile = await db.student.findUnique({ where: { userId: id },
      select: { universityId: true, enrollments: { where: { class: { isActive: true, deletedAt: null, practiceCohortArchive: null } }, select: { classId: true } } } });
    const now = new Date();
    const rows = profile ? await db.practiceExamCandidate.findMany({
      where: { userId: id, exam: { universityId: profile.universityId, university: { isActive: true }, status: { not: 'DRAFT' },
        classIds: { hasSome: profile.enrollments.map(({ classId }) => classId) } } },
      include: { exam: true }, orderBy: { exam: { startsAt: 'desc' } }, take: 100,
    }) : [];
    return { serverNow: now.toISOString(), exams: rows.map(({ exam, status }) => ({ ...summary(exam, now), candidateStatus: status })) };
  });

  app.get('/progress', async (request) => {
    const { id } = await authenticate(request);
    await student(db, id);
    return examProgress(db, id);
  });

  app.get('/:examId/lobby', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const { exam, candidate } = await candidateFor(db, examId, id);
    if (!candidate.joinedAt && scheduled(exam) && !exam.endedEarlyAt && new Date() < exam.endsAt) {
      await db.practiceExamCandidate.updateMany({ where: { examId, userId: id, joinedAt: null }, data: { joinedAt: new Date() } });
    }
    return lobby(db, exam, candidate);
  });

  app.post('/:examId/start', startLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      if (candidate.startedAt && candidate.status !== 'DISQUALIFIED') return { exam, candidate };
      if (candidate.status !== 'NOT_STARTED') return missing('Exam');
      const now = new Date();
      if (!canStart(exam, now, candidate)) throw new AppError(409, 'EXAM_START_CLOSED', 'The exam check-in window is closed.');
      const started = await tx.practiceExamCandidate.update({
        where: { examId_userId: { examId, userId: id } },
        data: { status: 'IN_PROGRESS', joinedAt: candidate.joinedAt ?? now, startedAt: now, deadline: deadlineFor(exam, now, candidate.extensionMinutes),
          ip: request.ip.slice(0, 64), userAgent: request.headers['user-agent']?.slice(0, 300) },
      });
      // The lobby DTO is read after committing to keep the locked section short.
      return { exam, candidate: started };
    }, examTransaction).then(({ exam, candidate }) => lobby(db, exam, candidate));
  });

  app.get('/:examId/problems/:problemId', async (request) => {
    const { id } = await authenticate(request);
    const { examId, problemId } = examProblemInput.parse(request.params);
    return db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      requireWork(exam, candidate, new Date());
      return problemCard(tx, policy, exam, id, problemId);
    }, examTransaction);
  });

  app.put('/:examId/problems/:problemId/draft', draftLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId, problemId } = examProblemInput.parse(request.params);
    const data = examSource.parse(request.body);
    return db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      requireWork(exam, candidate, new Date());
      await examLanguageFor(tx, policy, exam, problemId, data.language);
      const key = { examId, userId: id, problemId, language: data.language };
      const { updatedAt } = await tx.practiceExamDraft.upsert({
        where: { examId_userId_problemId_language: key }, create: { ...key, code: data.code },
        update: { code: data.code }, select: { updatedAt: true },
      });
      return { updatedAt: updatedAt.toISOString() };
    }, examTransaction);
  });

  app.post('/:examId/problems/:problemId/run', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const { id } = await authenticate(request);
    const { examId, problemId } = examProblemInput.parse(request.params);
    const source = examCode.parse(request.body);
    const problem = await db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      requireWork(exam, candidate, new Date());
      const item = await examProblem(tx, examId, id, problemId);
      examLanguage(policy, exam, item, source.language);
      return item;
    }, examTransaction);
    return runSamples(execute, problem.contract, source, 'exam');
  });

  app.post('/:examId/problems/:problemId/submit', submitLimit, async (request, reply) => {
    const { id } = await authenticate(request);
    const { examId, problemId } = examProblemInput.parse(request.params);
    const { language, code, requestKey } = submit.parse(request.body);
    const digest = createHash('sha256').update(JSON.stringify([problemId, language, code])).digest('hex');
    const receivedAt = received.get(request) ?? new Date();
    const attempt = await db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      const key = { examId, userId: id, requestKey };
      const previous = await tx.practiceExamAttempt.findUnique({
        where: { examId_userId_requestKey: key }, select: { ...receiptSelect, digest: true, automatic: true },
      });
      if (previous && !previous.automatic) {
        if (previous.digest !== digest) throw new AppError(409, 'SUBMISSION_CONFLICT', 'That submission reference was already used for different code.');
        return previous;
      }
      const now = new Date();
      if (!scheduled(exam) || candidate.status !== 'IN_PROGRESS' ||
        !touchesDeadline(candidate.deadline, receivedAt, now, graceMs(exam))) missing('Exam problem');
      await examLanguageFor(tx, policy, exam, problemId, language);
      if (await tx.practiceExamAttempt.findFirst({ where: { examId, userId: id, completedAt: null }, select: { id: true } })) {
        throw new AppError(409, 'EXAM_SUBMISSION_PENDING', 'Wait for your previous submission to finish grading.');
      }
      return tx.practiceExamAttempt.create({
        data: { ...key, problemId, language, code, digest, createdAt: receivedAt }, select: receiptSelect,
      });
    }, examTransaction);
    wake();
    return reply.code(202).send(receipt(attempt));
  });

  app.get('/:examId/receipts/:attemptId', async (request) => {
    const { id } = await authenticate(request);
    const { examId, attemptId } = receiptInput.parse(request.params);
    await candidateFor(db, examId, id);
    const attempt = await db.practiceExamAttempt.findFirst({ where: { examId, id: attemptId, userId: id }, select: receiptSelect });
    if (!attempt) return missing('Submission');
    return receipt(attempt);
  });

  app.post('/:examId/finish', finishLimit, async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const result = await db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      if (candidate.status === 'SUBMITTED' || candidate.status === 'AUTO_SUBMITTED') return lobby(tx, exam, candidate);
      const now = new Date();
      requireWork(exam, candidate, now);
      const finished = await tx.practiceExamCandidate.update({ where: { examId_userId: { examId, userId: id } },
        data: { status: 'SUBMITTED', submittedAt: now } });
      // Finishing is the same commitment as the deadline expiring: with auto-submit on, the
      // latest autosaved draft is graded instead of silently discarded.
      if (exam.autoSubmitDrafts) await queueDrafts(tx, examId, [id], now);
      return lobby(tx, exam, finished);
    }, examTransaction);
    wake();
    return result;
  });

  app.post('/:examId/events', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    const input = event.parse(request.body);
    await db.$transaction(async (tx) => {
      const { exam, candidate } = await candidateFor(tx, examId, id, true);
      requireWork(exam, candidate, new Date());
      // Informational events are capped so the log cannot grow without bound. Adverse integrity
      // events are always recorded: spending the budget on COPY/PASTE must not disable focus-loss
      // counting or auto-disqualification.
      if (!adverseEvent(input.type) && candidate.eventCount >= eventCap) {
        throw new AppError(429, 'EXAM_EVENT_LIMIT', 'The integrity event limit has been reached.');
      }
      const focusLosses = candidate.focusLosses + Number(input.type === 'FOCUS_LOST');
      const disqualify = exam.autoDisqualify && input.type === 'FOCUS_LOST' && focusLosses > exam.maxFocusLosses;
      await tx.practiceExamEvent.create({ data: { examId, userId: id, ...input } });
      await tx.practiceExamCandidate.update({
        where: { examId_userId: { examId, userId: id } },
        data: { eventCount: { increment: 1 }, focusLosses, ...(disqualify && { status: 'DISQUALIFIED', priorStatus: 'IN_PROGRESS' }) },
      });
      if (disqualify) await auditExam(tx, exam.ownerId, 'practice_exam_disqualified', exam, id, 'Focus-loss threshold exceeded');
    }, examTransaction);
    return reply.code(204).send();
  });

  app.get('/:examId/results', async (request) => {
    const { id } = await authenticate(request);
    const { examId } = examIdInput.parse(request.params);
    return studentResult(db, examId, id);
  });
};
