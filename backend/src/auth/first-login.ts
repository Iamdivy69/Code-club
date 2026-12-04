import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../errors.js';
import { enabledAccount, lockAccount } from './account-state.js';

export const firstLoginTokenPrefix = 'first-login:';
const lifetimeMs = 10 * 60_000;
const digest = (raw: string) => firstLoginTokenPrefix + createHash('sha256').update(raw).digest('hex');
const invalid = () => new AppError(400, 'INVALID_RESET_TOKEN', 'This password setup expired. Sign in again.');

export async function issueFirstLoginReset(tx: Prisma.TransactionClient, userId: string) {
  const resetToken = randomBytes(32).toString('hex');
  await tx.passwordResetToken.deleteMany({ where: { userId, token: { startsWith: firstLoginTokenPrefix } } });
  await tx.passwordResetToken.create({
    data: { userId, token: digest(resetToken), expiresAt: new Date(Date.now() + lifetimeMs) },
  });
  return { mustResetPassword: true as const, resetToken, expiresIn: lifetimeMs / 1000 };
}

export function passwordUnchanged() {
  return new AppError(400, 'PASSWORD_UNCHANGED', 'Choose a password different from your current password.');
}

export async function prepareFirstLoginReset(db: PrismaClient, raw: string, password: string, verificationRequired: boolean) {
  const token = digest(raw);
  const account = { ...enabledAccount, mustResetPassword: true, mfaEnabled: false, ...(verificationRequired && { emailVerified: true }) };
  const record = await db.passwordResetToken.findUnique({
    where: { token, expiresAt: { gt: new Date() }, user: account },
    select: { userId: true, user: { select: { passwordHash: true } } },
  });
  if (!record) throw invalid();
  if (await bcrypt.compare(password, record.user.passwordHash)) throw passwordUnchanged();
  const passwordHash = await bcrypt.hash(password, 12);
  return {
    userId: record.userId,
    async apply(tx: Prisma.TransactionClient) {
      const { userId } = record;
      await lockAccount(tx, userId);
      const user = await tx.user.findUnique({
        where: { id: userId, ...account, passwordHash: record.user.passwordHash }, select: { id: true },
      });
      if (!user) throw invalid();
      const used = await tx.passwordResetToken.deleteMany({ where: { userId, token, expiresAt: { gt: new Date() } } });
      if (!used.count) throw invalid();
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.session.deleteMany({ where: { userId } });
      await tx.user.update({ where: { id: userId }, data: { passwordHash, mustResetPassword: false } });
    },
  };
}
