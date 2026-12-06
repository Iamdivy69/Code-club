import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireAdmin, type AdminScope } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import type { PracticeOptions } from '../practice/routes.js';
import { recordPracticeAudit } from './audit.js';
import {
  approval, idParam, lockAdminScope, lockScopedAccount, lockUniversity, memberRoles, missing,
  pagination, paginationQuery, revokeAccountCredentials, roles, userScope,
} from './scope.js';

const list = z.object({
  ...paginationQuery, role: roles.optional(), isActive: z.stringbool().optional(),
  approvalStatus: approval.optional(), search: z.string().trim().max(100).optional(),
  universityId: z.uuid().optional(),
});
const update = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(), isActive: z.boolean().optional(),
}).refine((data) => Object.keys(data).length > 0);
const studentInput = z.strictObject({
  registerNumber: z.string().trim().min(1).max(50),
  degree: z.string().trim().min(1).max(100),
  batch: z.string().trim().min(1).max(20),
});
const changeRole = z.strictObject({ role: roles, student: studentInput.optional() });
const reject = z.strictObject({ reason: z.string().trim().max(500).optional() });
const writeLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

const summary = {
  id: true, name: true, email: true, role: true, isActive: true, approvalStatus: true, approvedAt: true,
  rejectionReason: true, emailVerified: true, loginCount: true, lastLoginAt: true, createdAt: true,
} satisfies Prisma.UserSelect;
const university = { id: true, name: true } as const;
const detail = {
  ...summary, emailVerifiedAt: true, approvedBy: true, updatedAt: true,
  student: { select: { registerNumber: true, degree: true, batch: true, university: { select: university } } },
  teacher: { select: { department: true, university: { select: university } } },
  adminProfile: { select: { university: { select: university } } },
} satisfies Prisma.UserSelect;
type Account = Prisma.UserGetPayload<{ select: typeof detail }>;

function presentSummary({ id, ...row }: Prisma.UserGetPayload<{ select: typeof summary }>) {
  return { userId: id, ...row };
}

function present({ student, teacher, adminProfile, ...row }: Account) {
  return {
    ...presentSummary(row),
    student: row.role === 'STUDENT' && student ? { ...student, universityName: student.university.name } : null,
    teacher: row.role === 'TEACHER' && teacher ? { ...teacher, universityName: teacher.university.name } : null,
    adminProfile: row.role === 'ADMIN' ? adminProfile : null,
  };
}

function universityOf(user: Account) {
  if (user.role === 'STUDENT') return user.student?.university.id;
  if (user.role === 'TEACHER') return user.teacher?.university.id;
  return user.adminProfile?.university.id;
}

async function scopedUser(db: Prisma.TransactionClient, scope: AdminScope, id: string) {
  return await db.user.findFirst({ where: { id, ...userScope(scope) }, select: detail }) ?? missing('User');
}

type Change = { data: Prisma.UserUpdateInput; event: 'ADMIN_UPDATE_USER' | 'ADMIN_CHANGE_ROLE' | 'ADMIN_APPROVE_USER' | 'ADMIN_REJECT_USER' | 'ADMIN_DEACTIVATE_USER';
  state?: string; reason?: string; revoke?: boolean };

export const adminUserRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  async function modify(actor: string, id: string, change: (tx: Prisma.TransactionClient, target: Account) => Promise<Change> | Change,
    roleUniversity?: string) {
    return db.$transaction(async (tx) => {
      if (roleUniversity) await lockUniversity(tx, roleUniversity);
      const scope = await lockAdminScope(tx, actor);
      if (actor === id && scope.universityId === '*') throw new AppError(403, 'PROTECTED_ACCOUNT', 'Your own administrator account is protected.');
      await lockScopedAccount(tx, scope, id);
      const target = await scopedUser(tx, scope, id);
      if (target.role === 'SUPER_ADMIN') throw new AppError(403, 'PROTECTED_ACCOUNT', 'Super administrator accounts are protected.');
      if (roleUniversity && universityOf(target) !== roleUniversity) missing('User');
      const result = await change(tx, target);
      if (result.revoke) await revokeAccountCredentials(tx, id);
      const updated = await tx.user.update({ where: { id }, data: result.data, select: detail });
      await recordPracticeAudit(tx, actor, result.event, {
        id, type: 'User', label: updated.name, universityId: universityOf(updated), state: result.state, reason: result.reason,
      });
      return present(updated);
    });
  }

  app.get('/users', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { page, limit, search, universityId, ...filters } = list.parse(request.query);
    if (universityId && scope.universityId !== '*' && scope.universityId !== universityId.toLowerCase()) missing('University');
    const matchingUniversity: Prisma.UserWhereInput | undefined = universityId && scope.universityId === '*' ? {
      OR: [
        { role: 'STUDENT', student: { universityId } },
        { role: 'TEACHER', teacher: { universityId } },
        { role: 'ADMIN', adminProfile: { universityId } },
      ],
    } : undefined;
    const where: Prisma.UserWhereInput = { ...filters, AND: [
      userScope(scope),
      ...(matchingUniversity ? [matchingUniversity] : []),
      ...(search ? [{ OR: [
        { name: { contains: search, mode: 'insensitive' as const } },
        { email: { contains: search, mode: 'insensitive' as const } },
      ] }] : []),
    ] };
    const [rows, total] = await db.$transaction([
      db.user.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit, select: summary }),
      db.user.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { users: rows.map(presentSummary), pagination: pagination(page, limit, total) };
  });

  app.get('/users/:id', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    return present(await scopedUser(db, scope, idParam.parse(request.params).id));
  });

  app.put('/users/:id', writeLimit, async (request) => {
    const actor = (await authenticate(request)).id;
    const { id } = idParam.parse(request.params);
    const data = update.parse(request.body);
    return modify(actor, id, () => ({
      data, event: 'ADMIN_UPDATE_USER', state: data.isActive === undefined ? undefined : data.isActive ? 'ACTIVE' : 'INACTIVE',
      revoke: data.isActive === false,
    }));
  });

  app.delete('/users/:id', writeLimit, async (request, reply) => {
    const actor = (await authenticate(request)).id;
    await modify(actor, idParam.parse(request.params).id, () => ({
      data: { isActive: false }, event: 'ADMIN_DEACTIVATE_USER', state: 'INACTIVE', revoke: true,
    }));
    return reply.code(204).send();
  });

  app.put('/users/:id/role', writeLimit, async (request) => {
    const actor = (await authenticate(request)).id;
    const { id } = idParam.parse(request.params);
    const scope = await requireAdmin(db, actor);
    const target = await scopedUser(db, scope, id);
    const input = changeRole.parse(request.body);
    const universityId = universityOf(target);
    if (!universityId) throw new AppError(409, 'UNIVERSITY_REQUIRED', 'The user needs a university profile.');
    return modify(actor, id, async (tx, user) => {
      if (!memberRoles.safeParse(user.role).success || !memberRoles.safeParse(input.role).success) {
        throw new AppError(403, 'PROTECTED_ROLE', 'Role changes are limited to students and teachers.');
      }
      const role = input.role;
      const event = 'ADMIN_CHANGE_ROLE';
      if (role === user.role) return { data: {}, event, state: role };

      const destination = role === 'TEACHER' ? user.teacher : user.student;
      if (destination && destination.university.id !== universityId) {
        throw new AppError(409, 'UNIVERSITY_MISMATCH', 'The prior role profile belongs to another university.');
      }
      if (role === 'STUDENT' && user.role === 'TEACHER') {
        // A demoted teacher can no longer manage their cohorts, so leaving owned classes behind
        // makes them unmanageable. Require reassignment first.
        const owned = await tx.class.count({ where: { primaryTeacherId: id, deletedAt: null } });
        if (owned) throw new AppError(409, 'TEACHER_CLASSES', 'Reassign or delete this teacher’s classes before changing the role.');
      }
      const school = await tx.university.findUnique({ where: { id: universityId, isActive: true }, select: { maxStudents: true, maxTeachers: true } });
      if (!school) missing('University');
      const limit = role === 'TEACHER' ? school.maxTeachers : school.maxStudents;
      if (limit !== null) {
        const count = await tx.user.count({ where: { ...userScope({ universityId }), role } });
        if (count >= limit) throw new AppError(409, 'UNIVERSITY_CAPACITY', 'The university has no remaining seats for this role.');
      }
      const data: Prisma.UserUpdateInput = {
        role, approvalStatus: role === 'TEACHER' ? 'PENDING' : 'APPROVED',
        approvedAt: role === 'STUDENT' ? new Date() : null,
        approvedBy: role === 'STUDENT' ? actor : null, rejectionReason: null,
      };
      if (role === 'TEACHER' && !user.teacher) data.teacher = { create: { universityId } };
      if (role === 'STUDENT' && !user.student) {
        if (!input.student) throw new AppError(400, 'STUDENT_PROFILE_REQUIRED', 'Enter the register number, degree, and batch.');
        if (await tx.student.findUnique({ where: { registerNumber_universityId: { registerNumber: input.student.registerNumber, universityId } } })) {
          throw new AppError(409, 'REGISTER_NUMBER_EXISTS', 'This register number is already in use.');
        }
        data.student = { create: { ...input.student, universityId } };
      }
      return { data, event, state: role, revoke: true };
    }, universityId);
  });

  for (const action of ['approve', 'reject'] as const) {
    app.route({ method: ['POST', 'PUT'], url: '/users/:id/' + action, config: writeLimit.config, handler: async (request) => {
      const actor = (await authenticate(request)).id;
      const { id } = idParam.parse(request.params);
      const { reason } = (action === 'reject' ? reject : z.strictObject({})).parse(request.body ?? {}) as { reason?: string };
      return modify(actor, id, (_tx, user) => {
        if (user.role !== 'TEACHER') throw new AppError(409, 'TEACHER_REQUIRED', 'Only teacher accounts can be reviewed.');
        if (action === 'approve' && !user.teacher) missing('Teacher profile');
        const approved = action === 'approve';
        const state = approved ? 'APPROVED' : 'REJECTED';
        return {
          data: { approvalStatus: state, approvedAt: approved ? new Date() : null, approvedBy: approved ? actor : null,
            rejectionReason: approved ? null : reason || null },
          event: approved ? 'ADMIN_APPROVE_USER' : 'ADMIN_REJECT_USER', state, reason, revoke: !approved,
        };
      });
    } });
  }

  app.get('/stats', async (request) => {
    const where = userScope(await requireAdmin(db, (await authenticate(request)).id));
    const groups = await db.user.groupBy({
      by: ['role', 'isActive', 'approvalStatus'], where, _count: { _all: true },
    });
    const byRole = { STUDENT: 0, TEACHER: 0, ADMIN: 0, SUPER_ADMIN: 0 };
    let total = 0, active = 0, pendingApprovals = 0;
    for (const row of groups) {
      const count = row._count._all;
      byRole[row.role] += count;
      total += count;
      if (row.isActive) active += count;
      if (row.role === 'TEACHER' && row.approvalStatus === 'PENDING') pendingApprovals += count;
    }
    return { total, active, inactive: total - active, pendingApprovals, byRole };
  });
};
