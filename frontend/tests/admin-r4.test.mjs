import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('analytics keeps every platform and university metric exposed by the API', () => {
  const view = read('features/platform/AdminAnalytics.tsx');
  for (const binding of [
    'data.exams.released',
    'data.roadmap.inProgress',
    'data.accounts.activeMembers',
    'data.accounts.activeRecruiters',
    'data.exams.held',
    'data.exams.passed',
    'data.exams.failed',
  ]) assert.match(view, new RegExp(binding.replaceAll('.', '\\.')));
  assert.match(view, /number\.format\(row\.accepted\)/);
});

test('bulk user actions stay inside the backend write budget', () => {
  const view = read('features/admin/Users.tsx');
  assert.match(view, /query\.set\('limit', '30'\)/);
  assert.match(view, /Promise\.allSettled/);
  assert.match(view, /Up to 30 per action/);
});

test('the CSV stepper and Problem Bank verification report are explicit for assistive tech', () => {
  const stepper = read('features/admin/BulkAccounts.tsx');
  assert.match(stepper, /aria-current=\{index === step \? 'step' : undefined\}/);
  const bank = read('features/practice/ProblemBank.tsx');
  assert.match(bank, /result\.status === 'passed' \? 'Passed' : 'Failed'/);
  assert.match(bank, /languageLabel\(result\.language\)/);
});

test('class creation restores the disclosure relationship', () => {
  const classes = read('features/admin/Classes.tsx');
  assert.match(classes, /aria-expanded=\{creating\}/);
  assert.match(classes, /aria-controls="class-create-panel"/);
  assert.match(classes, /id="class-create-panel"/);
});
