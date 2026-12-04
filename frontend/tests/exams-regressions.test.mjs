import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const workspace = read('features/exams/StudentExam.tsx');
const staff = read('features/exams/StaffExam.tsx');

test('the exam workspace uses exam endpoints for sample runs, autosave, official submits and receipts', () => {
  assert.match(workspace, /autosaveMs = 10_000/);
  assert.match(workspace, /'\/problems\/' \+ draft\.problemId \+ '\/draft'/);
  assert.match(workspace, /path \+ '\/run'/);
  assert.match(workspace, /path \+ '\/submit',[\s\S]*requestKey/);
  assert.match(workspace, /lobby\.latestReceipt/);
  assert.doesNotMatch(workspace, /\/judge\/|SolverHints|editorial|custom testcase/i);
});

test('the student countdown uses server time and finish requires confirmation', () => {
  assert.match(workspace, /useServerClock\(lobby\.serverNow\)/);
  assert.match(workspace, /Date\.parse\(lobby\.deadline\) <= now/);
  assert.match(workspace, /confirmation\.current\?\.showModal\(\)/);
  assert.match(workspace, /<dialog[\s\S]*Keep working[\s\S]*void finish\(\)/);
  assert.match(workspace, /exam\.status === 'RESULTS_RELEASED'[\s\S]*View results/);
});

test('the workspace reports browser integrity events and enforces the soft paste setting', () => {
  for (const event of ['FULLSCREEN_EXIT', 'TAB_HIDDEN', 'FOCUS_LOST', 'PASTE', 'COPY', 'RECONNECT']) assert.ok(workspace.includes("'" + event + "'"));
  assert.match(workspace, /if \(lobby\.exam\.blockPaste\) event\.preventDefault\(\)/);
  assert.match(workspace, /requestFullscreen\(\)/);
});

test('staff views poll live data and use authenticated release and CSV requests', () => {
  assert.match(staff, /base \+ '\/live', 5_000/);
  assert.match(staff, /base \+ '\/results\.csv', \{ responseType: 'blob' \}/);
  assert.match(staff, /base \+ '\/release', \{ release: data\?\.exam\.status !== 'RESULTS_RELEASED'/);
  assert.match(staff, /candidate\.status !== 'DISQUALIFIED'/);
  assert.match(read('features/practice/WorkspaceRoutes.tsx'), /path="exams\/\*"/);
});
