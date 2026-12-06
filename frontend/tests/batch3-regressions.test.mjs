import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const compiled = await build({
  stdin: {
    contents: "export { languageLabel } from './src/features/practice/language-labels.ts'; export { initials } from './src/ui/utils.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs',
});
const module = { exports: {} };
runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports });
const { languageLabel, initials } = module.exports;

test('practice languages render their canonical labels', () => {
  assert.equal(languageLabel('cpp'), 'C++');
  assert.equal(languageLabel('javascript'), 'JavaScript');
  assert.equal(languageLabel('typescript'), 'TypeScript');
  assert.equal(languageLabel('python'), 'Python');
  assert.equal(languageLabel('unknown'), 'unknown');
});

test('avatar initials keep astral code points intact', () => {
  assert.equal(initials('😀 Tester'), '😀T');
  assert.equal(initials('Ada Lovelace'), 'AL');
  assert.equal(initials('  '), '?');
});

test('shipped contest and learner progress tracks keep a host fallback', () => {
  for (const file of ['src/features/platform/contests.css', 'src/features/platform/learner.css', 'src/features/platform/placement.css']) {
    const css = readFileSync(new URL(file, new URL('../', import.meta.url)), 'utf8');
    assert.match(css, /var\(--track, var\(--surface-chip\)\)/, file);
  }
});
