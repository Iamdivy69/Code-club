import { createHash } from 'node:crypto';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { open, readFile, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parse } from 'dotenv';
import { createDatabase } from '../backend/src/database.js';
import { readManifest, scanCatalogue } from '../backend/src/modules/practice/catalogue-source.js';
import { persistCatalogue } from '../backend/src/modules/practice/catalogue-store.js';
import { versionTransaction } from '../backend/src/modules/practice/version-transaction.js';
import { requirePracticeAdmin } from '../backend/src/modules/admin/access.js';
import { recordPracticeAudit } from '../backend/src/modules/admin/audit.js';
const root = resolve(import.meta.dirname, '..');
const apply = process.argv.includes('--apply');
const url = URL.parse(process.env.DATABASE_URL ?? '');
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !['/practice', '/practice_catalogue'].includes(url.pathname)) {
  throw new Error('Set DATABASE_URL to the intended loopback practice or practice_catalogue database.');
}
const target = url.hostname + ':' + (url.port || '5432') + url.pathname;
if (apply && !process.argv.includes('--confirm-target=' + target)) throw new Error('Publication requires --confirm-target=' + target + ' and --backup=<verified pg_dump custom archive>.');
let backup: { path: string; sha256: string; verification: string } | undefined;
if (apply) {
  const path = process.argv.find(arg => arg.startsWith('--backup='))?.slice('--backup='.length);
  if (!path) throw new Error('Pass --backup=<pg_dump custom archive> before publication.');
  const file = resolve(path);
  const handle = await open(file, 'r');
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, 5, 0);
    assert.ok(bytesRead === 5 && header.toString() === 'PGDMP', 'Backup must be a nonempty pg_dump custom archive.');
  } finally { await handle.close(); }
  // Stream the hash: production-sized dumps must not be loaded into the operator heap.
  const sha256 = createHash('sha256');
  for await (const chunk of createReadStream(file)) sha256.update(chunk as Buffer);
  backup = { path: relative(root, file), sha256: sha256.digest('hex'), verification: 'custom archive header and SHA256; operator must verify target and restore before publication' };
}
const db = createDatabase(url.href);
const reviews = await readManifest(resolve(root, '.local/catalogue/candidate/reviewed.json'));
assert.equal(reviews.source, 'code-club');
const scan = await scanCatalogue(resolve(root, '.local/catalogue/candidate/problems'), reviews);
const expectedEntries = Object.keys(reviews.entries).length;
assert.equal(scan.candidates.size, expectedEntries); assert.equal(scan.reports.length, expectedEntries);
try {
  const preview = await persistCatalogue(db, reviews, scan);
  assert.ok(preview.every(row => row.status === 'new' || row.status === 'unchanged'));
  if (!apply) { console.log(JSON.stringify({ mode: 'preview', entries: preview.length, publication: 'read-edit-only', classifications: Object.fromEntries([...new Set(preview.map(row => row.status))].map(status => [status, preview.filter(row => row.status === status).length])) })); }
  else {
    const env = parse(await readFile(resolve(root, '.local/rehearsal/clean.env')));
    assert.ok(env.PRACTICE_WEB_PORT, 'Set PRACTICE_WEB_PORT in the rehearsal env.');
    const origin = process.env.PRACTICE_ORIGIN ?? 'http://127.0.0.1:' + env.PRACTICE_WEB_PORT;
    const login = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@practice.test', password: env.PRACTICE_STAFF_PASSWORD }) });
    assert.equal(login.status, 200); const actor = z.object({ user: z.object({ id: z.uuid(), role: z.enum(['ADMIN', 'SUPER_ADMIN']) }) }).parse(await login.json()).user;
    const existing = await db.problem.findMany({ where: { practiceContract: { catalogue: { is: null } } }, select: { id: true, slug: true, isPublished: true }, orderBy: { id: 'asc' } });
    const imported = await persistCatalogue(db, reviews, scan, true);
    assert.equal(imported.length, expectedEntries); assert.ok(imported.every(row => row.status === 'new' || row.status === 'unchanged'));
    const published = await versionTransaction(db, async tx => {
      await requirePracticeAdmin(tx, actor.id);
      const rows = await tx.practiceCatalogueEntry.findMany({ where: { source: reviews.source, sourceSlug: { in: [...scan.candidates.keys()] } }, select: { problemId: true, sourceSlug: true, contentDigest: true, sourceDigest: true, contract: { select: { contestOnly: true, enabled: true, problem: { select: { slug: true, isPublished: true } } } } }, orderBy: { sourceSlug: 'asc' } });
      assert.equal(rows.length, expectedEntries); assert.ok(rows.every(row => !row.contract.contestOnly));
      for (const row of rows) {
        assert.equal(row.contentDigest, scan.candidates.get(row.sourceSlug)!.contentDigest);
        assert.equal(row.sourceDigest, scan.candidates.get(row.sourceSlug)!.sourceDigest);
        if (!row.contract.enabled || !row.contract.problem.isPublished) {
          await tx.problem.update({ where: { id: row.problemId }, data: { isPublished: true, practiceContract: { update: { enabled: true } } } });
          await recordPracticeAudit(tx, actor.id, 'practice_problem_published', { id: row.problemId, type: 'problem', label: row.contract.problem.slug, state: 'read-edit-only' });
        }
      }
      return rows.map(row => ({ id: row.problemId, slug: row.contract.problem.slug, sourceDigest: row.sourceDigest, contentDigest: row.contentDigest }));
    }, 30_000);
    assert.deepEqual(await db.problem.findMany({ where: { id: { in: existing.map(row => row.id) } }, select: { id: true, slug: true, isPublished: true }, orderBy: { id: 'asc' } }), existing);
    const compare = await persistCatalogue(db, reviews, scan); assert.ok(compare.every(row => row.status === 'unchanged'));
    const counts = { total: await db.problem.count(), published: await db.problem.count({ where: { isPublished: true, practiceContract: { enabled: true, contestOnly: false } } }), readingOnly: published.length, originalExecutable: existing.length };
    const report = { mode: 'read-edit-publication', schemaVersion: 2, publishedOn: new Date().toISOString(), source: reviews.source, version: reviews.version, backup, counts, existingProblemIdsAndPublicationPreserved: true, repeatCompareUnchangedCount: compare.length, execution: 'Imported catalogue Run, custom Run and Submit rejected before judge calls; full runtime verification remains open', readingOnlyProblems: published };
    await writeFile(resolve(root, 'integration/catalogue/publication-report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ verdict: 'PASS', ...counts, repeatCompareUnchangedCount: compare.length }));
  }
} finally { await db.$disconnect(); }
