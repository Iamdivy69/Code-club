import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database.js';
import { publishCatalogue, runPublication } from '../../scripts/catalogue-publish.mts';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;

describe.skipIf(!connection)('imported catalogue publication', () => {
  const source = 'publish-test-' + randomUUID();
  const adminEmail = `${source}@practice.test`;
  const teacherEmail = `teacher-${adminEmail}`;
  const actorIds: string[] = [];
  let db: ReturnType<typeof createDatabase>;

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use local practice_test.');
    }
    db = createDatabase(connection!);
    const passwordHash = await bcrypt.hash(randomUUID(), 4);
    for (const [email, role] of [[adminEmail, 'SUPER_ADMIN'], [teacherEmail, 'TEACHER']] as const) {
      const { id } = await db.user.create({ data: { email, name: 'Publication fixture', role, passwordHash } });
      actorIds.push(id);
    }
  });

  afterAll(async () => {
    if (!db) return;
    await db.auditLog.deleteMany({ where: { userId: { in: actorIds } } });
    await db.problem.deleteMany({ where: { slug: { startsWith: source } } });
    await db.user.deleteMany({ where: { id: { in: actorIds } } });
    await db.$disconnect();
  });

  async function problem(kind: string, { imported = true, published = false, mappedLegacy = false, contestOnly = false } = {}) {
    const slug = `${source}-${kind}`;
    return db.problem.create({ data: {
      slug, title: 'Publication fixture', description: 'Publication fixture', topic: 'Arrays', difficulty: 'EASY',
      isPublished: published,
      practiceContract: { create: {
        enabled: published, contestOnly, functionName: 'solve', parameterOrder: ['n'],
        ...(imported && { catalogue: { create: {
          source, sourceId: kind, sourceSlug: slug, sourceVersion: '1', sourceDigest: 'a'.repeat(64),
          contentDigest: 'b'.repeat(64), mappedLegacy, review: {}, display: {},
        } } }),
      } },
    }, select: { id: true, slug: true } });
  }

  it('requires an exact target for apply, previews without writing, and audits each transition once', async () => {
    const draft = await problem('draft');
    const mapped = await problem('mapped', { mappedLegacy: true });
    const exclusive = await problem('exclusive', { contestOnly: true });
    const already = await problem('already', { published: true });
    const original = await problem('original', { imported: false });
    const events = () => db.auditLog.findMany({ where: { userId: actorIds[0], eventType: 'practice_problem_published' } });
    const invoke = (args: string[]) => runPublication([`--admin-email=${adminEmail}`, `--source=${source}`, ...args], connection);
    const url = new URL(connection!);
    const target = `${url.hostname}:${url.port || '5432'}${url.pathname}`;

    await expect(invoke(['--apply'])).rejects.toThrow('--confirm-target=');
    await expect(invoke(['--apply', '--confirm-target=127.0.0.1:1/incorrect'])).rejects.toThrow('--confirm-target=');
    url.searchParams.set('port', '1');
    await expect(runPublication([`--admin-email=${adminEmail}`, '--apply', `--confirm-target=${target}`], url.href)).rejects.toThrow('DATABASE_URL authority');
    await expect(publishCatalogue(db, { adminEmail: teacherEmail, apply: true, source })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const preview = await invoke([]);
    expect(preview).toMatchObject({ mode: 'dry-run', imported: 4, pending: 3, published: 0, alreadyPublished: 1 });
    expect(await events()).toHaveLength(0);
    expect(await db.practiceProblemContract.count({ where: { enabled: true, problemId: { in: [draft.id, mapped.id, exclusive.id] } } })).toBe(0);

    const result = await invoke(['--apply', `--confirm-target=${target}`]);
    expect(result).toMatchObject({ mode: 'apply', imported: 4, pending: 3, published: 3 });
    const audited = await events();
    expect(audited.map(({ resourceId, resourceType, metadata }) => ({ resourceId, resourceType, metadata }))).toEqual(expect.arrayContaining(
      [draft, mapped, exclusive].map(({ id, slug }) => ({ resourceId: id, resourceType: 'problem', metadata: { label: slug } })),
    ));
    expect(audited).toHaveLength(3);
    const rows = await db.problem.findMany({ where: { slug: { startsWith: source } }, select: {
      slug: true, isPublished: true, practiceContract: { select: { enabled: true } },
    } });
    expect(Object.fromEntries(rows.map((row) => [row.slug, [row.isPublished, row.practiceContract?.enabled]]))).toEqual({
      [draft.slug]: [true, true], [already.slug]: [true, true], [original.slug]: [false, false],
      [mapped.slug]: [false, true], [exclusive.slug]: [false, true],
    });
    expect(await publishCatalogue(db, { adminEmail, apply: true, source })).toMatchObject({ alreadyPublished: 4, pending: 0, published: 0 });
    expect(await events()).toHaveLength(3);
  }, 30_000);
});
