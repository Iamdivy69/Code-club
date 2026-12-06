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
  assert.match(workspace, /data\.decision/);
  assert.match(workspace, /data\.comment/);
  assert.match(workspace, /data\.suggestedScore/);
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

test('exam and contest builders expose the server-enforced submit grace', () => {
  const builder = read('features/exams/ExamBuilder.tsx');
  const competitions = read('features/platform/Competitions.tsx');
  assert.match(builder, /submitGraceSeconds/);
  assert.match(builder, /min=\{0\} max=\{300\}/);
  assert.match(builder, /A new\s+submission received after the deadline is refused/);
  assert.match(competitions, /name="grace" min=\{0\} max=\{300\} defaultValue=\{5\}/);
  assert.match(competitions, /submitGraceSeconds: Number\(form\.get\('grace'\)\)/);
});

test('staff grade final marks with decisions and can re-grade permanent failures', () => {
  assert.match(staff, /target \+ '\/grades'/);
  assert.match(staff, /decision: decision \|\| null, comment/);
  assert.match(staff, /base \+ '\/attempts\/' \+ id \+ '\/regrade'/);
  assert.match(staff, /Release will publish the suggested score for/);
  assert.match(staff, /base \+ '\/candidates', \{ studentId, extensionMinutes/);
});

test('exam UI keeps the page on paging, uses decimal marks and gates exam-wide actions', () => {
  assert.match(workspace, /const \[lastGood, setLastGood\] = useState<ExamLobby>/);
  assert.match(workspace, /const queuedKey = Object\.values\(receipts\)/);
  assert.match(staff, /useExamResource<ExamStaffDetail>\([^)]*, 0, true\)/);
  assert.match(staff, /step="0\.01"/);
  assert.match(staff, /live && data\.canManage/);
  assert.match(staff, /data && data\.canManage && \['ENDED', 'RESULTS_RELEASED'\]/);
  assert.match(read('features/exams/common.tsx'), /setInterval\(\(\) => setTick\(performance\.now\(\)\), 1000\)/);
});

test('exam progress is a separate section on every progress view', () => {
  const progress = read('features/exams/ExamProgress.tsx');
  assert.match(progress, /Exam scores are kept separate from practice and roadmap progress/);
  assert.match(read('features/platform/Study.tsx'), /<ExamProgressSection exams=\{data\.exams\} \/>/);
  assert.match(read('features/platform/LearnerAnalytics.tsx'), /<ExamProgressSection exams=\{exams\} \/>/);
  assert.match(read('features/roadmap/TeacherRoadmap.tsx'), /ExamProgressSection exams=\{data\.exams\} resultPath=/);
  assert.match(read('features/platform/AdminAnalytics.tsx'), /data\.exams\.results/);
});
