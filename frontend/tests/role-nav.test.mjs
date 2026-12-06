import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const iconNames = [
  'Award', 'BarChart3', 'Bell', 'BookOpenCheck', 'BriefcaseBusiness', 'Building2', 'CalendarCheck',
  'ClipboardCheck', 'Code2', 'Compass', 'FileUp', 'GraduationCap', 'History', 'KeyRound', 'Layers',
  'ListChecks', 'Map', 'MessagesSquare', 'Route', 'Settings2', 'ShieldCheck', 'Terminal', 'Trophy',
  'UserCheck', 'UserRound', 'UsersRound',
];

const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../src/app/nav.ts', import.meta.url))],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  plugins: [{
    name: 'role-nav-icons',
    setup(builder) {
      builder.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'icons', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: iconNames.map((name) => `export const ${name} = { icon: ${JSON.stringify(name)} };`).join('\n'),
      }));
    },
  }],
});

const nav = (() => {
  const module = { exports: {} };
  runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports, URLSearchParams });
  return module.exports;
})();

const ids = (entries) => Array.from(entries, (entry) => entry.id);
const labels = (entries, role) => Array.from(entries, (entry) => nav.entryLabel(entry, role));
const sectionLabels = (role) => Array.from(nav.sectionsForRole(role), (section) => section.label);

test('each role sees exactly its approved primary navigation', () => {
  assert.deepEqual(ids(nav.visibleEntries(nav.primaryNav, 'STUDENT')), ['problems', 'study', 'roadmap', 'contests', 'exams']);
  assert.deepEqual(ids(nav.visibleEntries(nav.primaryNav, 'TEACHER')), ['classes', 'problems', 'contests', 'exams', 'problem-bank']);
  assert.deepEqual(ids(nav.visibleEntries(nav.primaryNav, 'ADMIN')), ['admin', 'exams', 'problem-bank']);
  assert.deepEqual(ids(nav.visibleEntries(nav.primaryNav, 'SUPER_ADMIN')), ['admin', 'problem-bank', 'audit', 'analytics']);
  assert.deepEqual(ids(nav.visibleEntries(nav.primaryNav)), []);
});

test('the searchable page map is the strict role matrix', () => {
  const searchable = (role) => labels(nav.searchablePages(role), role);

  assert.deepEqual(searchable('STUDENT'), [
    'Problems', 'Study', 'Roadmap', 'Contests', 'Exams',
    'Compiler', 'Mock interviews', 'Leaderboard', 'Certifications', 'Editions', 'Practice plans',
    'Community', 'Placement', 'Notifications',
    'Profile and settings', 'Sign-in methods',
  ]);

  assert.deepEqual(searchable('TEACHER'), [
    'My classes', 'Problems', 'Contests', 'Exams', 'Problem bank',
    'Compiler', 'Contest problems', 'Notifications',
    'Profile and settings', 'Sign-in methods',
  ]);

  const admin = searchable('ADMIN');
  assert.deepEqual(admin.slice(0, 3), ['Admin console', 'Exams', 'Problem bank']);
  assert.ok(admin.includes('Analytics'));
  assert.ok(admin.includes('Users'));
  assert.ok(admin.includes('Bulk import'));
  assert.ok(admin.includes('Roadmap editor'));
  assert.ok(!admin.includes('Problems'));
  assert.ok(!admin.includes('Contests'));
  assert.ok(!admin.includes('Study'));
  assert.ok(!admin.includes('Placement'));

  const platform = searchable('SUPER_ADMIN');
  assert.deepEqual(platform.slice(0, 4), ['Platform console', 'Problem bank', 'Audit log', 'Analytics']);
  assert.ok(platform.includes('Universities'));
  assert.ok(platform.includes('Admins'));
  assert.ok(platform.includes('Roadmap editor'));
  assert.ok(!platform.includes('Problems'));
  assert.ok(!platform.includes('Exams'));
  assert.ok(!platform.includes('Contests'));
  assert.ok(!platform.includes('Study'));
  assert.ok(!platform.includes('Leaderboard'));
  assert.ok(!platform.includes('Mock interviews'));
});

test('the command palette groups use role-specific labels', () => {
  assert.deepEqual(sectionLabels('STUDENT'), ['Practice', 'Learn', 'Community', 'Account']);
  assert.deepEqual(sectionLabels('TEACHER'), ['Teaching', 'Problem library', 'Tools', 'Account']);
  assert.deepEqual(sectionLabels('ADMIN'), ['Administration', 'Account']);
  assert.deepEqual(sectionLabels('SUPER_ADMIN'), ['Administration', 'Account']);
});

test('role homes and the route guard keep each role in its workspace', () => {
  assert.equal(nav.roleHome('STUDENT'), '/practice');
  assert.equal(nav.roleHome('TEACHER'), '/practice/classes');
  assert.equal(nav.roleHome('ADMIN'), '/practice/admin');
  assert.equal(nav.roleHome('SUPER_ADMIN'), '/practice/admin');

  const guard = (role, path, search = '') => nav.guardTarget(role, path, search);

  assert.equal(guard('STUDENT', '/practice/dashboard'), null);
  assert.equal(guard('STUDENT', '/practice/competitions'), null);
  assert.equal(guard('STUDENT', '/practice/problem-bank'), '/practice');
  assert.equal(guard('STUDENT', '/practice/admin/users'), '/practice');
  assert.equal(guard('STUDENT', '/practice/classes'), '/practice');

  assert.equal(guard('TEACHER', '/practice/classes'), null);
  assert.equal(guard('TEACHER', '/practice/solve/two-sum'), null);
  assert.equal(guard('TEACHER', '/solve/two-sum'), null);
  assert.equal(guard('TEACHER', '/practice/exams/staff/exam-1'), null);
  assert.equal(guard('TEACHER', '/practice/roadmap/classes/class-1'), null);
  assert.equal(guard('TEACHER', '/practice/roadmap/classes/class-1/students/student-1'), null);
  assert.equal(guard('TEACHER', '/practice/competitions/my-problems'), null);
  assert.equal(guard('TEACHER', '/practice/notifications'), null);
  assert.equal(guard('TEACHER', '/practice/dashboard'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/roadmap'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/leaderboard'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/placement'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/placement', '?view=student'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/placement', '?view=college'), null, 'staff college tools stay reachable as a deep link');
  assert.equal(guard('TEACHER', '/practice/placement', '?view=recruiter'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/admin'), '/practice/classes');
  assert.equal(guard('TEACHER', '/practice/classes-archive'), null, 'unknown paths fall through to not found');

  assert.equal(guard('ADMIN', '/practice/admin'), null);
  assert.equal(guard('ADMIN', '/practice/admin/users'), null);
  assert.equal(guard('ADMIN', '/practice/exams'), null);
  assert.equal(guard('ADMIN', '/practice/exams/staff/exam-1/results'), null);
  assert.equal(guard('ADMIN', '/practice/problem-bank'), null);
  assert.equal(guard('ADMIN', '/practice'), '/practice/admin');
  assert.equal(guard('ADMIN', '/practice/competitions'), '/practice/admin');
  assert.equal(guard('ADMIN', '/practice/study'), null, 'unknown paths are left to the router');
  assert.equal(guard('ADMIN', '/practice/dashboard'), '/practice/admin');

  assert.equal(guard('SUPER_ADMIN', '/practice/admin/universities'), null);
  assert.equal(guard('SUPER_ADMIN', '/practice/admin/audit'), null);
  assert.equal(guard('SUPER_ADMIN', '/practice/admin/roadmap'), null);
  assert.equal(guard('SUPER_ADMIN', '/practice/exams'), '/practice/admin');
  assert.equal(guard('SUPER_ADMIN', '/practice/leaderboard'), '/practice/admin');
  assert.equal(guard('SUPER_ADMIN', '/practice/solve/two-sum'), null, 'problem bank deep links open the solver');
  assert.equal(guard('ADMIN', '/practice/solve/two-sum'), null, 'problem bank deep links open the solver');
  assert.equal(guard('SUPER_ADMIN', '/practice/placement'), '/practice/admin');
  assert.equal(guard('SUPER_ADMIN', '/practice/placement', '?view=review'), null, 'recruiter reviews keep their deep link');
  assert.equal(guard('ADMIN', '/practice/placement', '?view=review'), '/practice/admin');
});

test('public and account deep links stay open', () => {
  for (const role of ['STUDENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN']) {
    assert.equal(nav.guardTarget(role, '/account'), null);
    assert.equal(nav.guardTarget(role, '/account/profile'), null);
    assert.equal(nav.guardTarget(role, '/practice/notifications'), null);
    assert.equal(nav.guardTarget(role, '/practice/p/some-handle'), null);
    assert.equal(nav.guardTarget(role, '/practice/verify/cert-id'), null);
    assert.equal(nav.guardTarget(role, '/practice/verify-profile/proof-id'), null);
  }
  assert.equal(nav.guardTarget(undefined, '/practice/admin'), null);
});

test('account destinations differ for learners and staff', () => {
  const profile = nav.accountNav.find((entry) => entry.id === 'profile-settings');
  assert.equal(nav.entryTo(profile, 'STUDENT'), '/practice/dashboard?tab=profile');
  assert.equal(nav.entryTo(profile, 'TEACHER'), '/account/profile');
  assert.equal(nav.entryTo(profile, 'ADMIN'), '/account/profile');
  assert.equal(nav.entryTo(profile, 'SUPER_ADMIN'), '/account/profile');
});

test('path matching follows role-specific destinations and solve pages', () => {
  const problems = nav.primaryNav.find((entry) => entry.id === 'problems');
  assert.equal(nav.matchesPath(problems, '/practice', '', 'STUDENT'), true);
  assert.equal(nav.matchesPath(problems, '/practice/solve/two-sum', '', 'TEACHER'), true);
  assert.equal(nav.matchesPath(problems, '/solve/two-sum', '', 'TEACHER'), true);

  const exams = nav.primaryNav.find((entry) => entry.id === 'exams');
  assert.equal(nav.matchesPath(exams, '/practice/exams/staff/exam-1', '', 'TEACHER'), true);
  assert.equal(nav.matchesPath(exams, '/practice/examinations', '', 'TEACHER'), false);
});
