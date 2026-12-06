import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import bcrypt from 'bcrypt';
import type { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const template = JSON.parse(readFileSync(new URL('../../frontend/public/teacher-problem-template.json', import.meta.url), 'utf8'));
const path = '/teacher/problems';
const prefix = 'teacher-import-' + randomUUID();
const solution = 'function countVowels(word) { return (word.match(/[aeiou]/gi) || []).length; }';

describe.skipIf(!connection)('teacher problems with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  type Actor = { id: string; name: string; email: string; token: string };
  let teacher: Actor, other: Actor, student: Actor, admin: Actor, unverified: Actor;
  const actorIds: string[] = [];

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use local practice_test.');
    }
    db = createDatabase(connection!);
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'local-teacher-import-test-signing-key',
    }, async (source) => {
      if (source.startsWith('/* memory fixture */')) return { status: 11, stdout: '', stderr: '', compileOutput: '', time: .1, memory: 250_000 };
      let stdout = '';
      runInNewContext(source, { console: { log(value: string) { stdout = String(value); } },
        process: { getBuiltinModule: () => ({ readFileSync: () => '' }) } }, { timeout: 1000 });
      return { status: 3, stdout, stderr: '', compileOutput: '', time: .01, memory: 900 };
    });
    const password = 'teacher-import-integration-only';
    const passwordHash = await bcrypt.hash(password, 4);
    async function actor(name: string, role: UserRole, emailVerified = true): Promise<Actor> {
      const email = prefix + '-' + name + '@practice.test';
      const user = await db.user.create({ data: { email, name, role, emailVerified, passwordHash }, select: { id: true, name: true, email: true } });
      actorIds.push(user.id);
      const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
      expect(login.statusCode).toBe(200);
      return { ...user, token: login.json().accessToken };
    }
    teacher = await actor('teacher', 'TEACHER');
    other = await actor('other', 'TEACHER');
    student = await actor('student', 'STUDENT');
    admin = await actor('admin', 'SUPER_ADMIN');
    unverified = await actor('unverified', 'TEACHER', false);
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    await db.auditLog.deleteMany({ where: { userId: { in: actorIds } } });
    await db.problem.deleteMany({ where: { slug: { startsWith: prefix } } });
    await db.user.deleteMany({ where: { id: { in: actorIds } } });
    await db.$disconnect();
  });

  function request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', route: string, actor: Actor, payload?: object) {
    return app.inject({ method, url: '/api/practice' + route, headers: { authorization: 'Bearer ' + actor.token }, payload });
  }

  function bundle(suffix: string) {
    return { ...template, meta: { ...template.meta, slug: prefix + '-' + suffix } };
  }

  function upload(problems: object[], dryRun = false, actor = teacher) {
    return request('POST', path + '?dryRun=' + dryRun, actor, { problems });
  }

  function contest(slug: string, actor: Actor) {
    return request('POST', '/competitions', actor, {
      title: 'Teacher import contest', kind: 'CONTEST', isPrivate: true,
      startsAt: new Date(Date.now() - 5000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      problemSlugs: [slug],
    });
  }

  it('checks without writing, imports atomically, and reports duplicate and occupied slugs', async () => {
    const valid = bundle('batch');
    const bad = bundle('bad');
    bad.meta.difficulty = 'Expert';
    const slug = valid.meta.slug;
    const preview = await upload([valid], true);
    expect(preview.statusCode).toBe(200);
    expect(preview.json().problems).toEqual([expect.objectContaining({
      slug, ok: true, visibleCases: 2, hiddenCases: 3, excludedLanguages: [],
      languages: expect.arrayContaining(['javascript', 'python', 'cpp', 'c', 'java', 'typescript']),
    })]);
    expect(await db.problem.findUnique({ where: { slug } })).toBeNull();

    const invalid = await upload([valid, bad]);
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().problems).toEqual([
      expect.objectContaining({ slug, ok: true }),
      expect.objectContaining({ slug: bad.meta.slug, ok: false, error: expect.stringContaining('meta.difficulty') }),
    ]);
    expect(await db.problem.findUnique({ where: { slug } })).toBeNull();
    const duplicate = await upload([valid, valid]);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().problems.every((row: { code: string }) => row.code === 'SLUG_USED')).toBe(true);

    const imported = await upload([valid]);
    expect(imported.statusCode).toBe(201);
    const record = await db.problem.findUniqueOrThrow({ where: { slug }, include: { practiceContract: true } });
    expect(record).toMatchObject({
      createdByUserId: teacher.id, isPublished: false, practiceContract: { enabled: true, teacherPrivate: true, contestOnly: true, hiddenSetEnabled: true },
    });
    expect(await db.auditLog.count({ where: { eventType: 'practice_problem_created', userId: teacher.id, resourceId: record.id } })).toBe(1);
    expect((await upload([valid], true)).json().problems[0]).toMatchObject({ ok: false, code: 'SLUG_USED', status: 409 });
    const another = bundle('also-valid');
    const conflict = await upload([another, valid]);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().problems[1]).toMatchObject({ ok: false, code: 'SLUG_USED', status: 409 });
    expect(await db.problem.findUnique({ where: { slug: another.meta.slug } })).toBeNull();
  });

  it('persists an imported checker and uses it and the memory verdict in Run and Submit', async () => {
    const item = bundle('answer-checker');
    item.meta.functionName = 'findPeak';
    item.meta.checker = 'find-peak-element';
    item.starter = {
      java: 'class Solution {\n  public int findPeak(int[] nums) { return 0; }\n}',
      javascript: 'function findPeak(nums) { return 0; }',
    };
    item.testcases = [{ input: { nums: [1, 2, 1, 6, 3] }, expectedOutput: 3 }];
    item.hiddenTestcases = [{ input: { nums: [0, 4, 1, 5, 2] }, expectedOutput: 3 }];
    const slug = item.meta.slug;
    const imported = await upload([item]);
    expect(imported.statusCode, imported.body).toBe(201);
    const record = await db.problem.findUniqueOrThrow({ where: { slug }, include: { practiceContract: true } });
    expect(record.practiceContract?.checker).toBe('find-peak-element');

    const payload = { problemSlug: slug, language: 'javascript', code: 'function findPeak(nums) { return 1; }' };
    const run = await request('POST', '/judge/run', teacher, payload);
    expect(run.json().results).toEqual([expect.objectContaining({ passed: true })]);
    const accepted = await request('POST', '/judge/submit', teacher, { ...payload, requestKey: randomUUID() });
    expect(accepted.json().submission.verdict).toBe('Accepted');
    const memory = { ...payload, code: '/* memory fixture */ ' + payload.code };
    const failedRun = await request('POST', '/judge/run', teacher, memory);
    expect(failedRun.json().results[0]).toMatchObject({ passed: false, error: 'Memory Limit Exceeded' });
    const failedSubmit = await request('POST', '/judge/submit', teacher, { ...memory, requestKey: randomUUID() });
    expect(failedSubmit.json().submission.verdict).toBe('Memory Limit Exceeded');
    expect(await db.practiceSubmission.count({ where: { problemId: record.id, verdict: 'MEMORY_LIMIT_EXCEEDED' } })).toBe(1);
  });

  it('rolls back the rest of a batch when concurrent imports collide', async () => {
    const shared = bundle('collision');
    const left = bundle('collision-left');
    const right = bundle('collision-right');
    const results = await Promise.all([upload([left, shared]), upload([right, shared])]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([201, 409]);
    expect(results.find(({ statusCode }) => statusCode === 409)!.json().problems[1]).toMatchObject({ code: 'SLUG_USED' });
    expect(await db.problem.count({ where: { slug: { startsWith: shared.meta.slug } } })).toBe(2);
  });

  it('requires a verified organizer with unsuspended Practice access', async () => {
    for (const actor of [student, unverified]) {
      expect((await upload([bundle('forbidden')], true, actor)).statusCode).toBe(403);
      expect((await request('GET', path, actor)).statusCode).toBe(403);
      expect((await request('DELETE', path + '/' + prefix + '-batch', actor)).statusCode).toBe(403);
    }
    await db.practiceAccountRestriction.create({ data: { userId: other.id } });
    try {
      expect((await upload([bundle('suspended')], false, other)).json().error).toBe('PRACTICE_ACCESS_SUSPENDED');
    } finally {
      await db.practiceAccountRestriction.delete({ where: { userId: other.id } });
    }
  });

  it('uses the solver and contest judge while keeping private material out of other views', async () => {
    const item = bundle('contest');
    const slug = item.meta.slug;
    expect((await upload([item])).statusCode).toBe(201);
    const detail = (actor: Actor) => request('GET', '/problems/' + slug, actor);
    const mine = await detail(teacher);
    expect(mine.statusCode).toBe(200);
    expect(mine.json().problem.cases).toHaveLength(2);
    expect(mine.body).not.toContain('AEIOU!');
    expect((await detail(other)).statusCode).toBe(404);
    expect((await detail(student)).statusCode).toBe(404);
    expect((await detail(admin)).statusCode).toBe(404);
    expect((await request('GET', '/problems', teacher)).json().problems.some((row: { slug: string }) => row.slug === slug)).toBe(false);

    const attempt = { problemSlug: slug, code: solution, language: 'javascript' };
    expect((await request('POST', '/judge/run', teacher, attempt)).json().results).toHaveLength(2);
    expect((await request('POST', '/judge/submit', teacher, { ...attempt, requestKey: randomUUID() })).json().submission)
      .toMatchObject({ verdict: 'Accepted', passed: 5, total: 5 });
    expect((await request('POST', '/judge/run', other, attempt)).statusCode).toBe(404);
    expect((await request('POST', '/judge/submit', other, { ...attempt, requestKey: randomUUID() })).statusCode).toBe(404);

    async function option(actor: Actor, kind = 'CONTEST') {
      const response = await request('GET', '/competitions/problem-options?kind=' + kind, actor);
      return response.json().problems.find((row: { slug: string }) => row.slug === slug);
    }
    expect(await option(teacher)).toMatchObject({ mine: true, contestOnly: true });
    expect(await option(admin)).toMatchObject({ mine: false, contestOnly: true });
    expect(await option(other)).toBeUndefined();
    expect(await option(student)).toBeUndefined();
    expect(await option(teacher, 'BATTLE')).toBeUndefined();
    expect((await contest(slug, other)).json().error).toBe('COMPETITION_PROBLEM');
    const created = await contest(slug, teacher);
    expect(created.statusCode).toBe(201);
    const { id, joinCode } = created.json();
    expect((await detail(student)).statusCode).toBe(404);
    expect((await request('POST', '/competitions/join-private', student, { invite: joinCode })).statusCode).toBe(200);
    expect((await detail(student)).json().problem.cases).toHaveLength(2);
    const missedHidden = await request('POST', '/judge/submit', student, {
      ...attempt, code: 'function countVowels(word) { return word === "Blue sky" ? 2 : 0; }',
      competitionId: id, requestKey: randomUUID(),
    });
    expect(missedHidden.json().submission).toMatchObject({ verdict: 'Wrong Answer', passed: 2, total: 5 });
    expect(missedHidden.body).not.toContain('AEIOU!');
    expect((await request('POST', '/judge/submit', student, { ...attempt, competitionId: id, requestKey: randomUUID() })).json().submission)
      .toMatchObject({ verdict: 'Accepted', passed: 5 });

    const adminPath = '/admin/problems/' + slug;
    expect((await request('PUT', adminPath + '/approve', teacher)).statusCode).toBe(403);
    expect((await request('PUT', adminPath + '/approve', admin)).json().error).toBe('PROBLEM_IN_USE');
    expect((await request('DELETE', path + '/' + slug, teacher)).json().error).toBe('PROBLEM_IN_USE');
    const pending = (await request('GET', '/admin/problems', admin)).json().problems.find((row: { slug: string }) => row.slug === slug);
    expect(pending).toMatchObject({ teacherPrivate: true, owner: { name: teacher.name, email: teacher.email } });
    await db.practiceCompetition.update({ where: { id }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await detail(other)).statusCode).toBe(404);
    expect((await detail(student)).statusCode).toBe(200);
    expect((await request('DELETE', path + '/' + slug, teacher)).statusCode).toBe(409);
    expect((await request('PUT', adminPath + '/approve', admin)).statusCode).toBe(200);
    expect((await detail(other)).statusCode).toBe(200);
    expect((await request('GET', '/problems', student)).json().problems).toEqual(expect.arrayContaining([expect.objectContaining({ slug })]));
    expect((await request('GET', path, teacher)).json().problems).toEqual(expect.arrayContaining([expect.objectContaining({ slug, status: 'approved', canDelete: false })]));
    expect((await request('DELETE', path + '/' + slug, teacher)).statusCode).toBe(404);
    expect(await db.auditLog.count({ where: { userId: admin.id, eventType: 'practice_problem_approved' } })).toBe(1);
  });

  it('deletes unused private imports only for the owner and protects assessment history', async () => {
    const loose = bundle('unused');
    const pinned = bundle('assessment');
    expect((await upload([loose, pinned])).statusCode).toBe(201);
    const slug = pinned.meta.slug;
    const problem = await db.problem.findUniqueOrThrow({ where: { slug }, select: { id: true } });
    const assessment = await db.practiceAssessment.create({ data: {
      recruiterId: admin.id, candidateId: student.id, title: 'Teacher problem assessment history', durationMinutes: 30,
      problems: { create: { problemId: problem.id, version: 1, position: 0 } },
    } });
    const route = path + '/' + loose.meta.slug;
    expect((await request('GET', path, teacher)).json().problems).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug, status: 'private', canDelete: false }),
      expect.objectContaining({ slug: loose.meta.slug, status: 'private', canDelete: true }),
    ]));
    expect((await request('GET', path, other)).json().problems).toEqual([]);
    expect((await request('DELETE', route, other)).statusCode).toBe(404);
    expect((await request('DELETE', route, teacher)).statusCode).toBe(204);
    expect(await db.problem.findUnique({ where: { slug: loose.meta.slug } })).toBeNull();
    expect(await db.auditLog.count({ where: { userId: teacher.id, eventType: 'practice_problem_deleted' } })).toBe(1);
    expect((await request('PUT', '/admin/problems/' + slug + '/approve', admin)).json().error).toBe('PROBLEM_IN_USE');
    await db.practiceAssessment.update({ where: { id: assessment.id }, data: { finishedAt: new Date() } });
    expect((await request('DELETE', path + '/' + slug, teacher)).json().error).toBe('PROBLEM_IN_USE');
  });
});
