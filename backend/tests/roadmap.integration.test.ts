import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import type { PracticePublicationScope, PracticeVerdict, Prisma, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedRoadmap } from '../prisma/roadmap.js';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';
import type { Roadmap, RoadmapAdminView, RoadmapClassProgress, RoadmapStats, RoadmapStudentProgress } from '../src/modules/practice/contracts.js';
import { executionPolicy } from '../src/modules/practice/execution-policy.js';
import { backfillRoadmapProgress, lockRoadmap } from '../src/modules/roadmap/progress.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const prefix = 'roadmap-' + randomUUID();
const universityId = randomUUID(), otherUniversity = randomUUID();
const chapterId = randomUUID(), secondChapter = randomUUID(), hiddenChapter = randomUUID();
const classId = randomUUID(), otherClass = randomUUID(), crossClass = randomUUID();
const digest = 'b'.repeat(64);
const passCode = 'function solve(n) { return n; }';
const failCode = 'function solve(n) { return -1; }';
type Actor = { id: string; token: string };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

function problemData(slug: string, options: {
  scope?: PracticePublicationScope; university?: string; catalogue?: string; judged?: boolean; difficulty?: 'EASY' | 'MEDIUM' | 'HARD';
} = {}): Prisma.ProblemCreateInput {
  return { slug, title: slug, description: 'Return n.', topic: 'Arrays', difficulty: options.difficulty ?? 'EASY',
    isPublished: options.scope !== 'DRAFT', starterCode: { javascript: passCode }, practiceContract: { create: {
      enabled: true, hiddenSetEnabled: options.judged ?? true, functionName: 'solve', parameterOrder: ['n'],
      publicationScope: options.scope, ...(options.university && { bankUniversity: { connect: { id: options.university } } }),
      ...(options.scope && { verificationState: 'VERIFIED' }),
      cases: { create: [{ position: 0, hidden: false, inputJson: '{"n":1}', expectedOutputJson: '1' },
        { position: 0, hidden: true, inputJson: '{"n":1}', expectedOutputJson: '1' }] },
      ...(options.catalogue && { catalogue: { create: { source: prefix, sourceId: slug, sourceSlug: slug,
        sourceVersion: '1', sourceDigest: digest, contentDigest: options.catalogue, review: {}, display: {} } } }),
    } },
  };
}

describe.skipIf(!connection)('Roadmap with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  let directory: string | undefined;
  let releaseFile: string | undefined;
  let student: Actor, classmate: Actor, unenrolled: Actor, outsider: Actor;
  let teacher: Actor, peerTeacher: Actor, pendingTeacher: Actor, unverifiedTeacher: Actor;
  let admin: Actor, otherAdmin: Actor, unscopedAdmin: Actor, platform: Actor;
  const accounts: string[] = [];
  const problems = new Map<string, { id: string; slug: string; itemId?: string }>();

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use local practice_test.');
    }
    db = createDatabase(connection!);
    directory = await mkdtemp(join(tmpdir(), 'codeclub-roadmap-'));
    releaseFile = join(directory, 'allowlist.json');
    await writeFile(releaseFile, JSON.stringify({ version: 1, entries: {
      [prefix + '-released']: { contentDigest: digest, languages: ['javascript'] },
      [prefix + '-stale-digest']: { contentDigest: digest, languages: ['javascript'] },
    } }));
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'roadmap-local-integration-signing-key',
      PRACTICE_RELEASED_CATALOGUE_FILE: releaseFile,
    }, async (source) => ({ status: 3, stdout: source.includes(failCode) ? '-1' : '1', stderr: '', compileOutput: '', time: .001, memory: 1024 }));
    const password = 'roadmap-local-test-password';
    const passwordHash = await bcrypt.hash(password, 4);
    await db.university.createMany({ data: [
      { id: universityId, name: prefix + '-A', emailDomains: [] }, { id: otherUniversity, name: prefix + '-B', emailDomains: [] },
    ] });
    async function account(name: string, role: UserRole, university?: string, emailVerified = true) {
      const email = prefix + '-' + name + '@example.test';
      const { id } = await db.user.create({ data: { name, email, passwordHash, role, emailVerified,
        ...(role === 'STUDENT' && university && { student: { create: { universityId: university, registerNumber: name, degree: 'CS', batch: '2026' } } }),
        ...(role === 'TEACHER' && university && { teacher: { create: { universityId: university } } }),
        ...(role === 'ADMIN' && university && { adminProfile: { create: { universityId: university } } }),
      } });
      accounts.push(id);
      const response = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '127.0.0.' + accounts.length,
        payload: { email, password } });
      expect(response.statusCode, response.body).toBe(200);
      return { id, token: response.json().accessToken as string };
    }
    student = await account('student', 'STUDENT', universityId);
    classmate = await account('classmate', 'STUDENT', universityId);
    unenrolled = await account('unenrolled', 'STUDENT', universityId);
    outsider = await account('outsider', 'STUDENT', otherUniversity);
    teacher = await account('teacher', 'TEACHER', universityId);
    peerTeacher = await account('peer-teacher', 'TEACHER', universityId);
    const teacherB = await account('teacher-b', 'TEACHER', otherUniversity);
    pendingTeacher = await account('pending-teacher', 'TEACHER', universityId);
    unverifiedTeacher = await account('unverified-teacher', 'TEACHER', universityId, false);
    admin = await account('admin', 'ADMIN', universityId);
    otherAdmin = await account('other-admin', 'ADMIN', otherUniversity);
    unscopedAdmin = await account('unscoped-admin', 'ADMIN');
    platform = await account('platform', 'SUPER_ADMIN');
    await db.class.createMany({ data: [
      { id: classId, universityId, primaryTeacherId: teacher.id, name: 'Your class', code: prefix + '-1', degree: 'CS', batch: '2026' },
      { id: otherClass, universityId, primaryTeacherId: peerTeacher.id, name: 'Other class', code: prefix + '-2', degree: 'CS', batch: '2026' },
      { id: crossClass, universityId: otherUniversity, primaryTeacherId: teacherB.id, name: 'Cross-school class', code: prefix + '-3', degree: 'CS', batch: '2026' },
    ] });
    await db.classStudent.createMany({ data: [{ classId, studentId: student.id }, { classId, studentId: classmate.id },
      { classId, studentId: outsider.id }, { classId: otherClass, studentId: unenrolled.id }] });
    await db.user.update({ where: { id: pendingTeacher.id }, data: { approvalStatus: 'PENDING' } });
    await db.roadmapChapter.createMany({ data: [
      { id: chapterId, title: prefix, order: 10001, totalProblems: 7 },
      { id: secondChapter, title: prefix + '-second-chapter', order: 10002, totalProblems: 1 },
      { id: hiddenChapter, title: prefix + '-hidden-chapter', order: 10003, totalProblems: 1 },
    ] });

    async function fixture(name: string, options?: Parameters<typeof problemData>[1], chapter?: string, order = 1) {
      const problem = await db.problem.create({ data: problemData(prefix + '-' + name, options) });
      const item = chapter && await db.roadmapProblem.create({ data: { chapterId: chapter, problemId: problem.id, order,
        title: problem.title, topic: problem.topic, difficulty: problem.difficulty } });
      problems.set(name, { id: problem.id, slug: problem.slug, itemId: item ? item.id : undefined });
    }
    await fixture('original', undefined, chapterId, 1);
    await fixture('university', { scope: 'UNIVERSITY', university: universityId, difficulty: 'MEDIUM' }, chapterId, 2);
    await fixture('other-university', { scope: 'UNIVERSITY', university: otherUniversity }, chapterId, 3);
    await fixture('draft', { scope: 'DRAFT', university: universityId }, chapterId, 4);
    await fixture('released', { catalogue: digest, difficulty: 'HARD' }, chapterId, 5);
    await fixture('stale-digest', { catalogue: 'c'.repeat(64) }, chapterId, 6);
    await fixture('pending-release', { catalogue: digest }, chapterId, 7);
    await fixture('historical', undefined, secondChapter);
    await fixture('reading-only', { judged: false }, hiddenChapter);
    await fixture('new-university', { scope: 'UNIVERSITY', university: universityId });
    await fixture('new-other-university', { scope: 'UNIVERSITY', university: otherUniversity });
    await fixture('new-platform', { scope: 'PLATFORM' });
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (db) {
      await db.roadmapChapter.deleteMany({ where: { id: { in: [chapterId, secondChapter, hiddenChapter] } } });
      await db.practiceExam.deleteMany({ where: { ownerId: { in: accounts } } });
      await db.class.deleteMany({ where: { id: { in: [classId, otherClass, crossClass] } } });
      await db.auditLog.deleteMany({ where: { userId: { in: accounts } } });
      await db.problem.deleteMany({ where: { slug: { startsWith: prefix } } });
      await db.user.deleteMany({ where: { id: { in: accounts } } });
      await db.university.deleteMany({ where: { id: { in: [universityId, otherUniversity] } } });
      await db.$disconnect();
    }
    if (releaseFile) await rm(releaseFile, { force: true });
    if (directory) await rmdir(directory);
  });

  const problem = (name: string) => problems.get(name)!;
  const statusPath = (name: string) => '/roadmap/problems/' + problem(name).itemId + '/status';
  const report = '/roadmap/classes/' + classId;
  const editor = '/admin/roadmap';
  const addPath = editor + '/chapters/' + chapterId + '/problems';

  function request(method: Method, path: string, actor?: Actor, payload?: object) {
    return app.inject({ method, url: '/api/practice' + path,
      ...(actor && { headers: { authorization: 'Bearer ' + actor.token } }), payload });
  }

  function submit(actor: Actor, name: string, code: string) {
    return request('POST', '/judge/submit', actor, { problemSlug: problem(name).slug, code, language: 'javascript', requestKey: randomUUID() });
  }

  function history(userId: string, problemId: string, verdict: PracticeVerdict, createdAt: Date,
    examId?: string): Prisma.PracticeSubmissionCreateManyInput {
    const passed = verdict === 'ACCEPTED' ? 1 : 0;
    return { userId, problemId, createdAt, verdict, code: passCode, language: 'javascript', problemVersion: 1,
      passed: passed * 2, total: 2, visiblePassed: passed, hiddenPassed: passed, requestKey: randomUUID(), requestDigest: digest,
      ...(examId && { examId, hiddenTotal: 2 }) };
  }

  it('includes only judged problems visible to the caller and calculates filtered chapter totals', async () => {
    const response = await request('GET', '/roadmap', student);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const own = response.json<Roadmap>();
    const chapter = own.chapters.find(row => row.id === chapterId)!;
    expect(chapter.problems.map(row => row.problem.slug)).toEqual(['original', 'university', 'released'].map(name => problem(name).slug));
    expect(chapter.totalProblems).toBe(3);
    expect(chapter.problems.map(row => row.order)).toEqual([1, 2, 3]);
    expect(chapter.problems.every(row => row.myStatus === 'NOT_STARTED')).toBe(true);
    expect(own.chapters.some(row => row.id === hiddenChapter)).toBe(false);
    const other = (await request('GET', '/roadmap', outsider)).json<Roadmap>();
    expect(other.chapters.find(row => row.id === chapterId)?.problems.map(row => row.problem.slug))
      .toEqual(['original', 'other-university', 'released'].map(name => problem(name).slug));
    const stats = (await request('GET', '/roadmap/stats', student)).json<RoadmapStats>();
    expect(stats.chapters.find(row => row.id === chapterId)).toMatchObject({ total: 3, solved: 0 });
    for (const name of ['other-university', 'draft', 'stale-digest', 'pending-release', 'reading-only']) {
      expect((await request('PATCH', statusPath(name), student, { status: 'IN_PROGRESS' })).statusCode, name).toBe(404);
    }
    const detail = await request('GET', '/problems/' + problem('university').slug, student);
    expect(detail.json().problem.roadmapProblemIds).toEqual([problem('university').itemId]);
    expect((await request('GET', '/problems/' + problem('stale-digest').slug, student)).json().problem.roadmapProblemIds).toBeUndefined();
  });

  it('rejects forged solves, records failed submissions and keeps Accepted progress across racing writes', async () => {
    const path = statusPath('original');
    const forged = await request('PATCH', path, student, { status: 'SOLVED' });
    expect(forged.statusCode, forged.body).toBe(400);
    const started = await request('PATCH', path, student, { status: 'IN_PROGRESS' });
    expect(started.statusCode, started.body).toBe(200);
    expect(started.json().progress).toMatchObject({ studentId: student.id, status: 'IN_PROGRESS', solvedAt: null });
    expect((await request('GET', '/roadmap', student)).json<Roadmap>().next?.slug).toBe(problem('original').slug);
    const wrong = await submit(student, 'original', failCode);
    expect(wrong.statusCode, wrong.body).toBe(200);
    expect(wrong.json().submission.verdict).toBe('Wrong Answer');
    const read = () => db.roadmapProgress.findUniqueOrThrow({ where: { studentId_roadmapProblemId: {
      studentId: student.id, roadmapProblemId: problem('original').itemId!,
    } } });
    expect(await read()).toMatchObject({ status: 'ATTEMPTED', solvedAt: null });
    const [accepted, patch] = await Promise.all([submit(student, 'original', passCode), request('PATCH', path, student, { status: 'IN_PROGRESS' })]);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().submission.verdict).toBe('Accepted');
    expect(patch.statusCode, patch.body).toBe(200);
    const solvedAt = new Date(accepted.json().submission.createdAt);
    expect(await read()).toMatchObject({ status: 'SOLVED', solvedAt });
    expect((await request('PATCH', path, student, { status: 'NOT_STARTED' })).json().progress.status).toBe('SOLVED');
    expect((await submit(student, 'original', failCode)).statusCode).toBe(200);
    expect(await read()).toMatchObject({ status: 'SOLVED', solvedAt });
    const otherRoadmap = (await request('GET', '/roadmap', classmate)).json<Roadmap>();
    expect(otherRoadmap.chapters.find(row => row.id === chapterId)?.solvedCount).toBe(0);
  });

  it('backfills earliest Accepted timestamps and excludes a legacy solve without an Accepted verdict', async () => {
    const { id, itemId } = problem('historical');
    const yesterday = new Date(Date.now() - 86_400_000);
    await db.studentProgress.create({ data: { studentId: classmate.id, problemId: id, status: 'SOLVED', solvedAt: yesterday } });
    await db.practiceSubmission.createMany({ data: [
      history(student.id, id, 'ACCEPTED', yesterday), history(student.id, id, 'ACCEPTED', new Date()),
      history(student.id, id, 'WRONG_ANSWER', new Date()), history(classmate.id, id, 'WRONG_ANSWER', yesterday),
    ] });
    const backfill = () => db.$transaction(async (tx) => { await lockRoadmap(tx, true); return backfillRoadmapProgress(tx, [itemId!]); });
    expect(await backfill()).toBe(2);
    expect(await backfill()).toBe(0);
    expect(await db.roadmapProgress.findMany({ where: { roadmapProblemId: itemId } })).toEqual(expect.arrayContaining([
      expect.objectContaining({ studentId: student.id, status: 'SOLVED', solvedAt: yesterday }),
      expect.objectContaining({ studentId: classmate.id, status: 'ATTEMPTED', solvedAt: null }),
    ]));
    const stats = (await request('GET', '/roadmap/stats', student)).json<RoadmapStats>();
    expect(stats.chapters.find(row => row.id === secondChapter)).toMatchObject({ total: 1, solved: 1 });
    expect(stats.solvedByDifficulty.EASY).toBeGreaterThanOrEqual(2);
    expect(stats.streak.current).toBeGreaterThanOrEqual(2);
    expect(stats.percentage).toBe(Math.round(100 * stats.solved / stats.total));
  });

  it('does not backfill exam submissions into roadmap progress', async () => {
    const { id, itemId } = problem('historical');
    const examId = randomUUID();
    await db.practiceExam.create({ data: {
      id: examId, ownerId: teacher.id, universityId, classIds: [classId], title: prefix + '-exam',
      instructions: '', startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000),
      durationMinutes: 60, lateJoinMinutes: 10, requireFullscreen: false, blockPaste: false,
      maxFocusLosses: 3, allowedLanguages: ['javascript'], status: 'ENDED',
    } });
    await db.practiceSubmission.create({ data: history(unenrolled.id, id, 'ACCEPTED', new Date(), examId) });
    const backfill = () => db.$transaction(async (tx) => { await lockRoadmap(tx, true); return backfillRoadmapProgress(tx, [itemId!]); });
    expect(await backfill()).toBe(0);
    expect(await db.roadmapProgress.findUnique({ where: { studentId_roadmapProblemId: {
      studentId: unenrolled.id, roadmapProblemId: itemId!,
    } } })).toBeNull();
  });

  it('requires a live eligible role for personal progress and rejects staff edits to learner state', async () => {
    for (const path of ['/roadmap', '/roadmap/stats', report, report + '/students/' + student.id, editor, editor + '/problem-options']) {
      expect((await request('GET', path)).statusCode, path).toBe(401);
    }
    expect((await request('PATCH', statusPath('original'), undefined, { status: 'IN_PROGRESS' })).statusCode).toBe(401);
    for (const actor of [admin, platform, unverifiedTeacher]) {
      expect((await request('GET', '/roadmap', actor)).statusCode).toBe(403);
      expect((await request('GET', '/roadmap/stats', actor)).statusCode).toBe(403);
    }
    const view = await request('GET', '/roadmap', teacher);
    expect(view.statusCode, view.body).toBe(200);
    expect(view.json<Roadmap>().chapters.find(row => row.id === chapterId)?.solvedCount).toBe(0);
    for (const actor of [teacher, unverifiedTeacher, admin, platform]) {
      expect((await request('PATCH', statusPath('original'), actor, { status: 'ATTEMPTED' })).statusCode).toBe(403);
    }
  });

  it('shows the matrix and student details only to the approved primary teacher of the same university', async () => {
    const response = await request('GET', report + '?limit=1', teacher);
    expect(response.statusCode, response.body).toBe(200);
    const matrix = response.json<RoadmapClassProgress>();
    expect(matrix.pagination).toMatchObject({ total: 2, totalPages: 2 });
    expect(matrix.students.map(row => row.id)).toEqual([classmate.id]);
    const next = (await request('GET', report + '?limit=1&page=2', teacher)).json<RoadmapClassProgress>();
    expect(next.students.map(row => row.id)).toEqual([student.id]);
    expect(next.students[0]?.chapters.find(row => row.id === chapterId)).toEqual({ id: chapterId, total: 3, solved: 1 });
    const detail = await request('GET', report + '/students/' + student.id, teacher);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json<RoadmapStudentProgress>().student.id).toBe(student.id);
    expect(detail.body).not.toContain(problem('other-university').slug);
    for (const actor of [student, admin, platform, unverifiedTeacher]) expect((await request('GET', report, actor)).statusCode).toBe(403);
    expect((await request('GET', report, pendingTeacher)).statusCode).toBe(401);
    expect((await request('GET', report, peerTeacher)).statusCode).toBe(404);
    for (const id of [otherClass, crossClass, randomUUID()]) expect((await request('GET', '/roadmap/classes/' + id, teacher)).statusCode).toBe(404);
    for (const actor of [student, admin, platform, unverifiedTeacher]) expect((await request('GET', report + '/students/' + student.id, actor)).statusCode).toBe(403);
    expect((await request('GET', report + '/students/' + student.id, peerTeacher)).statusCode).toBe(404);
    for (const id of [outsider.id, unenrolled.id, randomUUID()]) expect((await request('GET', report + '/students/' + id, teacher)).statusCode).toBe(404);
    await db.classStudent.delete({ where: { classId_studentId: { classId, studentId: student.id } } });
    try { expect((await request('GET', report + '/students/' + student.id, teacher)).statusCode).toBe(404); }
    finally { await db.classStudent.create({ data: { classId, studentId: student.id } }); }
  });

  it('scopes editor listings and mutations, preserves totals, and backfills newly linked problems', async () => {
    const swap = { swapWith: secondChapter.toUpperCase(), direction: 'down' };
    const chapterOrder = editor + '/chapters/' + chapterId.toUpperCase() + '/order';
    const itemOrder = editor + '/problems/' + problem('university').itemId + '/order';
    for (const actor of [student, teacher, unscopedAdmin]) {
      expect((await request('GET', editor, actor)).statusCode).toBe(403);
      expect((await request('GET', editor + '/problem-options', actor)).statusCode).toBe(403);
      expect((await request('POST', addPath, actor, { slug: problem('new-university').slug })).statusCode).toBe(403);
      expect((await request('PATCH', chapterOrder, actor, swap)).statusCode).toBe(403);
      expect((await request('PATCH', itemOrder, actor, { ...swap, swapWith: problem('original').itemId })).statusCode).toBe(403);
      expect((await request('DELETE', editor + '/problems/' + problem('university').itemId, actor)).statusCode).toBe(403);
    }
    const view = (await request('GET', editor, admin)).json<RoadmapAdminView>();
    expect(view.canReorderChapters).toBe(false);
    expect(view.chapters.find(row => row.id === chapterId)?.problems.map(row => row.problem.slug)).toEqual([problem('university').slug]);
    const options = (actor: Actor) => request('GET', editor + '/problem-options?q=' + prefix, actor);
    expect((await options(admin)).json().problems.map((row: { slug: string }) => row.slug)).toEqual([problem('new-university').slug]);
    expect((await options(otherAdmin)).json().problems.map((row: { slug: string }) => row.slug)).toEqual([problem('new-other-university').slug]);
    expect((await options(platform)).json().problems.map((row: { slug: string }) => row.slug)).toEqual(expect.arrayContaining([
      problem('new-platform').slug, problem('new-university').slug, problem('new-other-university').slug,
    ]));
    expect((await request('PATCH', chapterOrder, admin, swap)).statusCode).toBe(403);
    expect((await request('PATCH', chapterOrder, platform, swap)).statusCode).toBe(200);
    expect((await request('PATCH', chapterOrder, platform, swap)).statusCode).toBe(200);
    expect((await db.roadmapChapter.findUnique({ where: { id: chapterId } }))?.order).toBe(10002);
    for (const name of ['new-platform', 'new-other-university', 'reading-only', 'draft', 'pending-release', 'stale-digest']) {
      expect((await request('POST', addPath, admin, { slug: problem(name).slug })).statusCode, name).toBe(404);
    }
    for (const name of ['reading-only', 'draft', 'pending-release', 'stale-digest']) {
      expect((await request('POST', addPath, platform, { slug: problem(name).slug })).statusCode, name).toBe(404);
    }
    await db.practiceSubmission.create({ data: history(student.id, problem('new-university').id, 'ACCEPTED', new Date()) });
    const add = () => request('POST', addPath, admin, { slug: problem('new-university').slug });
    const responses = await Promise.all([add(), add()]);
    expect(responses.map(row => row.statusCode).sort()).toEqual([201, 409]);
    const response = responses.find(row => row.statusCode === 201)!;
    const { id } = response.json().item;
    expect((await db.roadmapChapter.findUnique({ where: { id: chapterId } }))?.totalProblems).toBe(8);
    expect(await db.roadmapProgress.findFirst({ where: { roadmapProblemId: id, studentId: student.id } })).toMatchObject({ status: 'SOLVED' });
    expect((await request('PATCH', itemOrder, admin, { swapWith: problem('other-university').itemId, direction: 'down' })).statusCode).toBe(404);
    expect((await request('PATCH', itemOrder, otherAdmin, { swapWith: id, direction: 'down' })).statusCode).toBe(404);
    expect((await request('PATCH', itemOrder, admin, { swapWith: id.toUpperCase(), direction: 'down' })).statusCode).toBe(200);
    const edited = (await request('GET', editor, admin)).json<RoadmapAdminView>();
    expect(edited.chapters.find(row => row.id === chapterId)?.problems.map(row => row.id)).toEqual([id, problem('university').itemId]);
    expect((await request('DELETE', editor + '/problems/' + id, otherAdmin)).statusCode).toBe(404);
    expect((await request('DELETE', editor + '/problems/' + problem('original').itemId, admin)).statusCode).toBe(404);
    expect((await request('DELETE', editor + '/problems/' + id, admin)).statusCode).toBe(200);
    expect((await db.roadmapChapter.findUnique({ where: { id: chapterId } }))?.totalProblems).toBe(7);
    expect(await db.auditLog.findMany({ where: { userId: admin.id, resourceId: id }, select: { eventType: true, metadata: true } }))
      .toEqual(expect.arrayContaining(['added', 'removed'].map(action => expect.objectContaining({
        eventType: 'practice_roadmap_problem_' + action, metadata: expect.objectContaining({ universityId }),
      }))));
  });

  it('withdraws unpublished items from content, progress, and totals and restores existing progress on republication', async () => {
    const id = problem('university').id;
    expect((await submit(student, 'university', passCode)).statusCode).toBe(200);
    await db.problem.update({ where: { id }, data: { isPublished: false, practiceContract: { update: { publicationScope: 'DRAFT' } } } });
    try {
      const roadmap = await request('GET', '/roadmap', student);
      expect(roadmap.body).not.toContain(problem('university').slug);
      expect(roadmap.json<Roadmap>().chapters.find(row => row.id === chapterId)).toMatchObject({ totalProblems: 2, solvedCount: 1 });
      expect((await request('PATCH', statusPath('university'), student, { status: 'IN_PROGRESS' })).statusCode).toBe(404);
      const view = (await request('GET', report + '/students/' + student.id, teacher)).json<RoadmapStudentProgress>();
      expect(view.stats.chapters.find(row => row.id === chapterId)).toMatchObject({ total: 2, solved: 1 });
    } finally {
      await db.problem.update({ where: { id }, data: { isPublished: true, practiceContract: { update: { publicationScope: 'UNIVERSITY' } } } });
    }
    const restored = (await request('GET', '/roadmap', student)).json<Roadmap>();
    expect(restored.chapters.find(row => row.id === chapterId)?.problems.find(row => row.problemId === id)?.myStatus).toBe('SOLVED');
  });

  it('seeds matching judged exercises in DSA V2 chapter order and leaves them intact on rerun', async () => {
    const rollback = new Error('Rollback roadmap bootstrap fixture');
    await expect(db.$transaction(async (tx) => {
      const data = problemData('count-above');
      const original = await tx.problem.upsert({ where: { slug: data.slug }, create: data, update: {} });
      await tx.roadmapChapter.deleteMany({ where: { order: { gte: 1, lte: 18 } } });
      // A pre-existing chapter occupying order 1 must not cause the DSA chapter of the same slot
      // to be skipped; it is placed at the next free order and keeps its title identity.
      await tx.roadmapChapter.create({ data: { order: 1, title: 'Array Traversal' } });
      const result = await seedRoadmap(tx, executionPolicy());
      expect(result.chaptersCreated).toBe(18);
      const first = await tx.roadmapChapter.findFirstOrThrow({ where: { title: 'Learn the Basics' }, include: { problems: true } });
      expect(first.order).not.toBe(1);
      expect(first.problems.find(item => item.problemId === original.id)?.order).toBe(1);
      expect(first.totalProblems).toBe(first.problems.length);
      // The 18 seeded chapters fill the next free slots as a contiguous block; the file's own
      // fixture chapters (orders 10001+) are unrelated and must not be counted.
      expect(await tx.roadmapChapter.count({ where: { order: { gte: 2, lte: 19 } } })).toBe(18);
      expect(await seedRoadmap(tx, executionPolicy())).toEqual({ chaptersCreated: 0, itemsCreated: 0, progressUpdated: 0 });
      expect((await tx.roadmapChapter.findFirstOrThrow({ where: { title: 'Learn the Basics' } })).id).toBe(first.id);
      throw rollback;
    }, { timeout: 20_000 })).rejects.toBe(rollback);
  });
});
