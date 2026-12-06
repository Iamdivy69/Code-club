import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import bcrypt from 'bcrypt';
import type { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';
import { sweepExams } from '../src/modules/exam/grading.js';
import { eventCap, submissionGraceMs, touchesDeadline } from '../src/modules/exam/model.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const password = 'exam-test-password';
const prefix = 'exams-' + randomUUID();
const code = 'function answer(value) { return 1; }';
const hiddenMarker = '710002';
const api = '/exams';
const staff = api + '/staff';
const time = (offset: number) => new Date(Date.now() + offset);
type Actor = { id: string; token: string };
type Method = 'GET' | 'POST' | 'PUT';

it('bounds grace to requests already received when the deadline passed', () => {
  const deadline = new Date(100_000);
  expect(touchesDeadline(null, new Date(0), new Date(0))).toBe(false);
  expect(touchesDeadline(deadline, new Date(+deadline - 1), new Date(+deadline + submissionGraceMs - 1))).toBe(true);
  expect(touchesDeadline(deadline, deadline, deadline)).toBe(false);
  expect(touchesDeadline(deadline, new Date(+deadline - 1), new Date(+deadline + submissionGraceMs))).toBe(false);
  // A brand-new request received after the deadline is refused even with the maximum configured grace.
  expect(touchesDeadline(deadline, new Date(+deadline + 1), new Date(+deadline + 1), 300_000)).toBe(false);
});

// Grading and sweep polling can exceed Vitest's 5s default when the full DB suite runs, so every
// DB-backed test below declares an explicit 30s timeout instead of relying on the default.
describe.skipIf(!connection)('Live exams with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  let teacher: Actor, peer: Actor, stranger: Actor, admin: Actor, wrongAdmin: Actor, superAdmin: Actor, unverified: Actor;
  let first: Actor, second: Actor, outsider: Actor, wrongSchool: Actor, late: Actor;
  let problem: { id: string; slug: string }, extra: { id: string; slug: string }, bank: { id: string; slug: string };
  let unverifiedDraft: { id: string; slug: string }, ownDraft: { id: string; slug: string }, unreleased: { id: string; slug: string };
  let readingProblem: { id: string; slug: string }, visibleOnly: { id: string; slug: string };
  let classId: string, peerClass: string, otherClass: string;
  const school = randomUUID(), otherSchool = randomUUID();
  const actors: string[] = [];
  const calls: { input: string; priority?: string }[] = [];
  let held: Promise<void> | undefined;
  let moveDeadline: { examId: string; userId: string } | undefined;

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') throw new Error('Use local practice_test.');
    db = createDatabase(connection!);
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'local-live-exam-integration-key',
    }, async (source, _language, stdin, priority) => {
      if (source.includes('WAIT')) await held;
      const input = source + ' ' + stdin;
      calls.push({ input, priority });
      const stdout = source.includes('ZERO') || (source.includes('PART') && input.includes(hiddenMarker)) ? '0' : '1';
      return { status: 3, stdout, stderr: hiddenMarker, compileOutput: '', time: .001, memory: 1024 };
    });
    app.addHook('preHandler', async (req) => {
      if (moveDeadline && req.url.includes('/submit')) {
        const key = moveDeadline;
        moveDeadline = undefined;
        await delay(25);
        await db.practiceExamCandidate.update({ where: { examId_userId: key }, data: { deadline: time(-1) } });
      }
    });
    await db.university.createMany({ data: [{ id: school, name: prefix, emailDomains: [] }, { id: otherSchool, name: prefix + '-other', emailDomains: [] }] });
    const passwordHash = await bcrypt.hash(password, 4);
    async function account(name: string, role: UserRole, universityId = school, emailVerified = true): Promise<Actor> {
      const email = prefix + '-' + name + '@example.test';
      const { id } = await db.user.create({ data: { name, email, role, emailVerified, passwordHash,
        ...(role === 'STUDENT' && { student: { create: { universityId, degree: 'CS', batch: '2026', registerNumber: name } } }),
        ...(role === 'TEACHER' && { teacher: { create: { universityId } } }),
        ...(role === 'ADMIN' && { adminProfile: { create: { universityId } } }),
      } });
      actors.push(id);
      const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
      expect(response.statusCode, response.body).toBe(200);
      return { id, token: response.json().accessToken };
    }
    teacher = await account('teacher', 'TEACHER');
    peer = await account('peer', 'TEACHER');
    stranger = await account('stranger', 'TEACHER');
    admin = await account('admin', 'ADMIN');
    wrongAdmin = await account('wrong-admin', 'ADMIN', otherSchool);
    superAdmin = await account('super-admin', 'SUPER_ADMIN');
    unverified = await account('unverified', 'TEACHER', school, false);
    first = await account('first', 'STUDENT');
    second = await account('second', 'STUDENT');
    outsider = await account('outsider', 'STUDENT');
    late = await account('late', 'STUDENT');
    wrongSchool = await account('wrong-school', 'STUDENT', otherSchool);
    const otherTeacher = await account('other-teacher', 'TEACHER', otherSchool);
    async function classroom(suffix: string, universityId: string, primaryTeacherId: string) {
      const row = await db.class.create({ data: { universityId, primaryTeacherId, name: suffix, code: prefix.slice(0, 32) + '-' + suffix, degree: 'CS', batch: '2026' } });
      return row.id;
    }
    classId = await classroom('main', school, teacher.id);
    peerClass = await classroom('peer', school, peer.id);
    otherClass = await classroom('other', otherSchool, otherTeacher.id);
    await db.classStudent.createMany({ data: [
      { classId, studentId: first.id }, { classId, studentId: second.id }, { classId: peerClass, studentId: outsider.id },
      { classId: otherClass, studentId: wrongSchool.id },
    ] });
    async function fixture(name: string, scope?: 'UNIVERSITY' | 'DRAFT', verified = true, catalogue = false) {
      const slug = prefix + '-' + name;
      return db.problem.create({ data: { slug, title: name, topic: 'Arrays', difficulty: 'EASY', description: 'Return one.',
        isPublished: scope !== 'DRAFT', createdByUserId: teacher.id, starterCode: { javascript: code, python: 'def answer(value):\n    return 1' },
        hints: ['Private exam hint'], practiceContract: { create: {
          enabled: true, functionName: 'answer', parameterOrder: ['value'], editorial: 'Private exam editorial',
          ...(scope && { publicationScope: scope, bankUniversityId: school, verificationState: verified ? 'VERIFIED' : 'UNVERIFIED' }),
          ...(catalogue && { catalogue: { create: { source: prefix, sourceId: name, sourceSlug: slug, sourceDigest: 'a'.repeat(64),
            contentDigest: 'b'.repeat(64), sourceVersion: 'one', review: {}, display: {} } } }),
          cases: { create: [{ hidden: false, position: 0, inputJson: '{"value":1}', expectedOutputJson: '1' },
            ...[710001, +hiddenMarker, 710003].map((value, position) => ({ hidden: true, position, inputJson: JSON.stringify({ value }), expectedOutputJson: '1' }))] },
        } },
      }, select: { id: true, slug: true } });
    }
    problem = await fixture('published');
    extra = await fixture('second-problem');
    bank = await fixture('university', 'UNIVERSITY');
    ownDraft = await fixture('draft', 'DRAFT');
    unverifiedDraft = await fixture('unverified-draft', 'DRAFT', false);
    unreleased = await fixture('unreleased', undefined, true, true);
    readingProblem = await fixture('reading-secret');
    visibleOnly = await db.problem.create({ data: {
      slug: prefix + '-visible-only', title: 'Visible only', topic: 'Arrays', difficulty: 'EASY', description: 'Return one.',
      isPublished: true, createdByUserId: teacher.id, starterCode: { javascript: code },
      practiceContract: { create: { enabled: true, functionName: 'answer', parameterOrder: ['value'],
        cases: { create: { hidden: false, position: 0, inputJson: '{"value":1}', expectedOutputJson: '1' } } } },
    }, select: { id: true, slug: true } });
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    await db.practiceExam.deleteMany({ where: { universityId: { in: [school, otherSchool] } } });
    await db.auditLog.deleteMany({ where: { userId: { in: actors } } });
    await db.class.deleteMany({ where: { universityId: { in: [school, otherSchool] } } });
    await db.problem.deleteMany({ where: { slug: { startsWith: prefix } } });
    await db.user.deleteMany({ where: { id: { in: actors } } });
    await db.university.deleteMany({ where: { id: { in: [school, otherSchool] } } });
    await db.$disconnect();
  });

  function request(method: Method, path: string, actor?: Actor, payload?: object) {
    return app.inject({ method, url: '/api/practice' + path, headers: actor ? { authorization: 'Bearer ' + actor.token } : undefined, payload });
  }
  function values(overrides = {}) {
    return { title: 'Class exam', instructions: 'Answer each question.', startsAt: time(-2_000).toISOString(), endsAt: time(300_000).toISOString(),
      durationMinutes: 1, lateJoinMinutes: 2, classIds: [classId], problems: [{ slug: problem.slug, marks: 30 }],
      allowedLanguages: ['javascript'], ...overrides };
  }
  async function create(overrides = {}, owner = teacher, schedule = true) {
    const draft = await request('POST', staff, owner, values(overrides));
    expect(draft.statusCode, draft.body).toBe(201);
    const id = draft.json().id as string;
    if (schedule) {
      const response = await request('POST', staff + '/' + id + '/schedule', owner);
      expect(response.statusCode, response.body).toBe(200);
    }
    return id;
  }
  const studentPath = (id: string, action: string) => api + '/' + id + '/' + action;
  const manage = (id: string, action: string) => staff + '/' + id + '/' + action;
  const task = (id: string, problemId: string, action = '') => studentPath(id, 'problems/' + problemId + action);
  async function start(id: string, actor = first) {
    const response = await request('POST', studentPath(id, 'start'), actor);
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  }
  async function send(id: string, actor = first, marker = '', requestKey = randomUUID()) {
    return request('POST', task(id, problem.id, '/submit'), actor, { language: 'javascript', code: code + ' /* ' + marker + ' */', requestKey });
  }
  function waitForGrade(id: string, receiptId: string, actor = first) {
    return expect.poll(async () => {
      const result = await request('GET', studentPath(id, 'receipts/' + receiptId), actor);
      return result.json().status;
    }, { timeout: 12_000 }).toBe('GRADED');
  }
  async function close(id: string) {
    const ended = await request('POST', manage(id, 'end'), teacher);
    expect(ended.statusCode, ended.body).toBe(200);
    await expect.poll(async () => (await db.practiceExam.findUnique({ where: { id } }))?.status,
      { timeout: 8000 }).toBe('ENDED');
  }

  it('scopes staff and picker access to classes, universities, approvals, own drafts and releases', async () => {
    expect((await request('GET', staff + '/options', first)).statusCode).toBe(403);
    expect((await request('GET', staff + '/options', unverified)).statusCode).toBe(403);
    expect((await request('GET', staff + '/options')).statusCode).toBe(401);
    const teacherOptions = (await request('GET', staff + '/options', teacher)).json();
    expect(teacherOptions.classes.map((row: { id: string }) => row.id)).toEqual([classId]);
    const slugs = teacherOptions.problems.map((row: { slug: string }) => row.slug);
    expect(slugs).toEqual(expect.arrayContaining([problem.slug, bank.slug, ownDraft.slug, unverifiedDraft.slug]));
    expect(teacherOptions.problems.find((row: { slug: string }) => row.slug === unverifiedDraft.slug).unverified).toBe(true);
    expect(teacherOptions.problems.find((row: { slug: string }) => row.slug === ownDraft.slug).unverified).toBe(false);
    expect(slugs).not.toEqual(expect.arrayContaining([unreleased.slug]));
    expect(slugs).not.toContain(visibleOnly.slug);
    expect((await request('POST', staff, teacher, values({ problems: [{ slug: visibleOnly.slug, marks: 3 }] }))).statusCode).toBe(400);
    const peerOptions = (await request('GET', staff + '/options', peer)).json();
    expect(peerOptions.problems.map((row: { slug: string }) => row.slug)).not.toContain(ownDraft.slug);
    expect(peerOptions.problems.map((row: { slug: string }) => row.slug)).not.toContain(unverifiedDraft.slug);
    const foreignOptions = (await request('GET', staff + '/options', wrongAdmin)).json();
    expect(foreignOptions.problems.map((row: { slug: string }) => row.slug)).not.toContain(bank.slug);
    expect((await request('GET', staff + '/options?universityId=' + otherSchool, admin)).statusCode).toBe(404);
    expect((await request('POST', staff, teacher, values({ classIds: [peerClass] }))).statusCode).toBe(404);
    expect((await request('POST', staff, admin, values({ classIds: [otherClass] }))).statusCode).toBe(404);
    expect((await request('POST', staff, admin, values({ problems: [{ slug: ownDraft.slug, marks: 3 }] }))).statusCode).toBe(404);
    expect((await request('POST', staff, admin, values({ problems: [{ slug: unverifiedDraft.slug, marks: 3 }] }))).statusCode).toBe(404);
    expect((await request('POST', staff, peer, values({ classIds: [peerClass],
      problems: [{ slug: unverifiedDraft.slug, marks: 3 }] }))).statusCode).toBe(404);
    // The owner may pin their own unverified draft in their own exam.
    const ownUnverifiedExam = await request('POST', staff, teacher,
      values({ problems: [{ slug: unverifiedDraft.slug, marks: 3 }] }));
    expect(ownUnverifiedExam.statusCode, ownUnverifiedExam.body).toBe(201);
    expect((await request('POST', staff, teacher, values({ problems: [{ slug: unreleased.slug, marks: 3 }] }))).statusCode).toBe(404);
    const examId = await create({ classIds: [classId, peerClass] }, admin);
    const platformExamId = await create({ classIds: [otherClass], universityId: otherSchool }, superAdmin, false);
    expect((await request('GET', manage(platformExamId, 'live'), wrongAdmin)).statusCode).toBe(200);
    for (const path of ['live', 'results', 'results.csv', 'candidates/' + first.id]) {
      expect((await request('GET', manage(examId, path), wrongAdmin)).statusCode).toBe(404);
      expect((await request('GET', manage(examId, path), stranger)).statusCode).toBe(404);
      expect((await request('GET', manage(examId, path), first)).statusCode).toBe(403);
    }
    // Each primary teacher runs the admin's exam for their own class only.
    expect((await request('GET', manage(examId, 'live'), teacher)).json().counts.enrolled).toBe(2);
    expect((await request('GET', manage(examId, 'live'), peer)).json().counts.enrolled).toBe(1);
    expect((await request('GET', manage(examId, 'candidates/' + outsider.id), teacher)).statusCode).toBe(404);
    // Editing content and schedule stays with the creator or an admin.
    expect((await request('PUT', staff + '/' + examId, teacher, values({ classIds: [classId] }))).statusCode).toBe(404);
    expect((await request('POST', manage(examId, 'schedule'), teacher)).statusCode).toBe(404);
    for (const [path, payload] of [
      ['extend', { minutes: 1 }], ['end', {}], ['release', { release: true }], ['candidates/' + first.id + '/status', { disqualified: true, reason: 'test' }],
    ] as const) expect((await request('POST', manage(examId, path), wrongAdmin, payload)).statusCode).toBe(404);
    expect((await request('POST', manage(examId, 'end'), teacher)).statusCode).toBe(404);
    expect((await request('POST', manage(examId, 'candidates/' + outsider.id + '/status'), teacher,
      { disqualified: true, reason: 'test' })).statusCode).toBe(404);
    expect((await request('POST', manage(examId, 'candidates/' + first.id + '/status'), teacher,
      { disqualified: true, reason: 'test' })).statusCode).toBe(200);
    expect((await request('GET', manage(examId, 'live'), admin)).json().counts.enrolled).toBe(3);
    expect((await request('GET', studentPath(platformExamId, 'lobby'), wrongSchool)).statusCode).toBe(404);
  }, 30_000);

  it('lets the primary teacher run, extend, end and release an admin-created exam for their class', async () => {
    const id = await create({ classIds: [classId] }, admin);
    const live = await request('GET', manage(id, 'live'), teacher);
    expect(live.statusCode, live.body).toBe(200);
    expect(live.json()).toMatchObject({ canManage: false, counts: { enrolled: 2 } });
    await start(id, first);
    expect((await request('POST', manage(id, 'extend'), teacher, { candidateId: first.id, minutes: 3 })).json()).toEqual({ updated: 1 });
    expect((await request('POST', manage(id, 'candidates/' + first.id + '/status'), teacher,
      { disqualified: true, reason: 'Rule check' })).json()).toEqual({ status: 'DISQUALIFIED' });
    expect((await request('POST', manage(id, 'candidates/' + first.id + '/status'), teacher,
      { disqualified: false, reason: 'Reinstated' })).json()).toEqual({ status: 'IN_PROGRESS' });
    await close(id);
    expect((await request('POST', manage(id, 'release'), teacher, { release: true })).statusCode).toBe(200);
    expect((await request('GET', studentPath(id, 'results'), first)).statusCode).toBe(200);
    expect(await db.auditLog.count({ where: { resourceId: id, eventType: { in: [
      'practice_exam_extended', 'practice_exam_disqualified', 'practice_exam_reinstated',
    ] } } })).toBe(3);
  }, 30_000);

  it('enforces check-in timing and computes deadlines and staff extensions on the server', async () => {
    const id = await create({ startsAt: time(120_000).toISOString(), endsAt: time(240_000).toISOString(), lateJoinMinutes: 1 });
    expect((await request('GET', studentPath(id, 'lobby'), first)).json()).toMatchObject({ canStart: false, problems: [] });
    expect((await request('POST', studentPath(id, 'start'), first)).statusCode).toBe(409);
    await db.practiceExam.update({ where: { id }, data: { startsAt: time(-90_000), endsAt: time(20_000) } });
    expect((await request('POST', studentPath(id, 'start'), first)).statusCode).toBe(409);
    await db.practiceExam.update({ where: { id }, data: { startsAt: time(-3_000) } });
    const knownEnd = (await db.practiceExam.findUniqueOrThrow({ where: { id } })).endsAt;
    const both = await Promise.all([start(id), start(id)]);
    expect(both[0].deadline).toBe(knownEnd.toISOString());
    expect(both[0].deadline).toBe(both[1].deadline);
    expect(new Date(both[0].serverNow).getTime()).toBeGreaterThan(0);
    const started = await db.practiceExamCandidate.findUniqueOrThrow({ where: { examId_userId: { examId: id, userId: first.id } } });
    expect(started.ip).toBeTruthy();
    expect((await request('POST', manage(id, 'extend'), teacher, { candidateId: first.id, minutes: 5 })).json()).toEqual({ updated: 1 });
    expect((await request('POST', manage(id, 'extend'), admin, { minutes: 2 })).json()).toEqual({ updated: 2 });
    expect((await request('GET', studentPath(id, 'lobby'), first)).json().deadline).toBe(new Date(+knownEnd + 7 * 60_000).toISOString());
    expect((await request('POST', studentPath(id, 'finish'), first)).statusCode).toBe(200);
    expect((await request('POST', studentPath(id, 'finish'), first)).json().status).toBe('SUBMITTED');
  }, 30_000);

  it('auto-enrols late class additions until the cut-off and lets staff add a candidate with an extension after it', async () => {
    const id = await create({ startsAt: time(-10_000).toISOString(), endsAt: time(300_000).toISOString(), lateJoinMinutes: 1 });
    expect((await request('GET', studentPath(id, 'lobby'), late)).statusCode).toBe(404);
    await db.classStudent.create({ data: { classId, studentId: late.id } });
    // A direct lobby request must enrol the newly added student without needing the exam list first.
    expect((await request('GET', studentPath(id, 'lobby'), late)).json().canStart).toBe(true);
    const mine = await request('GET', api + '/mine', late);
    expect(mine.statusCode, mine.body).toBe(200);
    expect(mine.json().exams).toEqual(expect.arrayContaining([expect.objectContaining({ id, candidateStatus: 'NOT_STARTED' })]));
    expect((await request('POST', studentPath(id, 'start'), late)).statusCode).toBe(200);
    expect((await request('POST', studentPath(id, 'finish'), late)).statusCode).toBe(200);

    await db.classStudent.delete({ where: { classId_studentId: { classId, studentId: late.id } } });
    const closed = await create({ startsAt: time(-10_000).toISOString(), endsAt: time(600_000).toISOString(), lateJoinMinutes: 1 });
    await db.practiceExam.update({ where: { id: closed }, data: { startsAt: time(-120_000) } });
    await db.classStudent.create({ data: { classId, studentId: late.id } });
    expect((await request('GET', api + '/mine', late)).json().exams.map((row: { id: string }) => row.id)).not.toContain(closed);
    expect((await request('GET', studentPath(closed, 'lobby'), late)).statusCode).toBe(404);
    expect((await request('POST', manage(closed, 'candidates'), peer, { studentId: late.id, extensionMinutes: 10, reason: 'Late' })).statusCode).toBe(404);
    const added = await request('POST', manage(closed, 'candidates'), teacher, { studentId: late.id, extensionMinutes: 15, reason: 'Late registration' });
    expect(added.statusCode, added.body).toBe(201);
    expect((await request('POST', manage(closed, 'candidates'), teacher, { studentId: late.id, extensionMinutes: 5, reason: 'Again' })).statusCode).toBe(409);
    expect(await db.auditLog.count({ where: { eventType: 'practice_exam_candidate_added', resourceId: closed } })).toBe(1);
    const lobby = (await request('GET', studentPath(closed, 'lobby'), late)).json();
    expect(lobby.canStart).toBe(true);
    const started = await request('POST', studentPath(closed, 'start'), late);
    expect(started.statusCode, started.body).toBe(200);
    expect(Date.parse(started.json().deadline)).toBeGreaterThan(Date.now() + 15 * 60_000);
  }, 30_000);

  it('publishes teacher final marks and decisions, warns about unreviewed candidates, and unblocks release after a failed grade', async () => {
    const id = await create({ problems: [{ slug: problem.slug, marks: 30 }, { slug: extra.slug, marks: 10 }] });
    expect((await request('POST', studentPath(id, 'start'), first)).statusCode).toBe(200);
    expect((await request('POST', studentPath(id, 'start'), second)).statusCode).toBe(200);
    const receipt = await send(id, first);
    await waitForGrade(id, receipt.json().id);
    // A second candidate submits but is not reviewed; that is what should be counted.
    const secondReceipt = await send(id, second);
    await waitForGrade(id, secondReceipt.json().id, second);
    expect((await request('POST', studentPath(id, 'finish'), second)).statusCode).toBe(200);
    const graded = await request('PUT', manage(id, 'candidates/' + first.id + '/grades'), teacher, {
      marks: [{ problemId: problem.id, marks: 25 }, { problemId: extra.id, marks: null }], decision: 'PASS', comment: 'Solid answer',
    });
    expect(graded.statusCode, graded.body).toBe(200);
    expect((await request('PUT', manage(id, 'candidates/' + first.id + '/grades'), teacher, {
      marks: [{ problemId: problem.id, marks: 31 }],
    })).json().error).toBe('EXAM_MARK_RANGE');
    expect((await request('PUT', manage(id, 'candidates/' + first.id + '/grades'), teacher, {
      marks: [{ problemId: randomUUID(), marks: 1 }],
    })).json().error).toBe('EXAM_MARK_PROBLEM');
    const results = (await request('GET', manage(id, 'results'), teacher)).json();
    expect(results.marks[first.id][0]).toMatchObject({ awarded: 30, finalMarks: 25, finalAwarded: 25 });
    expect(results.candidates.find((row: { id: string }) => row.id === first.id)).toMatchObject({
      finalScore: 25, decision: 'PASS', comment: 'Solid answer', reviewed: true,
    });
    const detail = (await request('GET', manage(id, 'candidates/' + first.id), teacher)).json();
    expect(detail.candidate.finalScore).toBe(25);
    // The live dashboard must show the final total, not the suggested auto score.
    const live = (await request('GET', manage(id, 'live'), teacher)).json();
    expect(live.candidates.find((row: { id: string }) => row.id === first.id)).toMatchObject({ score: 30, finalScore: 25 });
    expect(results.counts.unreviewed).toBe(1);
    expect(await db.auditLog.count({ where: { eventType: 'practice_exam_graded', resourceId: id } })).toBe(1);
    const failed = await db.practiceExamAttempt.create({ data: {
      examId: id, userId: second.id, problemId: problem.id, language: 'javascript', code,
      requestKey: randomUUID(), digest: 'failed-grade', failed: true, completedAt: new Date(),
    } });
    await close(id);
    const beforeRelease = (await request('GET', manage(id, 'live'), teacher)).json();
    expect(beforeRelease.counts.failedGrading).toBe(1);
    expect(beforeRelease.failedAttempts.map((row: { id: string }) => row.id)).toContain(failed.id);
    expect((await request('POST', manage(id, 'release'), teacher, { release: true })).statusCode).toBe(200);
    const visible = (await request('GET', studentPath(id, 'results'), first)).json();
    expect(visible).toMatchObject({ score: 25, suggestedScore: 30, decision: 'PASS', comment: 'Solid answer' });
    expect(visible.problems[0]).toMatchObject({ marks: 30, awarded: 25, finalMarks: 25 });
    expect((await request('GET', studentPath(id, 'results'), second)).json()).toMatchObject({ score: 30, suggestedScore: 30 });
    const csv = await request('GET', manage(id, 'results.csv'), teacher);
    expect(csv.body).toContain('published suggested,published final');
    expect(csv.body).toContain('Suggested total,Final total,Decision');
    expect(csv.body).toContain('PASS');
    const report = (await request('GET', '/roadmap/classes/' + classId + '/students/' + first.id, teacher)).json();
    expect(report.exams.released).toEqual(expect.arrayContaining([expect.objectContaining({ id, score: 25 })]));
    const overview = (await request('GET', '/study/overview', first)).json();
    expect(overview.exams.released).toEqual(expect.arrayContaining([expect.objectContaining({ id, score: 25 })]));
    const learner = (await request('GET', '/study/analytics', first)).json();
    expect(learner.exams.released).toEqual(expect.arrayContaining([expect.objectContaining({ id, score: 25 })]));
    const adminResponse = await request('GET', '/admin/analytics', superAdmin);
    expect(adminResponse.statusCode, adminResponse.body).toBe(200);
    const adminAnalytics = adminResponse.json();
    expect(adminAnalytics.exams.released).toBeGreaterThan(0);
    expect(adminAnalytics.exams.results).toEqual(expect.arrayContaining([expect.objectContaining({ id, candidates: 2 })]));
    expect((await request('POST', manage(id, 'attempts/' + failed.id + '/regrade'), teacher)).json().error).toBe('EXAM_RESULTS_RELEASED');
    expect((await request('POST', manage(id, 'release'), teacher, { release: false })).statusCode).toBe(200);
    expect((await request('POST', manage(id, 'attempts/' + failed.id + '/regrade'), teacher)).json()).toEqual({ queued: true });
    expect(await db.auditLog.count({ where: { eventType: 'practice_exam_regrade_queued', resourceId: id } })).toBe(1);
  }, 30_000);

  it('applies the configured submit grace to exams and contests and keeps exam progress separate from practice', async () => {
    const strict = await create({ submitGraceSeconds: 0 });
    expect((await request('POST', studentPath(strict, 'start'), first)).statusCode).toBe(200);
    moveDeadline = { examId: strict, userId: first.id };
    expect((await send(strict, first, 'no grace')).statusCode).toBe(404);
    moveDeadline = undefined;
    const relaxed = await create({ submitGraceSeconds: 20 });
    expect((await request('POST', studentPath(relaxed, 'start'), first)).statusCode).toBe(200);
    moveDeadline = { examId: relaxed, userId: first.id };
    const accepted = await send(relaxed, first, 'custom grace');
    const relaxedState = await db.practiceExamCandidate.findUnique({ where: { examId_userId: { examId: relaxed, userId: first.id } },
      select: { status: true, deadline: true } });
    const relaxedExam = await db.practiceExam.findUnique({ where: { id: relaxed }, select: { status: true, submitGraceSeconds: true } });
    expect(accepted.statusCode, accepted.body + ' ' + JSON.stringify({ relaxedState, relaxedExam })).toBe(202);
    await waitForGrade(relaxed, accepted.json().id);
    moveDeadline = undefined;

    // Even the maximum grace cannot admit a brand-new request that arrived after the deadline.
    const generous = await create({ submitGraceSeconds: 300 });
    expect((await request('POST', studentPath(generous, 'start'), first)).statusCode).toBe(200);
    await db.practiceExamCandidate.update({ where: { examId_userId: { examId: generous, userId: first.id } },
      data: { deadline: time(-1) } });
    expect((await send(generous, first, 'brand new after deadline')).statusCode).toBe(404);
    expect(await db.practiceExamAttempt.count({ where: { examId: generous, userId: first.id } })).toBe(0);

    const contest = async (grace: number) => {
      const created = await request('POST', '/competitions', teacher, {
        title: 'Grace contest', kind: 'CONTEST', isPrivate: false, submitGraceSeconds: grace,
        startsAt: time(-5_000).toISOString(), endsAt: time(120_000).toISOString(), problemSlugs: [problem.slug],
      });
      expect(created.statusCode, created.body).toBe(201);
      expect((await request('POST', '/competitions/' + created.json().id + '/join', wrongSchool)).statusCode).toBe(200);
      await db.practiceCompetition.update({ where: { id: created.json().id }, data: { endsAt: time(-2_000) } });
      return request('POST', '/judge/submit', wrongSchool, { problemSlug: problem.slug, language: 'javascript',
        code, competitionId: created.json().id, requestKey: randomUUID() });
    };
    expect((await contest(0)).json().error).toBe('COMPETITION_CLOSED');
    expect((await contest(20)).statusCode, 'contest grace').toBe(200);

    const progress = (await request('GET', api + '/progress', first)).json();
    expect(progress.taken).toBeGreaterThan(0);
    expect(progress.released.some((row: { id: string }) => row.id === relaxed)).toBe(false);
    expect(await db.practiceProgress.count({ where: { userId: first.id, problemId: problem.id } })).toBe(0);
  }, 30_000);

  it('restricts the workspace to enrolled candidates and keeps pinned content through unpublish', async () => {
    const id = await create({ problems: [{ slug: bank.slug, marks: 12 }] });
    for (const actor of [outsider, wrongSchool, teacher]) {
      expect((await request('GET', studentPath(id, 'lobby'), actor)).statusCode).toBe(404);
      expect((await request('POST', studentPath(id, 'start'), actor)).statusCode).toBe(404);
      expect((await request('GET', task(id, bank.id), actor)).statusCode).toBe(404);
      expect((await request('PUT', task(id, bank.id, '/draft'), actor, { code, language: 'javascript' })).statusCode).toBe(404);
      expect((await request('POST', task(id, bank.id, '/run'), actor, { code, language: 'javascript' })).statusCode).toBe(404);
      expect((await request('POST', task(id, bank.id, '/submit'), actor, { code, language: 'javascript', requestKey: randomUUID() })).statusCode).toBe(404);
      expect((await request('POST', studentPath(id, 'events'), actor, { type: 'COPY' })).statusCode).toBe(404);
      expect((await request('POST', studentPath(id, 'finish'), actor)).statusCode).toBe(404);
      expect((await request('GET', studentPath(id, 'results'), actor)).statusCode).toBe(404);
    }
    expect((await request('GET', task(id, bank.id), first)).statusCode).toBe(404);
    expect((await request('POST', '/problem-bank/actions', teacher, { action: 'unpublish', slugs: [bank.slug] })).statusCode).toBe(200);
    expect((await request('GET', '/problems/' + bank.slug, first)).statusCode).toBe(404);
    await start(id);
    expect((await request('GET', '/problems/' + problem.slug, first)).json().error).toBe('EXAM_ACTIVE');
    expect((await request('GET', task(id, problem.id), first)).statusCode).toBe(404);
    const pinned = await request('GET', task(id, bank.id), first);
    expect(pinned.statusCode, pinned.body).toBe(200);
    expect(pinned.body).not.toMatch(/Private exam hint|Private exam editorial|710002/);
    expect(pinned.json().languages.map((row: { key: string }) => row.key)).toEqual(['javascript']);
    expect((await request('POST', task(id, bank.id, '/run'), first, { code, language: 'python' })).statusCode).toBe(400);
    expect((await request('POST', task(id, bank.id, '/run'), first, { code, language: 'javascript', testcases: [] })).statusCode).toBe(400);
    const before = calls.length;
    const run = await request('POST', task(id, bank.id, '/run'), first, { code, language: 'javascript' });
    expect(run.statusCode, run.body).toBe(200);
    expect(calls.slice(before).every((call) => !call.input.includes(hiddenMarker))).toBe(true);
    expect(run.json().results).toHaveLength(1);
    await db.classStudent.delete({ where: { classId_studentId: { classId, studentId: second.id } } });
    try { expect((await request('GET', studentPath(id, 'lobby'), second)).statusCode).toBe(404); }
    finally { await db.classStudent.create({ data: { classId, studentId: second.id } }); }
    await close(id);
    expect((await request('GET', task(id, bank.id), first)).statusCode).toBe(404);
  }, 30_000);

  it('keeps exam verdicts private until release and ranks partial marks by earliest best total', async () => {
    const id = await create();
    await start(id, first);
    await start(id, second);
    const one = await send(id, first, 'PART');
    expect(one.statusCode, one.body).toBe(202);
    expect(one.body).not.toMatch(/verdict|hiddenPassed|score/i);
    expect((await request('GET', studentPath(id, 'receipts/' + one.json().id), second)).statusCode).toBe(404);
    await waitForGrade(id, one.json().id);
    const two = await send(id, second, 'PART');
    expect(two.statusCode, two.body).toBe(202);
    await waitForGrade(id, two.json().id, second);
    const worse = await send(id, first, 'ZERO');
    expect(worse.statusCode, worse.body).toBe(202);
    await waitForGrade(id, worse.json().id);
    const scores = (await request('GET', manage(id, 'results'), teacher)).json();
    expect(scores.candidates.filter((row: { id: string }) => [first.id, second.id].includes(row.id))
      .map((row: { id: string; score: number }) => [row.id, row.score])).toEqual([[first.id, 20], [second.id, 20]]);
    expect(scores.marks[first.id][0]).toMatchObject({ awarded: 20, hiddenPassed: 2, hiddenTotal: 3, verdict: 'Wrong Answer' });
    expect(calls.some((call) => call.priority === 'exam')).toBe(true);
    const detail = await request('GET', manage(id, 'candidates/' + first.id), admin);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().submissions.some((row: { code: string }) => row.code.includes('PART'))).toBe(true);
    expect(detail.body).not.toContain(hiddenMarker);
    const row = await db.practiceSubmission.findFirstOrThrow({ where: { examId: id, userId: first.id } });
    expect((await request('GET', studentPath(id, 'results'), first)).statusCode).toBe(404);
    expect((await request('POST', manage(id, 'release'), teacher, { release: true })).statusCode).toBe(409);
    await close(id);
    const leak = await request('POST', '/judge/submit', first, { problemSlug: problem.slug, language: 'javascript',
      code: code + ' /* PART */', requestKey: one.json().id });
    expect(leak.statusCode, leak.body).toBe(409);
    expect(leak.json().error).toBe('SUBMISSION_CONFLICT');
    expect((await request('GET', '/submissions?slug=' + problem.slug, first)).json().submissions).toEqual([]);
    expect((await request('GET', '/submissions/' + row.id, first)).statusCode).toBe(404);
    expect((await request('POST', '/submissions/' + row.id + '/reflection', first, { rating: 'easy' })).statusCode).toBe(404);
    expect((await request('POST', manage(id, 'release'), teacher, { release: true })).statusCode).toBe(200);
    const visible = await request('GET', studentPath(id, 'results'), first);
    expect(visible.json()).toMatchObject({ score: 20, maxScore: 30, problems: [{ marks: 30, awarded: 20, verdict: 'Wrong Answer' }] });
    expect(visible.body).not.toContain(hiddenMarker);
    expect(visible.body).not.toContain('PART');
    const csv = await request('GET', manage(id, 'results.csv'), teacher);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body).toContain('Name,Register number,Class,published suggested,published final,Suggested total,Final total,Decision,Integrity events,Submitted time,Status');
    expect((await request('POST', manage(id, 'release'), teacher, { release: false })).statusCode).toBe(200);
    expect((await request('GET', studentPath(id, 'results'), first)).statusCode).toBe(404);
  }, 30_000);

  it('deduplicates concurrent submits, permits in-flight grace, and refuses late new requests', async () => {
    const id = await create();
    await start(id);
    let unblock: () => void = () => undefined;
    held = new Promise<void>((resolve) => { unblock = resolve; });
    try {
      const key = randomUUID();
      const [one, same] = await Promise.all([send(id, first, 'WAIT', key), send(id, first, 'WAIT', key)]);
      expect(one.statusCode, one.body).toBe(202);
      expect(same.json().id).toBe(one.json().id);
      expect((await send(id, first, 'different', key)).json().error).toBe('SUBMISSION_CONFLICT');
      expect((await send(id, first, 'WAIT')).json().error).toBe('EXAM_SUBMISSION_PENDING');
      unblock();
      await waitForGrade(id, one.json().id);
      moveDeadline = { examId: id, userId: first.id };
      const inFlight = await send(id, first, 'inside grace');
      expect(inFlight.statusCode, inFlight.body).toBe(202);
      expect((await send(id, first, 'received late')).statusCode).toBe(404);
      expect(await db.practiceExamAttempt.count({ where: { examId: id, userId: first.id } })).toBe(2);
    } finally { unblock(); held = undefined; moveDeadline = undefined; }
  }, 30_000);

  it('auto-finalizes closed browsers and grades only the latest draft for never-submitted problems', async () => {
    const id = await create({ problems: [{ slug: problem.slug, marks: 9 }, { slug: extra.slug, marks: 5 }] });
    expect((await start(id)).exam.autoSubmitDrafts).toBe(true);
    await start(id, second);
    for (const [problemId, text] of [[problem.id, code], [extra.id, code + ' /* ZERO */'], [extra.id, code + ' /* latest */']]) {
      const draft = await request('PUT', task(id, problemId!, '/draft'), first, { code: text, language: 'javascript' });
      expect(draft.statusCode, draft.body).toBe(200);
    }
    expect((await request('GET', task(id, extra.id), first)).json().drafts[0].code).toContain('latest');
    expect((await request('GET', task(id, extra.id), second)).json().drafts).toEqual([]);
    const manual = await send(id);
    expect(manual.statusCode, manual.body).toBe(202);
    await waitForGrade(id, manual.json().id);
    await db.practiceExamCandidate.updateMany({ where: { examId: id }, data: { deadline: time(-submissionGraceMs - 50) } });
    await expect.poll(async () => (await db.practiceExamCandidate.findUniqueOrThrow({
      where: { examId_userId: { examId: id, userId: first.id } },
    })).status, { timeout: 8000 }).toBe('AUTO_SUBMITTED');
    await sweepExams(db);
    const auto = await db.practiceExamAttempt.findMany({ where: { examId: id, automatic: true } });
    expect(auto.map((row) => row.problemId)).toEqual([extra.id]);
    await waitForGrade(id, auto[0]!.id);
    expect((await db.practiceSubmission.findFirstOrThrow({ where: { examId: id, problemId: extra.id } })).code).toContain('latest');
    const off = await create({ autoSubmitDrafts: false });
    await start(off);
    expect((await request('PUT', task(off, problem.id, '/draft'), first, { code, language: 'javascript' })).statusCode).toBe(200);
    await db.practiceExamCandidate.updateMany({ where: { examId: off, userId: first.id }, data: { deadline: time(-submissionGraceMs - 50) } });
    await sweepExams(db);
    expect(await db.practiceExamAttempt.count({ where: { examId: off } })).toBe(0);
  }, 30_000);

  it('caps integrity events, flags by default, and audits opt-in disqualification and reinstatement', async () => {
    const id = await create({ maxFocusLosses: 0 });
    await start(id);
    expect((await request('POST', studentPath(id, 'events'), first, { type: 'FOCUS_LOST' })).statusCode).toBe(204);
    expect((await request('GET', studentPath(id, 'lobby'), first)).json()).toMatchObject({ flagged: true, status: 'IN_PROGRESS' });
    const key = { examId: id, userId: first.id };
    await db.practiceExamCandidate.update({ where: { examId_userId: key }, data: { eventCount: eventCap - 1 } });
    const responses = await Promise.all([1, 2].map(() => request('POST', studentPath(id, 'events'), first, { type: 'PASTE' })));
    expect(responses.map((response) => response.statusCode).sort()).toEqual([204, 429]);
    expect((await request('POST', studentPath(id, 'finish'), first)).statusCode).toBe(200);
    const auto = await create({ maxFocusLosses: 0, autoDisqualify: true });
    await start(auto);
    expect((await request('POST', studentPath(auto, 'events'), first, { type: 'FOCUS_LOST' })).statusCode).toBe(204);
    expect((await request('GET', task(auto, problem.id), first)).statusCode).toBe(404);
    expect((await request('GET', studentPath(auto, 'lobby'), first)).json().status).toBe('DISQUALIFIED');
    const result = await request('POST', manage(auto, 'candidates/' + first.id + '/status'), teacher, { disqualified: false, reason: 'Reviewed event' });
    expect(result.json()).toEqual({ status: 'IN_PROGRESS' });
    expect(await db.auditLog.count({ where: { resourceId: auto, eventType: { in: ['practice_exam_disqualified', 'practice_exam_reinstated'] } } })).toBe(2);
  }, 30_000);

  it('keeps adverse integrity events after the informational event budget', async () => {
    const id = await create({ maxFocusLosses: 1, autoDisqualify: true });
    await start(id);
    const event = (type: string) => request('POST', studentPath(id, 'events'), first, { type });
    for (let index = 1; index <= eventCap; index++) {
      expect((await event('COPY')).statusCode, 'copy ' + index).toBe(204);
    }
    expect((await event('COPY')).statusCode).toBe(429);
    expect((await event('FOCUS_LOST')).statusCode).toBe(204);
    expect((await event('FOCUS_LOST')).statusCode).toBe(204);
    const candidate = await db.practiceExamCandidate.findUniqueOrThrow({
      where: { examId_userId: { examId: id, userId: first.id } },
    });
    expect(candidate).toMatchObject({ status: 'DISQUALIFIED', focusLosses: 2, eventCount: eventCap + 2 });
    expect(await db.practiceExamEvent.count({ where: { examId: id, userId: first.id } })).toBe(eventCap + 2);
  }, 120_000);

  it('grades the latest autosaved draft when a candidate finishes early', async () => {
    const id = await create({ autoSubmitDrafts: true, problems: [{ slug: extra.slug, marks: 10 }] });
    await start(id);
    const draft = await request('PUT', task(id, extra.id, '/draft'), first,
      { language: 'javascript', code: code + ' /* finish-draft */' });
    expect(draft.statusCode, draft.body).toBe(200);
    expect((await request('POST', studentPath(id, 'finish'), first)).statusCode).toBe(200);
    await expect.poll(async () => db.practiceSubmission.count({
      where: { examId: id, userId: first.id, problemId: extra.id },
    }), { timeout: 12_000 }).toBe(1);
    const graded = await db.practiceSubmission.findFirstOrThrow({ where: { examId: id, userId: first.id, problemId: extra.id } });
    expect(graded.code).toContain('finish-draft');
  }, 30_000);

  it('withholds exam-pinned public reading material until results are released', async () => {
    const id = await create({ problems: [{ slug: readingProblem.slug, marks: 10 }] });
    const reading = () => request('GET', '/reading/' + readingProblem.slug);
    expect((await reading()).statusCode).toBe(404);
    await start(id);
    expect((await reading()).statusCode).toBe(404);
    await close(id);
    expect((await reading()).statusCode).toBe(404);
    expect((await request('POST', manage(id, 'release'), teacher, { release: true })).statusCode).toBe(200);
    const released = await reading();
    expect(released.statusCode, released.body).toBe(200);
    expect(released.json().problem).toMatchObject({
      hints: ['Private exam hint'],
      editorial: 'Private exam editorial',
    });
  }, 30_000);
});
