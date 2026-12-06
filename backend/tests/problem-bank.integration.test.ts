import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import bcrypt from 'bcrypt';
import type { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const [template] = JSON.parse(readFileSync(new URL('../../frontend/public/problem-bank-template.json', import.meta.url), 'utf8'));
const prefix = 'problem-bank-' + randomUUID();
const universityId = randomUUID(), otherUniversityId = randomUUID(), classId = randomUUID();
const password = 'problem-bank-integration-password';
const base = '/problem-bank';
type Actor = { id: string; token: string };
type Method = 'GET' | 'POST' | 'PUT';

describe.skipIf(!connection)('Problem Bank with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  let teacher: Actor, admin: Actor, platform: Actor, otherTeacher: Actor, student: Actor, outsider: Actor;
  let sameSchoolNonmember: Actor, unverified: Actor, unscoped: Actor;
  const actors: string[] = [];
  const hiddenMarker = 'Private test with vowels';
  const solution = template.referenceSolutions.javascript as string;
  let judgeCalls: Array<{ language: string | undefined; priority: string | undefined }> = [];

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use local practice_test.');
    }
    db = createDatabase(connection!);
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'local-problem-bank-integration-key',
    }, async (source, language, stdin, priority) => {
      judgeCalls.push({ language, priority });
      let stdout = '';
      let status = 3;
      if (language === 'javascript') {
        try {
          runInNewContext(source, { console: { log(value: string) { stdout = String(value); } },
            process: { getBuiltinModule: () => ({ readFileSync: () => stdin }) } }, { timeout: 1000 });
        } catch (error) { status = error instanceof Error && error.name === 'SyntaxError' ? 6 : 11; }
      } else if (source.includes('failing starter marker')) {
        status = 6;
      }
      return { status, stdout, stderr: 'internal runner information', compileOutput: hiddenMarker, time: .001, memory: 1024 };
    });
    const passwordHash = await bcrypt.hash(password, 4);
    async function account(name: string, role: UserRole, scope?: string, emailVerified = true) {
      const email = prefix + '-' + name + '@example.test';
      const { id } = await db.user.create({ data: {
        name, email, passwordHash, role, emailVerified,
        ...(role === 'STUDENT' && scope && { student: { create: { universityId: scope, registerNumber: name, degree: 'CS', batch: '2026' } } }),
        ...(role === 'TEACHER' && scope && { teacher: { create: { universityId: scope } } }),
        ...(role === 'ADMIN' && scope && { adminProfile: { create: { universityId: scope } } }),
      } });
      actors.push(id);
      const signedIn = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
      expect(signedIn.statusCode, signedIn.body).toBe(200);
      return { id, token: signedIn.json().accessToken as string };
    }
    await db.university.createMany({ data: [
      { id: universityId, name: prefix + ' A', emailDomains: [] },
      { id: otherUniversityId, name: prefix + ' B', emailDomains: [] },
    ] });
    teacher = await account('teacher', 'TEACHER', universityId);
    admin = await account('admin', 'ADMIN', universityId);
    platform = await account('platform', 'SUPER_ADMIN');
    otherTeacher = await account('other-teacher', 'TEACHER', otherUniversityId);
    student = await account('student', 'STUDENT', universityId);
    outsider = await account('outsider', 'STUDENT', otherUniversityId);
    sameSchoolNonmember = await account('unenrolled', 'STUDENT', universityId);
    unverified = await account('unverified', 'TEACHER', universityId, false);
    unscoped = await account('unscoped', 'ADMIN');
    await db.class.create({ data: { id: classId, universityId, primaryTeacherId: teacher.id,
      name: 'Problem Bank class', code: prefix, degree: 'CS', batch: '2026' } });
    await db.classStudent.create({ data: { classId, studentId: student.id } });
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    await db.auditLog.deleteMany({ where: { userId: { in: actors } } });
    await db.practiceCompetition.deleteMany({ where: { hostId: { in: actors } } });
    await db.practiceAssessment.deleteMany({ where: { recruiterId: { in: actors } } });
    await db.class.deleteMany({ where: { id: classId } });
    await db.problem.deleteMany({ where: { slug: { startsWith: prefix } } });
    await db.user.deleteMany({ where: { id: { in: actors } } });
    await db.university.deleteMany({ where: { id: { in: [universityId, otherUniversityId] } } });
    await db.$disconnect();
  });

  function request(method: Method, path: string, actor?: Actor, payload?: object) {
    return app.inject({ method, url: '/api/practice' + path,
      ...(actor && { headers: { authorization: 'Bearer ' + actor.token } }), payload });
  }

  function bundle(name: string) {
    const item = structuredClone(template);
    item.meta.slug = prefix + '-' + name;
    item.hiddenTestcases[0] = { input: { word: hiddenMarker }, expectedOutput: 7 };
    item.starter = { javascript: template.starter.javascript, java: template.starter.java };
    return item;
  }

  const upload = (actor: Actor, problems: object[], preview = false) =>
    request('POST', base + '/import?dryRun=' + preview, actor, { problems });
  const action = (actor: Actor, name: string, slugs: string[], scope?: string) =>
    request('POST', base + '/actions', actor, { action: name, slugs, scope });
  const detail = (actor: Actor, slug: string, event = '') => request('GET', '/problems/' + slug + event, actor);
  const attempt = (slug: string) => ({ problemSlug: slug, language: 'javascript', code: solution, requestKey: randomUUID() });
  const tests = (actor: Actor, slug: string) => request('GET', base + '/' + slug + '/tests', actor);
  const edit = (actor: Actor, slug: string, value: object) => request('PUT', base + '/' + slug + '/tests', actor, value);
  const options = (actor: Actor) => request('GET', '/competitions/problem-options', actor);
  const listed = (response: { json(): { problems: Array<{ slug: string }> } }, slug: string) =>
    response.json().problems.some((row) => row.slug === slug);
  function contest(actor: Actor, slug: string) {
    return request('POST', '/competitions', actor, { title: 'Bank test contest', kind: 'CONTEST', isPrivate: true,
      startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 60_000).toISOString(), problemSlugs: [slug] });
  }

  async function verify(actor: Actor, slug: string, state = 'VERIFIED') {
    const queued = await action(actor, 'verify', [slug]);
    expect(queued.statusCode, queued.body).toBe(200);
    await expect.poll(async () => {
      const row = await db.practiceProblemContract.findFirst({ where: { problem: { slug } } });
      return row?.verificationState;
    }, { interval: 100, timeout: 8000 }).toBe(state);
  }

  async function publish(actor: Actor, item: ReturnType<typeof bundle>, scope: string) {
    const saved = await upload(actor, [item]);
    expect(saved.statusCode, saved.body).toBe(201);
    await verify(actor, item.meta.slug);
    const published = await action(actor, 'publish', [item.meta.slug], scope);
    expect(published.json().problems).toEqual([{ slug: item.meta.slug, ok: true }]);
  }

  it('denies anonymous, student, unverified and unscoped callers and honors live roles', async () => {
    expect((await request('GET', base)).statusCode).toBe(401);
    for (const actor of [student, unverified, unscoped]) {
      expect((await request('GET', base, actor)).statusCode).toBe(403);
      expect((await upload(actor, [bundle('forbidden')])).statusCode).toBe(403);
      expect((await action(actor, 'verify', [prefix + '-missing'])).statusCode).toBe(403);
      expect((await tests(actor, prefix + '-missing')).statusCode).toBe(403);
      expect((await edit(actor, prefix + '-missing', {})).statusCode).toBe(403);
    }
    await db.user.update({ where: { id: otherTeacher.id }, data: { role: 'STUDENT' } });
    try {
      expect((await request('GET', base, otherTeacher)).statusCode).toBe(403);
    } finally {
      await db.user.update({ where: { id: otherTeacher.id }, data: { role: 'TEACHER' } });
    }
  });

  it('previews and imports valid rows independently, with bounded bundles and consistent examples', async () => {
    const valid = bundle('valid');
    const tooFew = bundle('too-few'); tooFew.hiddenTestcases.pop();
    const wrongType = bundle('wrong-type'); wrongType.testcases[0].input = { word: 12 };
    const badExample = bundle('bad-example'); badExample.examples[0].output = '9';
    const duplicate = bundle('duplicate');
    const inconsistent = bundle('inconsistent'); inconsistent.testcases.push({ input: { word: '' }, expectedOutput: 7 });
    const wrongOutput = bundle('wrong-output'); wrongOutput.testcases[0].expectedOutput = '2'; wrongOutput.examples = [];
    const badReference = bundle('bad-reference'); badReference.referenceSolutions = { python: 'pass' };
    const items = [valid, tooFew, wrongType, badExample, duplicate, duplicate, inconsistent, badReference, wrongOutput];
    const preview = await upload(teacher, items, true);
    expect(preview.json().problems.map((row: { ok: boolean }) => row.ok)).toEqual([true, false, false, false, false, false, false, false, false]);
    expect(await db.problem.findUnique({ where: { slug: valid.meta.slug } })).toBeNull();
    expect((await upload(teacher, Array(51).fill(valid))).statusCode).toBe(400);
    const imported = await upload(teacher, items);
    expect(imported.statusCode, imported.body).toBe(201);
    expect(imported.json().problems.filter((row: { imported?: boolean }) => row.imported)).toHaveLength(1);
    expect((await upload(admin, [valid])).json().problems[0]).toMatchObject({ ok: false });
    expect(await db.problem.findUnique({ where: { slug: valid.meta.slug }, include: { practiceContract: true } }))
      .toMatchObject({ isPublished: false, practiceContract: { publicationScope: 'DRAFT', verificationState: 'NOT_RUN' } });
  });

  it('keeps drafts owner-only including from administrators and rejects platform publishing by teachers or admins', async () => {
    const slug = bundle('valid').meta.slug;
    const own = await detail(teacher, slug);
    expect(own.statusCode, own.body).toBe(200);
    expect(own.body).not.toContain(hiddenMarker);
    expect(own.body).not.toContain(solution);
    expect((await tests(teacher, slug)).json().hiddenTestcases).toHaveLength(5);
    for (const actor of [admin, platform, otherTeacher]) {
      expect(listed(await request('GET', base, actor), slug)).toBe(false);
      expect((await detail(actor, slug)).statusCode).toBe(404);
      expect((await tests(actor, slug)).statusCode).toBe(404);
      expect((await edit(actor, slug, (await tests(teacher, slug)).json())).statusCode).toBe(404);
      expect((await action(actor, 'unpublish', [slug])).statusCode).toBe(404);
      expect((await action(actor, 'verify', [slug])).statusCode).toBe(404);
    }
    expect((await detail(student, slug)).statusCode).toBe(404);
    expect((await request('POST', '/judge/run', teacher, attempt(slug))).statusCode).toBe(404);
    expect((await request('POST', '/judge/submit', student, attempt(slug))).statusCode).toBe(404);
    expect(listed(await options(teacher), slug)).toBe(false);
    expect((await action(teacher, 'publish', [slug], 'PLATFORM')).statusCode).toBe(403);
    expect((await action(admin, 'publish', [slug], 'PLATFORM')).statusCode).toBe(403);
    expect((await action(teacher, 'publish', [slug], 'UNIVERSITY')).json().problems[0]).toMatchObject({ ok: false });
    expect((await request('PUT', '/admin/problems/' + slug + '/publish', platform, { published: true })).statusCode).toBe(404);
  });

  it('runs every supplied reference against expected outputs and records per-language verification', async () => {
    const wrong = bundle('judge-wrong');
    wrong.hiddenTestcases[1].expectedOutput = 9;
    const noReference = bundle('no-reference'); delete noReference.referenceSolutions;
    const broken = bundle('compile-error'); broken.starter.java = broken.starter.java + '\n// failing starter marker';
    const saved = await upload(teacher, [wrong, noReference, broken]);
    expect(saved.json().problems.filter((row: { imported?: boolean }) => row.imported)).toHaveLength(3);
    judgeCalls = [];
    await verify(teacher, wrong.meta.slug, 'FAILED');
    await verify(teacher, noReference.meta.slug, 'UNVERIFIED');
    await verify(teacher, broken.meta.slug, 'FAILED');
    expect(judgeCalls.length).toBeGreaterThan(20);
    expect(judgeCalls.every(({ priority }) => priority === 'verification')).toBe(true);
    const report = await request('GET', base + '?status=FAILED&scope=DRAFT&owner=teacher&topic=Strings&difficulty=EASY', teacher);
    expect(report.json().problems).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug: wrong.meta.slug, verification: expect.objectContaining({ languages: expect.arrayContaining([
        expect.objectContaining({ language: 'javascript', method: 'reference', status: 'failed', reason: 'Reference: Wrong Answer' }),
      ]) }) }),
      expect.objectContaining({ slug: broken.meta.slug, verification: expect.objectContaining({ languages: expect.arrayContaining([
        expect.objectContaining({ language: 'java', status: 'failed', reason: 'Starter: Compilation Error' }),
      ]) }) }),
    ]));
    expect(report.body).not.toContain(hiddenMarker);
    expect(report.body).not.toContain('internal runner information');
    const blocked = await action(teacher, 'publish', [wrong.meta.slug, noReference.meta.slug, broken.meta.slug], 'UNIVERSITY');
    expect(blocked.json().problems.every((row: { ok: boolean }) => !row.ok)).toBe(true);
    expect(listed(await options(teacher), noReference.meta.slug)).toBe(false);
  }, 30_000);

  it('isolates university publication across catalogue, reading, judging, submissions, reports and pickers', async () => {
    const campus = bundle('campus'), broad = bundle('platform');
    await publish(admin, campus, 'UNIVERSITY');
    await publish(platform, broad, 'PLATFORM');
    const slug = campus.meta.slug;
    expect(listed(await request('GET', '/problems', student), slug)).toBe(true);
    expect(listed(await request('GET', '/problems', outsider), slug)).toBe(false);
    expect((await detail(student, slug)).statusCode).toBe(200);
    expect((await detail(outsider, slug)).statusCode).toBe(404);
    expect((await request('GET', '/reading/' + slug)).statusCode).toBe(404);
    expect(listed(await request('GET', '/reading-index'), slug)).toBe(false);
    expect(listed(await request('GET', '/reading-index'), broad.meta.slug)).toBe(true);
    expect((await detail(outsider, broad.meta.slug)).statusCode).toBe(200);
    expect(listed(await options(teacher), slug)).toBe(true);
    expect(listed(await options(otherTeacher), slug)).toBe(false);
    expect(listed(await request('GET', '/placement/problem-options?purpose=assignment', teacher), slug)).toBe(true);
    expect(listed(await request('GET', '/placement/problem-options?purpose=assignment', otherTeacher), slug)).toBe(false);
    expect((await contest(otherTeacher, slug)).statusCode).toBe(404);
    expect((await request('POST', '/judge/run', outsider, attempt(slug))).statusCode).toBe(404);
    expect((await request('POST', '/judge/submit', outsider, attempt(slug))).statusCode).toBe(404);
    expect((await request('GET', '/submissions?slug=' + slug, outsider)).statusCode).toBe(404);
    const submission = attempt(slug);
    const graded = await request('POST', '/judge/submit', student, submission);
    expect(graded.json().submission).toMatchObject({ verdict: 'Accepted', passed: 7 });
    const submissionId = graded.json().submission.id;
    expect((await request('GET', '/submissions/' + submissionId, outsider)).statusCode).toBe(404);
    await db.practiceProfile.create({ data: { userId: student.id, handle: 'bank-' + student.id.slice(0, 20), isPublic: true } });
    const handle = 'bank-' + student.id.slice(0, 20);
    const global = await request('GET', '/study/leaderboard/global');
    const college = await request('GET', '/study/leaderboard/college', student);
    expect(global.json().rows.find((row: { handle: string }) => row.handle === handle)?.solved).toBe(0);
    expect(college.json().rows.find((row: { handle: string }) => row.handle === handle)?.solved).toBe(1);
    await db.student.update({ where: { userId: student.id }, data: { universityId: otherUniversityId } });
    try {
      expect((await request('GET', '/submissions/' + submissionId, student)).statusCode).toBe(404);
      expect((await request('POST', '/submissions/' + submissionId + '/reflection', student, { rating: 'easy' })).statusCode).toBe(404);
      expect((await request('POST', '/judge/submit', student, submission)).statusCode).toBe(404);
      expect((await request('GET', '/study/analytics', student)).body).not.toContain(slug);
    } finally {
      await db.student.update({ where: { userId: student.id }, data: { universityId } });
    }
    const audit = await request('GET', '/admin/audit-logs?eventType=practice_problem_published', admin);
    expect(audit.json().logs.map((row: { metadata: { label: string } }) => row.metadata.label)).toContain(slug);
    expect(audit.body).not.toContain(broad.meta.slug);
  }, 30_000);

  it('keeps version-pinned contests and assignments usable after unpublishing, only during authorized access', async () => {
    const item = bundle('pinned'), slug = item.meta.slug;
    await publish(teacher, item, 'UNIVERSITY');
    const created = await contest(teacher, slug);
    expect(created.statusCode, created.body).toBe(201);
    const { id: competitionId, joinCode } = created.json();
    expect((await request('POST', '/competitions/join-private', outsider, { invite: joinCode })).statusCode).toBe(404);
    expect((await request('POST', '/competitions/join-private', student, { invite: joinCode })).statusCode).toBe(200);
    const assignment = await request('POST', '/placement/cohorts/' + classId + '/assignments', teacher, {
      title: 'Pinned assignment', dueAt: new Date(Date.now() + 60_000).toISOString(), problemSlugs: [slug],
    });
    expect(assignment.statusCode, assignment.body).toBe(201);
    const assignmentId = assignment.json().id;
    expect((await action(teacher, 'unpublish', [slug])).json().problems[0]).toMatchObject({ ok: true });
    expect(listed(await options(teacher), slug)).toBe(false);
    expect(listed(await request('GET', '/problems', student), slug)).toBe(false);
    expect((await detail(student, slug)).statusCode).toBe(404);
    expect((await detail(student, slug, '?competitionId=' + competitionId)).statusCode).toBe(200);
    expect((await detail(student, slug, '?assignmentId=' + assignmentId)).statusCode).toBe(200);
    expect((await detail(sameSchoolNonmember, slug, '?assignmentId=' + assignmentId)).statusCode).toBe(404);
    expect((await detail(sameSchoolNonmember, slug, '?competitionId=' + competitionId)).statusCode).toBe(404);
    expect((await detail(outsider, slug, '?competitionId=' + competitionId)).statusCode).toBe(404);
    expect((await request('GET', '/competitions/' + competitionId, student)).body).toContain(slug);
    expect((await request('GET', '/placement/assignments', student)).body).toContain(slug);
    expect((await request('POST', '/judge/run', student, { ...attempt(slug), competitionId })).statusCode).toBe(200);
    expect((await request('POST', '/judge/submit', student, { ...attempt(slug), competitionId })).json().submission.verdict).toBe('Accepted');
    expect((await request('POST', '/judge/submit', student, { ...attempt(slug), assignmentId })).json().submission.verdict).toBe('Accepted');
    const authored = (await tests(teacher, slug)).json();
    expect((await edit(teacher, slug, authored)).json().error).toBe('PROBLEM_IN_USE');
    await db.practiceCompetition.update({ where: { id: competitionId }, data: { endsAt: new Date(Date.now() - 1) } });
    expect((await detail(student, slug, '?competitionId=' + competitionId)).statusCode).toBe(404);
    expect((await request('GET', '/competitions/' + competitionId, student)).body).not.toContain(slug);
    expect((await edit(teacher, slug, authored)).json().error).toBe('PROBLEM_IN_USE');
    await db.practiceAssignment.update({ where: { id: assignmentId }, data: { dueAt: new Date(Date.now() - 1) } });
    expect((await detail(student, slug, '?assignmentId=' + assignmentId)).statusCode).toBe(404);
    expect((await request('GET', '/placement/assignments', student)).body).not.toContain(slug);
    expect(await db.auditLog.count({ where: { eventType: 'practice_problem_unpublished', userId: teacher.id,
      metadata: { path: ['label'], equals: slug } } })).toBe(1);
  }, 30_000);

  it('keeps an active skills test pin usable and hides it when the test closes', async () => {
    const item = bundle('assessment'), slug = item.meta.slug;
    await publish(platform, item, 'PLATFORM');
    const problem = await db.problem.findUniqueOrThrow({ where: { slug } });
    const test = await db.practiceAssessment.create({ data: {
      recruiterId: platform.id, candidateId: student.id, title: 'Assessment pin', durationMinutes: 30, startedAt: new Date(),
      problems: { create: { problemId: problem.id, version: 1, position: 0 } },
    } });
    expect((await action(platform, 'unpublish', [slug])).statusCode).toBe(200);
    expect((await detail(student, slug)).statusCode).toBe(404);
    expect((await detail(outsider, slug, '?assessmentId=' + test.id)).statusCode).toBe(404);
    expect((await detail(student, slug, '?assessmentId=' + test.id)).statusCode).toBe(200);
    expect((await request('POST', '/judge/submit', student, { ...attempt(slug), assessmentId: test.id })).json().submission.verdict).toBe('Accepted');
    await db.practiceAssessment.update({ where: { id: test.id }, data: { finishedAt: new Date() } });
    expect((await detail(student, slug, '?assessmentId=' + test.id)).statusCode).toBe(404);
  }, 30_000);

  it('verifies a reference solution without compiling a placeholder starter', async () => {
    const item = bundle('reference-only');
    // The fake judge rejects any source carrying this marker. With a reference solution the
    // worker must grade the reference, not the intentionally incomplete starter.
    item.starter.javascript = 'function countVowels(word) { throw new Error("failing starter marker"); }';
    await publish(platform, item, 'PLATFORM');
    const row = await db.practiceProblemContract.findFirstOrThrow({ where: { problem: { slug: item.meta.slug } } });
    expect(row.verification).toMatchObject({ languages: expect.arrayContaining([
      expect.objectContaining({ language: 'javascript', status: 'passed', method: 'reference' }),
    ]) });
  }, 30_000);

  it('invalidates verification and re-verifies edited tests with optimistic version checks', async () => {
    const item = bundle('edit'), slug = item.meta.slug;
    await publish(teacher, item, 'UNIVERSITY');
    const authored = (await tests(teacher, slug)).json();
    authored.hiddenTestcases[1].expectedOutput = 3;
    const edits = await Promise.all([edit(teacher, slug, authored), edit(teacher, slug, authored)]);
    expect(edits.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect(edits.find(({ statusCode }) => statusCode === 200)?.json()).toEqual({ contentVersion: 2, status: 'PENDING' });
    expect((await detail(student, slug)).statusCode).toBe(404);
    await expect.poll(async () => (await db.practiceProblemContract.findFirst({ where: { problem: { slug } } }))?.verificationState,
      { interval: 100, timeout: 8000 }).toBe('FAILED');
    expect((await action(teacher, 'publish', [slug], 'UNIVERSITY')).json().problems[0]).toMatchObject({ ok: false });
    const corrected = (await tests(teacher, slug)).json();
    corrected.hiddenTestcases[1].expectedOutput = 0;
    expect((await edit(teacher, slug, corrected)).statusCode).toBe(200);
    await expect.poll(async () => (await db.practiceProblemContract.findFirst({ where: { problem: { slug } } }))?.verificationState,
      { interval: 100, timeout: 8000 }).toBe('VERIFIED');
    expect((await action(teacher, 'publish', [slug], 'UNIVERSITY')).json().problems[0]).toMatchObject({ ok: true });
    expect((await detail(student, slug)).statusCode).toBe(200);
  }, 30_000);
});
