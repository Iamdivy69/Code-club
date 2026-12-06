import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { enabledAccount } from '../../auth/account-state.js';
import { requireApprovedTeacher, requireRole } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { lockPracticeProgress } from '../admin/progress-reset.js';
import { idParam, missing, pagination, paginationQuery } from '../admin/scope.js';
import { visiblePracticeClass } from '../placement/cohort-roster.js';
import { executionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { examProgress } from '../exam/progress.js';
import { lockRoadmap } from './progress.js';
import { chapterFields, readRoadmap, roadmapProblemForUniversity, roadmapProblemForUser, roadmapStats } from './roadmap.js';

const requireReader = requireRole('STUDENT', 'TEACHER');
const requireStudent = requireRole('STUDENT');
const clientStatuses = ['NOT_STARTED', 'IN_PROGRESS', 'ATTEMPTED'] as const;
const statusInput = z.strictObject({ status: z.enum(clientStatuses) });
const rosterParams = idParam.extend({ studentId: z.uuid() });
const classFields = { id: true, name: true } as const;

function teacherClass(teacherId: string, universityId: string, id: string): Prisma.ClassWhereInput {
  return { ...visiblePracticeClass, id, universityId, primaryTeacherId: teacherId };
}

function rosterStudent(universityId: string): Prisma.StudentWhereInput {
  return { universityId, user: { ...enabledAccount, role: 'STUDENT', practiceAccountRestriction: { is: null } } };
}

export const roadmapRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, {
  db, authenticate, executionPolicy: policy = executionPolicy(),
}) => {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  async function myRoadmap(userId: string) {
    const actor = await requireReader(db, userId);
    if (actor.role === 'TEACHER') await requireApprovedTeacher(db, userId);
    return readRoadmap(db, roadmapProblemForUser(userId, policy), actor.role === 'STUDENT' ? userId : undefined);
  }

  app.get('/roadmap', async (request) => myRoadmap((await authenticate(request)).id));
  app.get('/roadmap/stats', async (request) => roadmapStats(await myRoadmap((await authenticate(request)).id)));

  app.patch('/roadmap/problems/:id/status', async (request) => {
    const { id: userId } = await authenticate(request);
    return db.$transaction(async (tx) => {
      await lockRoadmap(tx);
      await lockPracticeProgress(tx, userId);
      await requireStudent(tx, userId);
      const { id } = idParam.parse(request.params);
      const { status } = statusInput.parse(request.body);
      const item = await tx.roadmapProblem.findFirst({
        where: { id, problem: roadmapProblemForUser(userId, policy) }, select: { id: true },
      });
      if (!item) return missing('Roadmap problem');
      if (!await tx.student.findUnique({ where: { userId }, select: { userId: true } })) {
        throw new AppError(403, 'FORBIDDEN', 'A student profile is required to track roadmap progress.');
      }
      const key = { studentId: userId, roadmapProblemId: item.id };
      const where = { studentId_roadmapProblemId: key };
      const previous = await tx.roadmapProgress.findUnique({ where });
      if (previous?.status === 'SOLVED' || (previous && status === 'NOT_STARTED')) return { progress: previous };
      const next = previous?.status === 'ATTEMPTED' ? previous.status : status;
      const progress = await tx.roadmapProgress.upsert({ where, update: { status: next }, create: { ...key, status: next } });
      return { progress };
    });
  });

  app.get('/roadmap/classes/:id', async (request) => {
    const { id: actor } = await authenticate(request);
    const { id } = idParam.parse(request.params);
    const { page, limit } = z.object(paginationQuery).parse(request.query);
    return db.$transaction(async (tx) => {
      const { universityId } = await requireApprovedTeacher(tx, actor);
      const student = rosterStudent(universityId);
      const cohort = await tx.class.findFirst({ where: teacherClass(actor, universityId, id), select: {
        ...classFields, _count: { select: { enrollments: { where: { student } } } },
        enrollments: { where: { student }, orderBy: [{ student: { user: { name: 'asc' } } }, { studentId: 'asc' }],
          skip: (page - 1) * limit, take: limit, select: { studentId: true,
            student: { select: { registerNumber: true, user: { select: { name: true } } } } } },
      } });
      if (!cohort) return missing('Class');
      const problem = roadmapProblemForUniversity(universityId, policy);
      const groups = await tx.roadmapChapter.findMany({ where: { problems: { some: { problem } } },
        orderBy: [{ order: 'asc' }, { id: 'asc' }], select: { ...chapterFields, problems: { where: { problem }, select: { id: true } } },
      });
      const chapterByItem = new Map(groups.flatMap(chapter => chapter.problems.map(item => [item.id, chapter.id] as const)));
      const rows = await tx.roadmapProgress.findMany({ where: { studentId: { in: cohort.enrollments.map(row => row.studentId) },
        status: 'SOLVED', roadmapProblemId: { in: [...chapterByItem.keys()] } }, select: { studentId: true, roadmapProblemId: true } });
      const completionByStudent = new Map<string, Map<string, number>>();
      for (const row of rows) {
        const chapterId = chapterByItem.get(row.roadmapProblemId)!;
        const counts = completionByStudent.get(row.studentId) ?? new Map<string, number>();
        counts.set(chapterId, (counts.get(chapterId) ?? 0) + 1);
        completionByStudent.set(row.studentId, counts);
      }
      const chapters = groups.map(({ problems, ...chapter }) => ({ ...chapter, total: problems.length }));
      return { cohort: { id: cohort.id, name: cohort.name }, chapters,
        students: cohort.enrollments.map(({ studentId, student }) => ({ id: studentId, name: student.user.name,
          registerNumber: student.registerNumber, chapters: chapters.map(({ id, total }) => ({ id, total, solved: completionByStudent.get(studentId)?.get(id) ?? 0 })) })),
        pagination: pagination(page, limit, cohort._count.enrollments),
      };
    }, { isolationLevel: 'RepeatableRead' });
  });

  app.get('/roadmap/classes/:id/students/:studentId', async (request) => {
    const { id: actor } = await authenticate(request);
    const { id, studentId } = rosterParams.parse(request.params);
    return db.$transaction(async (tx) => {
      const { universityId } = await requireApprovedTeacher(tx, actor);
      const enrollment = await tx.classStudent.findFirst({ where: {
        class: teacherClass(actor, universityId, id), studentId, student: rosterStudent(universityId),
      }, select: { class: { select: classFields }, student: { select: { registerNumber: true, user: { select: { name: true } } } } } });
      if (!enrollment) return missing('Student');
      const roadmap = await readRoadmap(tx, roadmapProblemForUniversity(universityId, policy), studentId);
      return { cohort: enrollment.class, student: { id: studentId, name: enrollment.student.user.name,
        registerNumber: enrollment.student.registerNumber }, roadmap, stats: roadmapStats(roadmap),
        exams: await examProgress(tx, studentId, { ownerId: actor, classIds: [id] }) };
    }, { isolationLevel: 'RepeatableRead' });
  });
};
