import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
describe.skipIf(!connection)('class-code index policy after migrations', () => {
  let db: ReturnType<typeof createDatabase>;
  const universityIds: string[] = [];
  const teachers: string[] = [];
  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use a disposable loopback database named practice_test.');
    }
    db = createDatabase(connection!);
    for (let index = 0; index < 2; index++) {
      const university = await db.university.create({ data: { name: 'Index policy fixture ' + randomUUID(), emailDomains: [] } });
      universityIds.push(university.id);
      const teacher = await db.user.create({ data: { name: 'Index policy teacher', email: randomUUID() + '@index.practice.test',
        role: 'TEACHER', emailVerified: true, passwordHash: 'not-for-login', teacher: { create: { universityId: university.id } } } });
      teachers.push(teacher.id);
    }
  });
  afterAll(async () => {
    if (!db) return;
    await db.class.deleteMany({ where: { universityId: { in: universityIds } } });
    await db.user.deleteMany({ where: { id: { in: teachers } } });
    await db.university.deleteMany({ where: { id: { in: universityIds } } });
    await db.$disconnect();
  });

  it('retains the valid full unique index and removes the redundant partial index', async () => {
    const indexes = await db.$queryRaw<Array<{ name: string; unique: boolean; valid: boolean; predicate: string | null }>>`
      SELECT index_rel.relname AS name, definition.indisunique AS unique,
        definition.indisvalid AS valid, pg_get_expr(definition.indpred, definition.indrelid) AS predicate
      FROM pg_index definition
      JOIN pg_class index_rel ON index_rel.oid = definition.indexrelid
      JOIN pg_class table_rel ON table_rel.oid = definition.indrelid
      JOIN pg_namespace namespace ON namespace.oid = table_rel.relnamespace
      WHERE namespace.nspname = current_schema() AND table_rel.relname = 'classes'
        AND index_rel.relname IN ('classes_university_id_code_key', 'unique_active_class_code')
      ORDER BY index_rel.relname`;
    expect(indexes).toEqual([{ name: 'classes_university_id_code_key', unique: true, valid: true, predicate: null }]);
  });

  it('rejects same-university code reuse after soft deletion and allows it in another university', async () => {
    const code = 'INDEX-' + randomUUID();
    const data = { name: 'Constraint fixture', code, degree: 'Test', batch: 'Test', universityId: universityIds[0]!, primaryTeacherId: teachers[0]! };
    const original = await db.class.create({ data });
    await expect(db.class.create({ data })).rejects.toMatchObject({ code: 'P2002' });
    await db.class.update({ where: { id: original.id }, data: { deletedAt: new Date(), isActive: false } });
    await expect(db.class.create({ data })).rejects.toMatchObject({ code: 'P2002' });
    const other = await db.class.create({ data: { ...data, universityId: universityIds[1]!, primaryTeacherId: teachers[1]! } });
    expect(other.code).toBe(code);
    expect(other.id).not.toBe(original.id);
    expect((await db.class.findUniqueOrThrow({ where: { universityId_code: { universityId: universityIds[0]!, code } } })).id).toBe(original.id);
  });
});
