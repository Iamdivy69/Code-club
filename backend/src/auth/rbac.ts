import type { Prisma, UserRole } from '@prisma/client';
import { AppError } from '../errors.js';
import { enabledAccount } from './account-state.js';

const select = {
  id: true, role: true, emailVerified: true,
  adminProfile: { select: { universityId: true, university: { select: { isActive: true } } } },
  teacher: { select: { universityId: true, university: { select: { isActive: true } } } },
} satisfies Prisma.UserSelect;
type RoleAccount = Prisma.UserGetPayload<{ select: typeof select }>;
export type AdminScope = { universityId: string };

function forbidden(message = 'You do not have access to this feature.'): never {
  throw new AppError(403, 'FORBIDDEN', message);
}

export function requireRole(...roles: UserRole[]) {
  return async (db: Prisma.TransactionClient, id: string) => {
    const user = await db.user.findFirst({
      where: { id, role: { in: roles }, ...enabledAccount, mustResetPassword: false, mfaEnabled: false, practiceAccountRestriction: { is: null } },
      select,
    });
    if (!user) return forbidden();
    return user;
  };
}

export function adminScope(user: Pick<RoleAccount, 'role' | 'adminProfile'>): AdminScope {
  if (user.role === 'SUPER_ADMIN') return { universityId: '*' };
  if (user.role !== 'ADMIN' || !user.adminProfile?.university.isActive) {
    return forbidden('An active university administrator profile is required.');
  }
  return { universityId: user.adminProfile.universityId };
}

const admin = requireRole('ADMIN', 'SUPER_ADMIN');

export async function requireAdmin(db: Prisma.TransactionClient, id: string) {
  return adminScope(await admin(db, id));
}

export const requireSuperAdmin = requireRole('SUPER_ADMIN');

function approvedTeacher(user: RoleAccount) {
  if (!user.emailVerified || !user.teacher?.university.isActive) {
    return forbidden('An approved teacher account with a verified email is required.');
  }
  return { universityId: user.teacher.universityId };
}

const teacher = requireRole('TEACHER');
export async function requireApprovedTeacher(db: Prisma.TransactionClient, id: string) {
  return approvedTeacher(await teacher(db, id));
}

const teacherOrAdmin = requireRole('TEACHER', 'ADMIN', 'SUPER_ADMIN');
export async function requireTeacherOrAdmin(db: Prisma.TransactionClient, id: string) {
  const user = await teacherOrAdmin(db, id);
  return user.role === 'TEACHER' ? approvedTeacher(user) : adminScope(user);
}

/** Like requireTeacherOrAdmin, but also returns the database role so callers can narrow staff scope. */
export async function requireTeacherOrAdminActor(db: Prisma.TransactionClient, id: string) {
  const user = await teacherOrAdmin(db, id);
  return { ...(user.role === 'TEACHER' ? approvedTeacher(user) : adminScope(user)), role: user.role };
}
