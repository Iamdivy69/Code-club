import 'dotenv/config';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import type { PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';
import { createDatabase } from './database.js';
import { isUniqueViolation } from './unique-violation.js';

const adminInput = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(14).max(72),
});

export type AdminResult = { status: 'created' | 'exists' };

/** Creates the first super admin. Idempotent: an existing email is reported, never rewritten. */
export async function createAdmin(db: PrismaClient, input: { email?: string; name?: string; password?: string }): Promise<AdminResult> {
  const value = adminInput.parse({ ...input, email: input.email?.trim().toLowerCase() });
  const existing = await db.user.findUnique({ where: { email: value.email }, select: { id: true, role: true } });
  if (existing) {
    if (existing.role !== 'SUPER_ADMIN') {
      throw new Error('That email already belongs to a non-super-admin account; choose another ADMIN_EMAIL.');
    }
    return { status: 'exists' };
  }
  try {
    await db.user.create({
      data: {
        email: value.email, name: value.name, role: 'SUPER_ADMIN', emailVerified: true,
        passwordHash: await bcrypt.hash(value.password, 12),
      },
    });
  } catch (error) {
    // Two concurrent runs can both pass the lookup; the unique email constraint decides.
    if (isUniqueViolation(error, 'email')) {
      const raced = await db.user.findUnique({ where: { email: value.email }, select: { role: true } });
      if (raced?.role === 'SUPER_ADMIN') return { status: 'exists' };
    }
    throw error;
  }
  return { status: 'created' };
}

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const name = process.env.ADMIN_NAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !name || !password) {
    throw new Error('Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD before running admin:create.');
  }
  if (password.length < 14) throw new Error('ADMIN_PASSWORD must be at least 14 characters.');
  const db = createDatabase(z.url().parse(process.env.DATABASE_URL));
  try {
    const result = await createAdmin(db, { email, name, password });
    console.log(result.status);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Admin creation failed.');
    process.exitCode = 1;
  });
}
