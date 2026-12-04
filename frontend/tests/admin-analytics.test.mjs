import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('university admins get their own analytics page', () => {
  assert.match(read('features/admin/admin-pages.ts'), /\['analytics', 'Analytics'\]/);
  assert.match(read('features/admin/AdminConsole.tsx'), /<Route path="analytics" element=\{<AdminAnalytics \/>\}/);
});

test('platform admins can filter analytics by university while scoped admins cannot', () => {
  const view = read('features/platform/AdminAnalytics.tsx');
  assert.match(view, /scope\.universities/);
  assert.match(view, /universityId/);
  assert.match(view, /All universities/);
  assert.match(view, /platformWide/);
  assert.match(view, /only includes students, teachers, classes, practice activity, roadmap progress and exams at this university/);
});

test('analytics reports university accounts, roadmap progress and exam pass/fail counts', () => {
  const view = read('features/platform/AdminAnalytics.tsx');
  assert.match(view, /data\.accounts\.teachers/);
  assert.match(view, /data\.classes\.total/);
  assert.match(view, /data\.roadmap\.chapters/);
  assert.match(view, /data\.exams\.held/);
  assert.match(view, /data\.exams\.passed/);
  assert.match(view, /data\.exams\.failed/);
});
