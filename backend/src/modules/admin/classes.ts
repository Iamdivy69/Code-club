import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { lockAccount } from '../../auth/account-state.js';
import { requireAdmin, type AdminScope } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import type { PracticeOptions } from '../practice/routes.js';
import { recordPracticeAudit } from './audit.js';
import { idParam, lockAdminScope, missing, pagination, paginationQuery, selectedUniversity } from './scope.js';

const list = z.object({
  ...paginationQuery, universityId: z.uuid().optional(), degree: z.string().trim().max(100).optional(),
  batch: z.string().trim().max(20).optional(), isActive: z.stringbool().optional(), search: z.string().trim().max(255).optional(),
});
const changes = z.strictObject({
  name: z.string().trim().min(2).max(255).optional(),
  semester: z.string().trim().max(20).nullable().optional(),
  academicYear: z.string().regex(/^\d{4}(-\d{4})?$/).nullable().optional(),
  startDate: z.iso.datetime().nullable().optional(), endDate: z.iso.datetime().nullable().optional(),
  maxStudents: z.number().int().min(1).max(500).optional(),
  isActive: z.boolean().optional(),
});
const create = changes.omit({ isActive: true }).extend({
  name: changes.shape.name.unwrap(), code: z.string().trim().min(2).max(50).regex(/^[A-Z0-9-]+$/i),
  degree: z.string().trim().min(2).max(100), batch: z.string().trim().min(1).max(20),
  universityId: z.uuid().optional(), primaryTeacherId: z.uuid(),
});
const assign = z.strictObject({ teacherId: z.uuid() });
const writeLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

const summary = {
  id: true, name: true, code: true, degree: true, batch: true, startDate: true, endDate: true, createdAt: true, isActive: true,
  university: { select: { id: true, name: true } },
  primaryTeacher: { select: { userId: true, universityId: true, user: { select: { name: true, email: true, role: true, isActive: true, approvalStatus: true, deletedAt: true } } } },
  _count: { select: { enrollments: true } },
  practiceCohortArchive: { select: { archivedAt: true } },
} satisfies Prisma.ClassSelect;
type ClassSummary = Prisma.ClassGetPayload<{ select: typeof summary }>;
const detail = { ...summary, semester: true, academicYear: true, updatedAt: true, maxStudents: true } satisfies Prisma.ClassSelect;
type ClassDetail = Prisma.ClassGetPayload<{ select: typeof detail }>;

function present({ _count, primaryTeacher, practiceCohortArchive, ...row }: ClassSummary) {
  const teacherUser = primaryTeacher.user;
  const teacherEligible = teacherUser.role === 'TEACHER' && teacherUser.isActive
    && teacherUser.approvalStatus === 'APPROVED' && !teacherUser.deletedAt;
  return {
    ...row, isActive: row.isActive && !practiceCohortArchive, archivedAt: practiceCohortArchive?.archivedAt ?? null,
    primaryTeacher: primaryTeacher.universityId === row.university.id && teacherEligible
      ? { userId: primaryTeacher.userId, name: teacherUser.name, email: teacherUser.email } : null,
    enrollmentCount: _count.enrollments,
  };
}

function classScope(scope: AdminScope, requested?: string): Prisma.ClassWhereInput {
  const universityId = scope.universityId === '*' ? requested : selectedUniversity(scope, requested);
  return { deletedAt: null, universityId };
}

function parseDate(value: string | null | undefined) {
  return typeof value === 'string' ? new Date(value) : value;
}

function checkDates(start: Date | null | undefined, end: Date | null | undefined) {
  if (start && end && end <= start) throw new AppError(400, 'INVALID_DATE_RANGE', 'End date must be after the start date.');
}

async function eligibleTeacher(tx: Prisma.TransactionClient, id: string, universityId: string) {
  const where = {
    userId: id, universityId, user: { role: 'TEACHER' as const, deletedAt: null, isActive: true,
      approvalStatus: 'APPROVED' as const, emailVerified: true, practiceAccountRestriction: { is: null } },
  };
  if (!await tx.teacher.findFirst({ where, select: { userId: true } })) missing('Eligible teacher');
  await lockAccount(tx, id);
  if (!await tx.teacher.findFirst({ where, select: { userId: true } })) missing('Eligible teacher');
}

async function scopedClass(db: Prisma.TransactionClient, scope: AdminScope, id: string) {
  return await db.class.findFirst({ where: { id, ...classScope(scope) }, select: detail }) ?? missing('Class');
}

async function classDetail(db: Prisma.TransactionClient, row: ClassDetail) {
  const enrollments = await db.classStudent.findMany({
    where: { classId: row.id, student: { universityId: row.university.id, user: { role: 'STUDENT', deletedAt: null } } },
    orderBy: [{ enrolledAt: 'asc' }, { id: 'asc' }],
    select: { studentId: true, enrolledAt: true, student: { select: { user: { select: { name: true, email: true } } } } },
  });
  return {
    ...present(row), semester: row.semester, academicYear: row.academicYear, updatedAt: row.updatedAt, maxStudents: row.maxStudents,
    enrollments: enrollments.map(({ studentId, enrolledAt, student }) => ({
      studentId, enrolledAt, studentName: student.user.name, studentEmail: student.user.email,
    })),
  };
}

const activeFilter = { isActive: true, practiceCohortArchive: { is: null } } satisfies Prisma.ClassWhereInput;

export const adminClassRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  async function modify<T>(actor: string, id: string, change: (tx: Prisma.TransactionClient, row: ClassDetail) => Promise<T>,
    teacherId?: string, archive = false) {
    return db.$transaction(async (tx) => {
      const scope = await lockAdminScope(tx, actor);
      const row = await scopedClass(tx, scope, id);
      // Match the user-before-class lock order used by account and cohort changes.
      if (teacherId) await eligibleTeacher(tx, teacherId, row.university.id);
      await tx.$queryRaw`SELECT id FROM classes WHERE id = ${id}::uuid FOR UPDATE`;
      const locked = await scopedClass(tx, scope, id);
      if (locked.practiceCohortArchive && !archive) throw new AppError(409, 'CLASS_ARCHIVED', 'This class is archived.');
      return change(tx, locked);
    });
  }

  app.get('/classes', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { page, limit, universityId, degree, batch, isActive, search } = list.parse(request.query);
    const where: Prisma.ClassWhereInput = {
      ...classScope(scope, universityId), degree, batch, ...(isActive === true ? activeFilter : isActive === false ? { NOT: activeFilter } : {}),
      ...(search && { OR: [
        { name: { contains: search, mode: 'insensitive' } }, { code: { contains: search, mode: 'insensitive' } },
      ] }),
    };
    const [rows, total] = await db.$transaction([
      db.class.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit, select: summary }),
      db.class.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    const meta = pagination(page, limit, total);
    return { classes: rows.map(present), pagination: { ...meta, hasNext: page < meta.totalPages, hasPrev: page > 1 } };
  });

  app.get('/classes/:id', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { id } = idParam.parse(request.params);
    return db.$transaction(async (tx) => classDetail(tx, await scopedClass(tx, scope, id)), { isolationLevel: 'RepeatableRead' });
  });

  app.post('/classes', writeLimit, async (request, reply) => {
    const actor = (await authenticate(request)).id;
    const { universityId: requested, startDate, endDate, ...input } = create.parse(request.body);
    const universityId = selectedUniversity(await requireAdmin(db, actor), requested);
    const start = parseDate(startDate), end = parseDate(endDate);
    checkDates(start, end);
    try {
      const row = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM universities WHERE id = ${universityId}::uuid FOR KEY SHARE`;
        if (selectedUniversity(await lockAdminScope(tx, actor), requested) !== universityId) missing('University');
        if (!await tx.university.findUnique({ where: { id: universityId, isActive: true }, select: { id: true } })) missing('University');
        await eligibleTeacher(tx, input.primaryTeacherId, universityId);
        const created = await tx.class.create({ data: { ...input, code: input.code.toUpperCase(),
          universityId, startDate: start, endDate: end }, select: detail });
        await recordPracticeAudit(tx, actor, 'ADMIN_CREATE_CLASS', { id: created.id, type: 'Class', label: created.name, universityId });
        return classDetail(tx, created);
      });
      return reply.code(201).send(row);
    } catch (error) {
      if (isUniqueViolation(error, 'code')) throw new AppError(409, 'DUPLICATE_CLASS_CODE', 'The university already uses that class code.');
      throw error;
    }
  });

  app.put('/classes/:id', writeLimit, async (request) => {
    const actor = (await authenticate(request)).id;
    const { id } = idParam.parse(request.params);
    const { startDate, endDate, ...input } = changes.refine((value) => Object.keys(value).length > 0).parse(request.body);
    return modify(actor, id, async (tx, row) => {
      const start = parseDate(startDate), end = parseDate(endDate);
      checkDates(start === undefined ? row.startDate : start, end === undefined ? row.endDate : end);
      if (input.maxStudents !== undefined) {
        const invites = await tx.practiceCohortInvite.count({ where: { classId: id } });
        if (input.maxStudents < row._count.enrollments + invites) throw new AppError(409, 'CLASS_CAPACITY', 'Capacity cannot be lower than enrolled and invited seats.');
      }
      const updated = await tx.class.update({ where: { id }, data: { ...input, startDate: start, endDate: end }, select: detail });
      await recordPracticeAudit(tx, actor, 'ADMIN_UPDATE_CLASS', { id, type: 'Class', label: updated.name, universityId: row.university.id });
      return classDetail(tx, updated);
    });
  });

  app.put('/classes/:id/teacher', writeLimit, async (request) => {
    const actor = (await authenticate(request)).id;
    const { id } = idParam.parse(request.params);
    const { teacherId } = assign.parse(request.body);
    return modify(actor, id, async (tx, row) => {
      const updated = await tx.class.update({ where: { id }, data: { primaryTeacherId: teacherId }, select: detail });
      await recordPracticeAudit(tx, actor, 'ADMIN_ASSIGN_TEACHER', {
        id, type: 'Class', label: row.name, universityId: row.university.id, state: teacherId,
      });
      return classDetail(tx, updated);
    }, teacherId);
  });

  app.delete('/classes/:id', writeLimit, async (request) => {
    const actor = (await authenticate(request)).id;
    const { id } = idParam.parse(request.params);
    return modify(actor, id, async (tx, row) => {
      if (!row.practiceCohortArchive || row.isActive) {
        await tx.practiceCohortArchive.upsert({
          where: { classId: id }, create: { classId: id, archivedBy: actor }, update: {},
        });
        await tx.class.update({ where: { id }, data: { isActive: false } });
        await recordPracticeAudit(tx, actor, 'ADMIN_DELETE_CLASS', { id, type: 'Class', label: row.name, universityId: row.university.id, state: 'ARCHIVED' });
      }
      return { success: true };
    }, undefined, true);
  });

  app.get('/stats/classes', async (request) => {
    const where = classScope(await requireAdmin(db, (await authenticate(request)).id));
    const [groups, active] = await db.$transaction(async (tx) => {
      const groups = await tx.class.groupBy({ where, by: ['degree'], _count: { _all: true } });
      const active = await tx.class.count({ where: { ...where, ...activeFilter } });
      return [groups, active] as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const total = groups.reduce((sum, row) => sum + row._count._all, 0);
    return { total, active, inactive: total - active,
      byDegree: Object.fromEntries(groups.map((row) => [row.degree, row._count._all])), lastComputedAt: new Date() };
  });
};
