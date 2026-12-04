import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/features/practice/problem-bank-input.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs',
});
const module = { exports: {} };
runInNewContext(bundle.outputFiles[0].text, { module, exports: module.exports, TextEncoder });
const { canOpenProblemBank, readProblemBundle } = module.exports;
const template = readFileSync(new URL('../public/problem-bank-template.json', import.meta.url), 'utf8');

test('the Problem Bank is available to authors and administrators', () => {
  for (const role of ['TEACHER', 'ADMIN', 'SUPER_ADMIN']) assert.equal(canOpenProblemBank(role), true);
  for (const role of ['STUDENT', 'TUTOR', undefined]) assert.equal(canOpenProblemBank(role), false);
});

test('the download is importable as a bundle and as one problem with a BOM', () => {
  const problems = readProblemBundle(template);
  assert.equal(problems.length, 1);
  assert.ok(problems[0].hiddenTestcases.length >= 5);
  assert.ok(problems[0].referenceSolutions.javascript);
  assert.equal(readProblemBundle('\uFEFF' + JSON.stringify(problems[0]))[0].meta.slug, problems[0].meta.slug);
});

test('the upload accepts 50 rows and rejects malformed and oversized files', () => {
  const one = JSON.parse(template)[0];
  assert.equal(readProblemBundle(JSON.stringify(Array(50).fill(one))).length, 50);
  assert.throws(() => readProblemBundle(JSON.stringify(Array(51).fill(one))), /between 1 and 50/);
  assert.throws(() => readProblemBundle('[]'), /between 1 and 50/);
  assert.throws(() => readProblemBundle('{'), { name: 'SyntaxError' });
  assert.throws(() => readProblemBundle(' '.repeat(2 * 1024 * 1024)), /smaller than 2 MiB/);
});
