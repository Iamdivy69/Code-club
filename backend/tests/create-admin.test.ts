import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdmin } from '../src/create-admin.js';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const password = 'pilot-admin-password-01';

describe.skipIf(!connection)('create admin', () => {
  let db: ReturnType<typeof createDatabase>;
  const emails: string[] = [];

  beforeAll(() => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use a disposable loopback database named practice_test.');
    }
    db = createDatabase(connection!);
  });

  afterAll(async () => {
    if (emails.length) await db.user.deleteMany({ where: { email: { in: emails } } });
    await db.$disconnect();
  });

  it('creates one verified super admin and leaves an existing account untouched', async () => {
    const email = 'create-admin-' + randomUUID() + '@practice.test';
    emails.push(email);
    expect(await createAdmin(db, { email, name: 'Pilot Admin', password })).toEqual({ status: 'created' });
    expect(await createAdmin(db, { email, name: 'Pilot Admin', password })).toEqual({ status: 'exists' });
    expect(await createAdmin(db, { email, name: 'Pilot Admin', password: 'a-different-password-14' }))
      .toEqual({ status: 'exists' });
    expect(await db.user.count({ where: { email, role: 'SUPER_ADMIN' } })).toBe(1);
    const row = await db.user.findUniqueOrThrow({ where: { email }, select: { emailVerified: true, passwordHash: true } });
    expect(row.emailVerified).toBe(true);
    expect(await bcrypt.compare(password, row.passwordHash)).toBe(true);
    expect(await bcrypt.compare('a-different-password-14', row.passwordHash)).toBe(false);
  });

  it('refuses a password shorter than fourteen characters and a missing field', async () => {
    const email = 'create-admin-short-' + randomUUID() + '@practice.test';
    emails.push(email);
    await expect(createAdmin(db, { email, name: 'Pilot Admin', password: 'too-short' })).rejects.toThrow();
    await expect(createAdmin(db, { email, name: 'Pilot Admin' })).rejects.toThrow();
    expect(await db.user.count({ where: { email } })).toBe(0);
  });

  it('does not report a non-super-admin account as an existing admin', async () => {
    const email = 'create-admin-student-' + randomUUID() + '@practice.test';
    emails.push(email);
    await db.user.create({ data: { email, name: 'Student Owner', passwordHash: 'not-for-login', role: 'STUDENT', emailVerified: true } });
    await expect(createAdmin(db, { email, name: 'Pilot Admin', password }))
      .rejects.toThrow(/non-super-admin/);
    const row = await db.user.findUniqueOrThrow({ where: { email }, select: { role: true } });
    expect(row.role).toBe('STUDENT');
  });
});
