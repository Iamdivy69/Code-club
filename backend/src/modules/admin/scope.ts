import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { lockAccount } from '../../auth/account-state.js';
import { requireAdmin, type AdminScope } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';

export const idParam = z.object({ id: z.uuid() });
export const roles = z.enum(['STUDENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN']);
export const memberRoles = z.enum(['STUDENT', 'TEACHER']);
export const approval = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export const paginationQuery = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

export function pagination(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

export function userScope({ universityId }: AdminScope): Prisma.UserWhereInput {
  return {
    deletedAt: null,
    ...(universityId !== '*' && { OR: [
      { role: 'STUDENT', student: { universityId } },
      { role: 'TEACHER', teacher: { universityId } },
    ] }),
  };
}

export function missing(resource: string): never {
  throw new AppError(404, 'NOT_FOUND', resource + ' not found.');
}

export function selectedUniversity(scope: AdminScope, requested?: string) {
  if (scope.universityId !== '*') {
    if (requested && requested.toLowerCase() !== scope.universityId) return missing('University');
    return scope.universityId;
  }
  if (!requested) throw new AppError(400, 'UNIVERSITY_REQUIRED', 'Choose a university.');
  return requested.toLowerCase();
}

export async function lockAdminScope(tx: Prisma.TransactionClient, actor: string) {
  await lockAccount(tx, actor);
  return requireAdmin(tx, actor);
}

export async function lockUniversity(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM universities WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function lockScopedAccount(tx: Prisma.TransactionClient, scope: AdminScope, id: string) {
  if (!await tx.user.findFirst({ where: { id, ...userScope(scope) }, select: { id: true } })) missing('User');
  await lockAccount(tx, id);
}

export async function revokeAccountCredentials(tx: Prisma.TransactionClient, userId: string) {
  await tx.session.deleteMany({ where: { userId } });
  await tx.passwordResetToken.deleteMany({ where: { userId } });
}
