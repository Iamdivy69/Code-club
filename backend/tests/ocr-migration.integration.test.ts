import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database.js';
import { tokenHash } from '../src/auth/sessions.js';
import { backfillRefreshHashes } from '../../scripts/backfill-refresh-hash.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const signing = { JWT_SECRET: 'fixture-only-pepper-at-least-32-characters' };
describe.skipIf(!connection)('OCR forward migrations and safe legacy refresh-hash backfill', () => {
  let db: ReturnType<typeof createDatabase>;
  beforeAll(() => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/practice_test') throw new Error('Use the disposable loopback practice_test database.');
    db = createDatabase(connection!);
  });
  afterAll(async () => { await db?.$disconnect(); });
  async function temporarySessions(tx: Prisma.TransactionClient) {
    await tx.$executeRaw`CREATE TEMP TABLE sessions (id uuid PRIMARY KEY, refresh_token text, refresh_token_hash text) ON COMMIT DROP`;
  }
  it('previews without writing, applies the same peppered hashes as auth, and is idempotent', async () => {
    await db.$transaction(async tx => {
      await temporarySessions(tx);
      const id = randomUUID(); const token = 'legacy-fixture-only-token';
      await tx.$executeRaw`INSERT INTO sessions (id, refresh_token) VALUES (${id}::uuid, ${token})`;
      expect(await backfillRefreshHashes(tx, signing)).toMatchObject({ mode: 'preview', checked: 1, missing: 1, remainingUnhashed: 1 });
      expect((await tx.$queryRaw<Array<{ hash: string | null }>>`SELECT refresh_token_hash AS hash FROM sessions`)[0]!.hash).toBeNull();
      expect(await backfillRefreshHashes(tx, signing, true)).toMatchObject({ mode: 'apply', checked: 1, missing: 1, remainingUnhashed: 0 });
      expect((await tx.$queryRaw<Array<{ hash: string }>>`SELECT refresh_token_hash AS hash FROM sessions`)[0]!.hash).toBe(tokenHash(token, signing));
      expect(await backfillRefreshHashes(tx, signing, true)).toMatchObject({ checked: 1, missing: 0 });
    });
  });
  it('uses private material for RSA-only signing configuration', async () => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const rsa = { JWT_PRIVATE_KEY: Buffer.from(pair.privateKey).toString('base64') };
    await db.$transaction(async tx => {
      await temporarySessions(tx);
      await tx.$executeRaw`INSERT INTO sessions (id, refresh_token) VALUES (${randomUUID()}::uuid, 'rsa-fixture-token')`;
      await backfillRefreshHashes(tx, rsa, true);
      expect((await tx.$queryRaw<Array<{ hash: string }>>`SELECT refresh_token_hash AS hash FROM sessions`)[0]!.hash).toBe(tokenHash('rsa-fixture-token', rsa));
    });
  });
  it('rolls back every update if a later existing hash was made with a different pepper', async () => {
    await db.$transaction(async tx => {
      await temporarySessions(tx);
      await tx.$executeRaw`INSERT INTO sessions (id, refresh_token, refresh_token_hash) VALUES
        ('00000000-0000-4000-8000-000000000001', 'missing-hash-fixture', NULL),
        ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'wrong-pepper-fixture', ${tokenHash('wrong-pepper-fixture', { JWT_SECRET: 'different-fixture-pepper' })})`;
      await tx.$executeRaw`SAVEPOINT backfill_fixture`;
      await expect(backfillRefreshHashes(tx, signing, true)).rejects.toThrow(/does not match/);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT backfill_fixture`;
      expect((await tx.$queryRaw<Array<{ hash: string | null }>>`SELECT refresh_token_hash AS hash FROM sessions ORDER BY id`)[0]!.hash).toBeNull();
    });
  });
  it('handles absent plaintext after migration and refuses a missing hash column', async () => {
    await db.$transaction(async tx => {
      await tx.$executeRaw`CREATE TEMP TABLE sessions (id uuid PRIMARY KEY, refresh_token_hash text) ON COMMIT DROP`;
      expect(await backfillRefreshHashes(tx, signing, true)).toMatchObject({ alreadyMigrated: true, checked: 0 });
      await tx.$executeRaw`ALTER TABLE sessions DROP COLUMN refresh_token_hash`;
      await expect(backfillRefreshHashes(tx, signing)).rejects.toThrow(/add-refresh-token-hash migration/);
    });
  });
  it('keeps bulk-import ownership required and Restrict while dropping only redundant indexes', async () => {
    const foreign = await db.$queryRaw<Array<{ deleteAction: string; notNull: boolean }>>`
      SELECT c.confdeltype::text AS "deleteAction", a.attnotnull AS "notNull"
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'created_by'
      WHERE c.conrelid = 'public.bulk_imports'::regclass AND c.conname = 'bulk_imports_created_by_fkey'`;
    expect(foreign).toEqual([{ deleteAction: 'r', notNull: true }]);
    const indexes = await db.$queryRaw<Array<{ name: string }>>`SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'`;
    const names = new Set(indexes.map(row => row.name));
    for (const name of ['users_email_idx', 'problems_slug_idx', 'sessions_refresh_token_hash_idx', 'email_verification_tokens_token_idx', 'password_reset_tokens_token_idx']) expect(names.has(name)).toBe(false);
    for (const name of ['users_email_key', 'problems_slug_key', 'sessions_refresh_token_hash_key', 'email_verification_tokens_token_key', 'password_reset_tokens_token_key']) expect(names.has(name)).toBe(true);
  });
  it('blocks hard deletion of an audit owner while retaining the import row', async () => {
    const rollback = new Error('rollback disposable audit fixture');
    await expect(db.$transaction(async tx => {
      const owner = await tx.user.create({ data: { name: 'Audit fixture', email: randomUUID() + '@migration.test', passwordHash: 'not-for-login', role: 'SUPER_ADMIN' } });
      const university = await tx.university.create({ data: { name: randomUUID(), emailDomains: [] } });
      const audit = await tx.bulkImport.create({ data: { createdBy: owner.id, universityId: university.id, fileName: 'fixture.csv', total: 0, successful: 0, failed: 0 } });
      await tx.$executeRaw`SAVEPOINT audit_owner_delete`;
      await expect(tx.user.delete({ where: { id: owner.id } })).rejects.toMatchObject({ code: 'P2003' });
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT audit_owner_delete`;
      expect(await tx.bulkImport.findUnique({ where: { id: audit.id }, select: { createdBy: true } })).toEqual({ createdBy: owner.id });
      throw rollback;
    })).rejects.toBe(rollback);
  });

});
