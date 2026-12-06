import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcrypt';
import { createApp } from '../backend/src/app.js';
import { createDatabase } from '../backend/src/database.js';
import { judge0, type Execute } from '../backend/src/modules/practice/judge.js';

const code = 'function echo(value) { return value; }';
const password = 'local-exam-load-password';
const api = '/api/practice/exams';

function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((left, right) => left - right);
  return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1]! * 10) / 10;
}

const privateIpv4 = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

/** Refuse any judge that is not the loopback Codebox or a private-network instance. */
export function assertLocalJudge(value: string) {
  const target = new URL(value);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
    !(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || privateIpv4.test(target.hostname))) {
    throw new Error('The real-judge load test only runs against loopback or a private-network judge, never a public one.');
  }
  return target;
}

export type JudgeTarget = { url: string; token?: string; timeoutMs?: number };

export async function runExamLoadTest(connection: string, count: number, options: { judge?: JudgeTarget } = {}) {
  const url = new URL(connection);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
    throw new Error('Use the local practice_test database.');
  }
  if (!Number.isInteger(count) || count < 1 || count > 600) throw new Error('Choose between 1 and 600 candidates.');
  let judge: Execute | undefined;
  if (options.judge) {
    assertLocalJudge(options.judge.url);
    if (!options.judge.token) {
      throw new Error('Set QA_JUDGE_TOKEN or JUDGE0_API_KEY to the local Codebox X-Auth-Token for real-judge mode.');
    }
    judge = judge0(options.judge.url, options.judge.token, { timeoutMs: options.judge.timeoutMs ?? 60_000 });
  }
  const tag = 'exam-load-' + randomUUID();
  const observer = createDatabase(connection);
  url.searchParams.set('application_name', tag);
  const db = createDatabase(url.toString());
  let judgeCalls = 0;
  let judgeErrors = 0;
  const execute: Execute = async (source, language, stdin, priority) => {
    judgeCalls += 1;
    try {
      if (judge) return await judge(source, language, stdin, priority);
      await delay(2);
      return { status: 3, stdout: '1', stderr: '', compileOutput: '', time: .001, memory: 1024 };
    } catch (error) {
      judgeErrors += 1;
      throw error;
    }
  };
  const app = createApp(db, { NODE_ENV: 'test', PORT: 5010, DATABASE_URL: url.toString(), JWT_SECRET: 'exam-load-local-only-signing-secret' }, execute);
  const universityId = randomUUID(), teacherId = randomUUID(), classId = randomUUID(), problemId = randomUUID();
  const students = Array.from({ length: count }, (_, i) => ({ id: randomUUID(), email: tag + '-' + i + '@example.test' }));
  const actorIds = [teacherId, ...students.map(({ id }) => id)];
  const email = tag + '@example.test';
  const timings = new Map<string, number[]>();
  let peakConnections = 0;
  let peakActiveConnections = 0;
  let monitor: Promise<void> | undefined;
  let monitoring = true;
  const sample = async () => {
    const [stats] = await observer.$queryRaw<{ total: number; active: number }[]>`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE state = 'active')::int AS active
      FROM pg_stat_activity WHERE datname = current_database() AND application_name = ${tag}
    `;
    peakConnections = Math.max(peakConnections, stats?.total ?? 0);
    peakActiveConnections = Math.max(peakActiveConnections, stats?.active ?? 0);
  };

  async function request(method: 'GET' | 'POST' | 'PUT', path: string, token?: string, payload?: object, timing?: string) {
    const start = performance.now();
    const response = await app.inject({ method, url: path, headers: token ? { authorization: 'Bearer ' + token } : undefined, payload });
    if (response.statusCode >= 400) {
      const text = response.body ?? '';
      let detail = text;
      try {
        const parsed = JSON.parse(text) as { error?: unknown };
        if (typeof parsed.error === 'string') detail = parsed.error;
      } catch { /* A non-JSON error body is still useful as text. */ }
      throw new Error(method + ' ' + (timing ?? path) + ' returned ' + response.statusCode + ' (' + detail + ').');
    }
    if (timing) {
      const entries = timings.get(timing) ?? [];
      entries.push(performance.now() - start);
      timings.set(timing, entries);
    }
    return response.json();
  }
  const login = async (address: string) => (await request('POST', '/api/auth/login', undefined, { email: address, password })).accessToken as string;
  try {
    const passwordHash = await bcrypt.hash(password, 4);
    await db.university.create({ data: { id: universityId, name: tag, emailDomains: [] } });
    await db.user.createMany({ data: [
      { id: teacherId, email, name: 'Load teacher', passwordHash, role: 'TEACHER', emailVerified: true },
      ...students.map((student) => ({ ...student, name: 'Load candidate', passwordHash, role: 'STUDENT' as const, emailVerified: true })),
    ] });
    await db.teacher.create({ data: { userId: teacherId, universityId } });
    await db.student.createMany({ data: students.map(({ id }, index) => ({ userId: id, universityId, registerNumber: String(index + 1), degree: 'CS', batch: '2026' })) });
    await db.class.create({ data: { id: classId, universityId, primaryTeacherId: teacherId, name: 'Load class', code: tag.slice(0, 40), degree: 'CS', batch: '2026' } });
    await db.classStudent.createMany({ data: students.map(({ id }) => ({ studentId: id, classId })) });
    await db.problem.create({ data: {
      id: problemId, slug: tag, title: 'Load echo', topic: 'Arrays', difficulty: 'EASY', description: 'Return the input.',
      starterCode: { javascript: code }, isPublished: true,
      practiceContract: { create: { functionName: 'echo', parameterOrder: ['value'], enabled: true, cases: { create: [
        { position: 0, hidden: false, inputJson: '{"value":1}', expectedOutputJson: '1' },
        ...Array.from({ length: 5 }, (_, position) => ({ position, hidden: true, inputJson: '{"value":1}', expectedOutputJson: '1' })),
      ] } } },
    } });
    const teacher = await login(email);
    const tokens: string[] = [];
    for (let offset = 0; offset < count; offset += 30) {
      tokens.push(...await Promise.all(students.slice(offset, offset + 30).map((student) => login(student.email))));
    }
    const { id } = await request('POST', api + '/staff', teacher, {
      classIds: [classId], problems: [{ slug: tag, marks: 10 }], title: 'Concurrent load exam',
      startsAt: new Date(Date.now() - 1_000).toISOString(),
      endsAt: new Date(Date.now() + (judge ? 30 : 10) * 60_000).toISOString(),
      durationMinutes: judge ? 15 : 5, lateJoinMinutes: 2, allowedLanguages: ['javascript'],
    });
    await request('POST', api + '/staff/' + id + '/schedule', teacher);
    const exam = api + '/' + id;
    const problem = exam + '/problems/' + problemId;
    monitor = (async () => {
      while (monitoring) {
        await sample();
        await delay(20);
      }
    })();
    const started = performance.now();
    const poll = (async () => {
      while (monitoring) {
        await request('GET', api + '/staff/' + id + '/live', teacher, undefined, 'dashboard');
        if (monitoring) await delay(250);
      }
    })();
    try {
      await Promise.all(tokens.map((token) => request('GET', exam + '/lobby', token, undefined, 'lobby')));
      await Promise.all(tokens.map((token) => request('POST', exam + '/start', token, {}, 'start')));
      await Promise.all(tokens.map((token) => request('PUT', problem + '/draft', token, { code, language: 'javascript' }, 'autosave')));
      await Promise.all(tokens.map((token) => request('POST', problem + '/submit', token,
        { code, language: 'javascript', requestKey: randomUUID() }, 'submitAdmission')));
      const admittedMs = Math.round(performance.now() - started);
      const drainTimeout = judge ? 15 * 60_000 : 120_000;
      // The exam worker retries transient judge failures; allow a small error budget instead of
      // aborting the whole run on the first one.
      const errorBudget = Math.max(3, Math.ceil(count * 0.05));
      while (await observer.practiceSubmission.count({ where: { examId: id } }) < count) {
        if (performance.now() - started > drainTimeout) throw new Error('The grading queue did not drain in the allowed time.');
        if (judgeErrors > errorBudget) throw new Error('Grading stopped after too many judge errors.');
        await delay(100);
      }
      // A failure can happen in the final sweep after the drain condition is met.
      if (judgeErrors > errorBudget) throw new Error('Grading stopped after too many judge errors.');
      if (!judge && judgeCalls !== count * 6) throw new Error('Unexpected number of fake judge calls.');
      const summary = (fraction: number) => Object.fromEntries([...timings].map(([key, samples]) => [key, percentile(samples, fraction)]));
      return { candidates: count, judge: Boolean(judge), p50Ms: summary(.5), p95Ms: summary(.95),
        peakConnections, peakActiveConnections, admittedMs, allGradedMs: Math.round(performance.now() - started), judgeCalls, judgeErrors };
    } finally {
      monitoring = false;
      await poll;
    }
  } finally {
    monitoring = false;
    await monitor?.catch(() => undefined);
    // Run every cleanup step even if one fails, then surface the first failure.
    const failures: unknown[] = [];
    for (const step of [
      () => app.close(),
      () => db.practiceExam.deleteMany({ where: { universityId } }),
      () => db.auditLog.deleteMany({ where: { userId: teacherId } }),
      () => db.class.deleteMany({ where: { id: classId } }),
      () => db.problem.deleteMany({ where: { id: problemId } }),
      () => db.user.deleteMany({ where: { id: { in: actorIds } } }),
      () => db.university.deleteMany({ where: { id: universityId } }),
      () => db.$disconnect(),
      () => observer.$disconnect(),
    ]) {
      try { await step(); } catch (failure) { failures.push(failure); }
    }
    if (failures.length) throw failures[0];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const connection = process.env.PRACTICE_TEST_DATABASE_URL;
  if (!connection) throw new Error('Set PRACTICE_TEST_DATABASE_URL for local practice_test.');
  const args = process.argv.slice(2);
  const realJudge = args.includes('--judge');
  const ci = args.includes('--ci');
  const count = Number(args.find((value) => /^\d+$/.test(value)) ?? (ci ? 6 : 300));
  const target = realJudge ? {
    url: process.env.QA_JUDGE_URL ?? 'http://127.0.0.1:3000/submissions',
    token: process.env.QA_JUDGE_TOKEN ?? process.env.JUDGE0_API_KEY,
  } : undefined;
  console.log(JSON.stringify(await runExamLoadTest(connection, count, target ? { judge: target } : {}), null, 2));
}
