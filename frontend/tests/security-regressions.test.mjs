import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

async function module(entry) {
  const compiled = await build({ entryPoints: [fileURLToPath(new URL(entry, import.meta.url))], bundle: true, write: false,
    platform: 'neutral', format: 'cjs' });
  const record = { exports: {} };
  runInNewContext(compiled.outputFiles[0].text, { module: record, exports: record.exports, URL, Map });
  return record.exports;
}

test('feedback URL accepts only explicit http(s) links', async () => {
  const { feedbackHref } = await module('../src/app/feedback-url.ts');
  assert.equal(feedbackHref(' https://feedback.example.com/form '), 'https://feedback.example.com/form');
  assert.equal(feedbackHref('http://127.0.0.1:3000/feedback'), 'http://127.0.0.1:3000/feedback');
  for (const value of ['', '   ', 'feedback.example.com', '/feedback', 'javascript:alert(1)', 'data:text/html,hi', undefined, 42]) {
    assert.equal(feedbackHref(value), undefined, String(value));
  }
});

test('hint cache is scoped to the signed-in account and cleared on logout', async () => {
  const cache = await module('../src/features/practice/hint-cache.ts');
  const alice = cache.hintCacheKey('alice', 'two-sum');
  const bob = cache.hintCacheKey('bob', 'two-sum');
  assert.notEqual(alice, bob);
  cache.rememberHint(alice, 2, 'alice hint');
  cache.rememberHint(alice, 1, 'alice nudge');
  assert.equal(JSON.stringify(cache.cachedHints(alice)), JSON.stringify({ 1: 'alice nudge', 2: 'alice hint' }));
  assert.equal(cache.cachedHints(alice, 2), 'alice hint');
  assert.equal(cache.cachedHints(bob), undefined);
  assert.equal(cache.cachedHints(cache.hintCacheKey(undefined, 'two-sum')), undefined);
  cache.clearHintCache();
  assert.equal(cache.cachedHints(alice), undefined);
});
