import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const password = 'analytics-scope-password';
const prefix = 'analytics-scope-' + randomUUID();
const api = '/api/practice/admin/analytics';
const time = (offset: number) => new Date(Date.now() + offset);
type Actor = { id: string; email: string; token: string };

describe.skipIf(!connection)('university analytics scope with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  const schoolA = randomUUID(), schoolB = randomUUID();
  const classA = randomUUID(), classB = randomUUID();
  const problemId = randomUUID(), chapterId = randomUUID(), roadmapProblemId = randomUUID();
  const examA = randomUUID(), examB = randomUUID();
  const actorIds: string[] = [];
  let adminA: Actor, adminB: Actor, superAdmin: Actor, noScope: Actor;
  let studentA: Actor, studentB: Actor, teacherA: Actor, teacherB: Actor;

  async function account(name: string, role: UserRole, universityId?: string): Promise<Actor> {
    const email = prefix + '-' + name + '@example.test';
    const hash = await bcrypt.hash(password, 4);
    const row = await db.user.create({ data: {
      name, email, role, emailVerified: true, passwordHash: hash,
      ...(role === 'ADMIN' && universityId && { adminProfile: { create: { universityId } } }),
      ...(role === 'TEACHER' && universityId && { teacher: { create: { universityId } } }),
      ...(role === 'STUDENT' && universityId && { student: { create: {
        universityId, registerNumber: name, degree: 'CS', batch: '2026',
      } } }),
    } });
    actorIds.push(row.id);
    const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
    expect(response.statusCode, response.body).toBe(200);
    return { id: row.id, email, token: response.json().accessToken };
  }

  function get(path = '', actor?: Actor) {
    return app.inject({ url: api + path, headers: actor ? { authorization: 'Bearer ' + actor.token } : undefined });
  }

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') throw new Error('Use local practice_test.');
    db = createDatabase(connection!);
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'analytics-scope-test-signing-secret',
    }, async () => ({ status: 3, stdout: '', stderr: '', compileOutput: '', time: .001, memory: 1 }));
    await db.university.createMany({ data: [
      { id: schoolA, name: prefix + ' A', emailDomains: [] },
      { id: schoolB, name: prefix + ' B', emailDomains: [] },
    ] });
    adminA = await account('admin-a', 'ADMIN', schoolA);
    adminB = await account('admin-b', 'ADMIN', schoolB);
    superAdmin = await account('platform', 'SUPER_ADMIN');
    noScope = await account('no-scope', 'ADMIN');
    teacherA = await account('teacher-a', 'TEACHER', schoolA);
    teacherB = await account('teacher-b', 'TEACHER', schoolB);
    studentA = await account('student-a', 'STUDENT', schoolA);
    studentB = await account('student-b', 'STUDENT', schoolB);
    await db.class.createMany({ data: [
      { id: classA, universityId: schoolA, primaryTeacherId: teacherA.id, name: 'Class A', code: 'AN-A-' + prefix.slice(-8), degree: 'CS', batch: '2026' },
      { id: classB, universityId: schoolB, primaryTeacherId: teacherB.id, name: 'Class B', code: 'AN-B-' + prefix.slice(-8), degree: 'CS', batch: '2026' },
    ] });
    await db.classStudent.createMany({ data: [
      { classId: classA, studentId: studentA.id }, { classId: classB, studentId: studentB.id },
    ] });
    await db.problem.create({ data: {
      id: problemId, slug: prefix, title: 'Analytics fixture problem', topic: 'Arrays', difficulty: 'EASY',
      description: 'Return the value.', isPublished: true, starterCode: { javascript: 'function solve() {}' },
      practiceContract: { create: { functionName: 'solve', parameterOrder: [], enabled: true } },
    } });
    const submission = (userId: string, verdict: 'ACCEPTED' | 'WRONG_ANSWER', language = 'javascript') => ({
      userId, problemId, problemVersion: 1, language, code: '// analytics fixture', verdict,
      passed: Number(verdict === 'ACCEPTED'), total: 1, visiblePassed: Number(verdict === 'ACCEPTED'), hiddenPassed: 0,
      requestKey: randomUUID(), requestDigest: 'analytics-scope',
    });
    await db.practiceSubmission.createMany({ data: [
      submission(studentA.id, 'ACCEPTED'), submission(studentA.id, 'WRONG_ANSWER'), submission(studentB.id, 'ACCEPTED', 'python'),
    ] });
    await db.roadmapChapter.create({ data: { id: chapterId, order: 1, title: 'Analytics chapter' } });
    await db.roadmapProblem.create({ data: {
      id: roadmapProblemId, chapterId, order: 1, title: 'Analytics roadmap item', difficulty: 'EASY', topic: 'Arrays', problemId,
    } });
    await db.roadmapProgress.createMany({ data: [
      { studentId: studentA.id, roadmapProblemId, status: 'SOLVED', solvedAt: time(-60_000) },
      { studentId: studentB.id, roadmapProblemId, status: 'ATTEMPTED' },
    ] });
    const exam = (id: string, title: string, universityId: string, ownerId: string, classId: string) => ({
      id, ownerId, universityId, classIds: [classId], title, instructions: 'Analytics fixture',
      startsAt: time(-3_600_000), endsAt: time(3_600_000), durationMinutes: 60, lateJoinMinutes: 10,
      status: 'RESULTS_RELEASED' as const, resultsReleasedAt: time(-60_000), allowedLanguages: ['javascript'],
      requireFullscreen: false, blockPaste: false, maxFocusLosses: 3, autoDisqualify: false,
      autoSubmitDrafts: true, showResults: true,
    });
    const candidate = (examId: string, userId: string, className: string, decision: 'PASS' | 'FAIL') => ({
      examId, userId, classNames: [className], joinedAt: time(-1_200_000), startedAt: time(-1_100_000),
      submittedAt: time(-300_000), status: 'SUBMITTED' as const, decision, score: decision === 'PASS' ? 10 : 0,
    });
    await db.practiceExam.createMany({ data: [
      exam(examA, 'Analytics exam A', schoolA, teacherA.id, classA),
      exam(examB, 'Analytics exam B', schoolB, teacherB.id, classB),
    ] });
    await db.practiceExamProblem.createMany({ data: [
      { examId: examA, problemId, position: 0, marks: 10, contentVersion: 1 },
      { examId: examB, problemId, position: 0, marks: 10, contentVersion: 1 },
    ] });
    await db.practiceExamCandidate.createMany({ data: [
      candidate(examA, studentA.id, 'Class A', 'PASS'),
      candidate(examB, studentB.id, 'Class B', 'FAIL'),
    ] });
  }, 45_000);

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    await db.practiceExam.deleteMany({ where: { universityId: { in: [schoolA, schoolB] } } });
    await db.roadmapChapter.deleteMany({ where: { id: chapterId } });
    await db.problem.deleteMany({ where: { id: problemId } });
    await db.class.deleteMany({ where: { universityId: { in: [schoolA, schoolB] } } });
    await db.user.deleteMany({ where: { id: { in: actorIds } } });
    await db.university.deleteMany({ where: { id: { in: [schoolA, schoolB] } } });
    await db.$disconnect();
  });

  it('pins a university ADMIN to its own students, teachers, classes, practice, roadmap and exams', async () => {
    const own = await get('', adminA);
    expect(own.statusCode, own.body).toBe(200);
    const data = own.json();
    expect(data.scope).toMatchObject({ platform: false, universityId: schoolA, universityName: prefix + ' A', universities: [] });
    expect(data.accounts).toMatchObject({ students: 1, activeStudents: 1, teachers: 1, activeTeachers: 1, registrationsToday: 2,
      recruiters: 0, activeRecruiters: 0, members: 0, activeMembers: 0 });
    expect(data.classes).toEqual({ total: 1, active: 1 });
    expect(data.approvals).toEqual({ recruiters: 0, officers: 0, teachers: 0 });
    expect(data.practice).toMatchObject({ submissions: 2, accepted: 1, acceptanceRate: 50 });
    const roadmapItems = await db.roadmapProblem.count();
    expect(data.roadmap).toMatchObject({ items: roadmapItems, students: 1, solved: 1, attempted: 0, inProgress: 0,
      completionPercent: Math.round(1000 * 1 / roadmapItems) / 10 });
    expect(data.roadmap.chapters).toEqual(expect.arrayContaining([expect.objectContaining({ id: chapterId, items: 1, solved: 1 })]));
    expect(data.exams).toMatchObject({ held: 1, participants: 1, taken: 1, released: 1, passed: 1, failed: 0 });
    expect(data.exams.results).toEqual([expect.objectContaining({ id: examA, candidates: 1, passed: 1, failed: 0 })]);
    for (const privateValue of [studentB.email, teacherB.email, 'Analytics exam B']) expect(own.body).not.toContain(privateValue);
    expect((await get('', adminB)).json().exams.results).toEqual([expect.objectContaining({ id: examB, passed: 0, failed: 1 })]);
    expect((await get('?universityId=' + schoolB, adminA)).statusCode).toBe(404);
    expect((await get('?universityId=' + schoolB, adminB)).statusCode).toBe(200);
    for (const actor of [studentA, teacherA, noScope]) expect((await get('', actor)).statusCode, actor.email).toBe(403);
    expect((await get('/trend?bucket=daily', teacherA)).statusCode).toBe(403);
    expect((await get()).statusCode).toBe(401);
  }, 15_000);

  it('keeps the platform-wide page for SUPER_ADMIN and lets it filter one university', async () => {
    const platform = await get('', superAdmin);
    expect(platform.statusCode, platform.body).toBe(200);
    const all = platform.json();
    expect(all.scope).toMatchObject({ platform: true, universityId: null, universityName: null });
    expect(all.scope.universities.map((row: { id: string }) => row.id)).toEqual(expect.arrayContaining([schoolA, schoolB]));
    expect(all.accounts.students).toBeGreaterThanOrEqual(2);
    expect(all.accounts.teachers).toBeGreaterThanOrEqual(2);
    expect(all.classes.total).toBeGreaterThanOrEqual(2);
    expect(all.exams.held).toBeGreaterThanOrEqual(2);
    expect(all.exams.participants).toBeGreaterThanOrEqual(2);
    expect(all.exams.taken).toBeGreaterThanOrEqual(2);
    expect(all.exams.passed).toBeGreaterThanOrEqual(1);
    expect(all.exams.failed).toBeGreaterThanOrEqual(1);
    expect(all.exams.results.map((row: { id: string }) => row.id)).toEqual(expect.arrayContaining([examA, examB]));

    const filtered = await get('?universityId=' + schoolB, superAdmin);
    expect(filtered.statusCode, filtered.body).toBe(200);
    expect(filtered.json().scope).toMatchObject({ platform: true, universityId: schoolB, universityName: prefix + ' B' });
    expect(filtered.json().accounts).toMatchObject({ students: 1, teachers: 1 });
    expect(filtered.json().classes).toEqual({ total: 1, active: 1 });
    expect(filtered.json().practice).toMatchObject({ submissions: 1, accepted: 1, acceptanceRate: 100 });
    expect(filtered.json().roadmap).toMatchObject({ students: 1, solved: 0, attempted: 1, inProgress: 0, completionPercent: 0 });
    expect(filtered.json().exams).toMatchObject({ held: 1, participants: 1, taken: 1, released: 1, passed: 0, failed: 1 });
    expect(filtered.json().exams.results).toEqual([expect.objectContaining({ id: examB })]);
    expect(filtered.body).not.toContain(studentA.email);
    expect((await get('?universityId=' + randomUUID(), superAdmin)).statusCode).toBe(404);
  }, 15_000);

  it('scopes registrations and practice trends to the same university', async () => {
    const sum = (body: { periods: Array<{ registrations: number; submissions: number }> }, field: 'registrations' | 'submissions') =>
      body.periods.reduce((total, period) => total + period[field], 0);
    const own = await get('/trend?bucket=daily', adminA);
    expect(own.statusCode, own.body).toBe(200);
    expect(sum(own.json(), 'registrations')).toBe(2);
    expect(sum(own.json(), 'submissions')).toBe(2);
    const other = await get('/trend?bucket=daily', adminB);
    expect(sum(other.json(), 'registrations')).toBe(2);
    expect(sum(other.json(), 'submissions')).toBe(1);
    expect((await get('/trend?bucket=daily&universityId=' + schoolB, adminA)).statusCode).toBe(404);
    const filtered = await get('/trend?bucket=monthly&universityId=' + schoolA, superAdmin);
    expect(filtered.statusCode, filtered.body).toBe(200);
    expect(sum(filtered.json(), 'registrations')).toBe(2);
    expect(sum(filtered.json(), 'submissions')).toBe(2);
    expect((await get('/trend?bucket=invalid', adminA)).statusCode).toBe(400);
  }, 15_000);
});
