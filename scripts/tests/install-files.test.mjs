import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { contained, edit, installPlan, includeSource } from '../../integration/install-files.mjs';

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'codeclub-installer-'));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test('literal replacement preserves dollar sequences and distinguishes missing/ambiguous anchors', () => {
  assert.equal(edit('one anchor three', [['anchor', '$& $$ $`']], 'fixture'), 'one $& $$ $` three');
  assert.throws(() => edit('none', [['anchor', 'after']], 'fixture'), /found 0/);
  assert.throws(() => edit('anchor anchor', [['anchor', 'after']], 'fixture'), /found 2/);
});

test('destinations reject lexical and symlink escapes while permitting names beginning with two dots', async () => fixture(async root => {
  await assert.rejects(contained(root, '../escape'), /inside/);
  await assert.rejects(contained(root, resolve(root, '..', 'absolute-escape')), /inside/);
  assert.equal(await contained(root, '..cache/file'), join(root, '..cache/file'));
  await mkdir(join(root, 'inside'));
  await symlink(tmpdir(), join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(contained(root, 'link/escape'), /links/);
}));

test('source collection includes feature CSS used by imported routes', async () => fixture(async root => {
  const feature = join(root, 'features', 'roadmap');
  await mkdir(feature, { recursive: true });
  await writeFile(join(feature, 'Roadmap.tsx'), 'export const Roadmap = 1;\n');
  await writeFile(join(feature, 'roadmap.css'), '.roadmap { color: red; }\n');
  await writeFile(join(feature, 'notes.md'), 'not copied\n');
  const files = new Map();
  await includeSource(files, join(root, 'features'), 'frontend/src/features');
  assert.deepEqual([...files.keys()].sort(), [
    'frontend/src/features/roadmap/Roadmap.tsx',
    'frontend/src/features/roadmap/roadmap.css',
  ]);
}));

test('all destinations are rechecked before the first write', async () => fixture(async root => {  const a = join(root, 'a'), b = join(root, 'b');
  await writeFile(a, 'old a'); await writeFile(b, 'old b');
  const plan = installPlan({ target: root });
  plan.recordExisting('a', a, 'old a', 'new a');
  plan.recordExisting('b', b, 'old b', 'new b');
  await writeFile(b, 'concurrent edit');
  await assert.rejects(plan.report(true), /changed after preflight/);
  assert.equal(await readFile(a, 'utf8'), 'old a');
  assert.equal(await readFile(b, 'utf8'), 'concurrent edit');
}));

test('a write failure restores earlier changed files and removes earlier creations', async () => fixture(async root => {
  const a = join(root, 'a'); await writeFile(a, 'original');
  await writeFile(join(root, 'zz-blocked'), 'file, not directory');
  const plan = installPlan({ target: root });
  plan.recordExisting('a', a, 'original', 'updated');
  // Sort order writes 'created' first, then fails on the nested destination so the rollback branch
  // (restore the earlier update, remove the earlier creation) actually runs.
  await plan.addFiles(new Map([['created', 'new'], ['zz-blocked/nested', 'fail']]));
  await assert.rejects(plan.report(true));
  assert.equal(await readFile(a, 'utf8'), 'original');
  await assert.rejects(readFile(join(root, 'created')), { code: 'ENOENT' });
}));
