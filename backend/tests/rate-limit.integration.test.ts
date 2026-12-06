import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';
import { seedPractice, fixtureUniversityId } from '../prisma/fixtures.js';
import type { Execute } from '../src/modules/practice/judge.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const redisUrl = process.env.PRACTICE_TEST_REDIS_URL;
const password = 'rate-limit-fixture-only';
const executor: Execute = async () => ({ status: 3, stdout: '0', stderr: '', compileOutput: '', time: 0.01, memory: 900 });

describe.skipIf(!connection)('rate limits', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  let passwordHash: string;
  const created: string[] = [];

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') {
      throw new Error('Use a disposable loopback database named practice_test.');
    }
    db = createDatabase(connection!);
    await seedPractice(db, password);
    // The fixture keeps an existing demo password, so hash this file's password independently.
    passwordHash = await bcrypt.hash(password, 12);
    app = createApp(db, {
      NODE_ENV: 'production', PORT: 5010, DATABASE_URL: connection!,
      JWT_SECRET: 'rate-limit-test-signing-key-with-sufficient-length',
    }, executor);
  }, 15000);

  afterAll(async () => {
    if (created.length) await db?.user.deleteMany({ where: { id: { in: created } } });
    await app?.close();
    await db?.$disconnect();
  });

  it('counts failed logins per email, so one address cannot lock out another from the same IP', async () => {
    const remoteAddress = '127.0.0.61';
    const login = (email: string) => app.inject({
      method: 'POST', url: '/api/auth/login', remoteAddress, payload: { email, password },
    });
    for (let attempt = 1; attempt <= 8; attempt++) {
      expect((await login('a@x.test')).statusCode, 'attempt ' + attempt).toBe(401);
    }
    expect((await login('a@x.test')).statusCode).toBe(429);
    expect((await login('b@x.test')).statusCode).toBe(401);
  });

  it('keys refresh limits by the refresh cookie, so one campus IP does not sign everyone out', async () => {
    const remoteAddress = '127.0.0.64';
    const refresh = (cookie: string) => app.inject({ method: 'POST', url: '/api/auth/refresh', remoteAddress,
      cookies: { refreshToken: cookie } });
    for (let index = 0; index < 40; index++) {
      expect((await refresh(randomUUID() + randomUUID())).statusCode, 'different cookie ' + index).not.toBe(429);
    }
    const shared = randomUUID() + randomUUID();
    for (let attempt = 1; attempt <= 30; attempt++) {
      expect((await refresh(shared)).statusCode, 'attempt ' + attempt).not.toBe(429);
    }
    expect((await refresh(shared)).statusCode).toBe(429);
  });

  it('keeps the per-email login cap after hashing the key', async () => {
    const remoteAddress = '127.0.0.65';
    const email = 'limit-' + randomUUID() + '@x.test';
    const login = () => app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress, payload: { email, password } });
    for (let attempt = 1; attempt <= 8; attempt++) {
      expect((await login()).statusCode, 'attempt ' + attempt).toBe(401);
    }
    expect((await login()).statusCode).toBe(429);
  });

  it('caps mail to one address across different campus IPs', async () => {
    const email = 'mail-cap-' + randomUUID() + '@practice.test';
    const send = (index: number) => app.inject({ method: 'POST', url: '/api/auth/resend-verification',
      remoteAddress: '127.1.0.' + index, payload: { email } });
    for (let index = 1; index <= 5; index++) {
      expect((await send(index)).statusCode, 'address ' + index).toBe(202);
    }
    expect((await send(6)).statusCode).toBe(429);
  });

  it('raises the shared campus ceiling while keeping a per-account login budget', async () => {
    const remoteAddress = '127.1.1.1';
    // Malformed logins exercise the preHandler ceiling without paying a bcrypt comparison.
    const send = (index: number) => app.inject({ method: 'POST', url: '/api/auth/login',
      remoteAddress, payload: { email: 'not-an-email-' + index, password: 'x' } });
    for (let index = 1; index <= 301; index++) {
      expect((await send(index)).statusCode, 'request ' + index).toBe(400);
    }
  }, 120_000);

  it('caps failed logins per account even when every attempt uses a new source address', async () => {
    const email = 'spray-' + randomUUID() + '@practice.test';
    const attempt = (index: number) => app.inject({ method: 'POST', url: '/api/auth/login',
      remoteAddress: '127.2.0.' + index, payload: { email, password } });
    for (let index = 1; index <= 20; index++) {
      expect((await attempt(index)).statusCode, 'attempt ' + index).toBe(401);
    }
    expect((await attempt(21)).statusCode).toBe(429);
  }, 60_000);

  it('bounds rotating link tokens per source address', async () => {
    const remoteAddress = '127.2.1.1';
    const verify = () => app.inject({ method: 'POST', url: '/api/auth/verify-email', remoteAddress,
      payload: { token: randomUUID() } });
    for (let index = 1; index <= 12; index++) {
      expect((await verify()).statusCode, 'token ' + index).not.toBe(429);
    }
    expect((await verify()).statusCode).toBe(429);
  });

  it('treats plus and Gmail-dot aliases as one inbox for the mail ceiling', async () => {
    const local = 'alias' + randomUUID().slice(0, 8);
    const aliases = [local + '@gmail.com', local + '+one@gmail.com', local + '+two@gmail.com',
      local.slice(0, 4) + '.' + local.slice(4) + '@gmail.com',
      local.slice(0, 2) + '.' + local.slice(2, 5) + '.' + local.slice(5) + '+three@gmail.com',
      local + '+four@gmail.com'].map((value) => value.toLowerCase());
    const send = (index: number) => app.inject({ method: 'POST', url: '/api/auth/resend-verification',
      remoteAddress: '127.2.3.' + index, payload: { email: aliases[index - 1] } });
    for (let index = 1; index <= 5; index++) {
      expect((await send(index)).statusCode, 'alias ' + index).toBe(202);
    }
    expect((await send(6)).statusCode).toBe(429);
  });

  it('sets no-store on refresh and revokes the session when a rotated token is replayed', async () => {
    const remoteAddress = '127.2.4.1';
    const email = 'refresh-reuse-' + randomUUID() + '@practice.test';
    const user = await db.user.create({ data: {
      email, name: 'Refresh Reuse', role: 'STUDENT', passwordHash, emailVerified: true,
    } });
    created.push(user.id);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress,
      payload: { email, password } });
    expect(login.statusCode).toBe(200);
    const userId = login.json().user.id as string;
    const cookie = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0]! : value ?? '').split(';')[0]!.replace(/^[^=]*=/, '');
    const original = cookie(login.headers['set-cookie']);
    expect(original.split('.')).toHaveLength(3);
    const refresh = (value: string) => app.inject({ method: 'POST', url: '/api/auth/refresh', remoteAddress,
      cookies: { refreshToken: value } });
    const rotated = await refresh(original);
    expect(rotated.statusCode).toBe(200);
    expect(rotated.headers['cache-control']).toBe('no-store');
    const replacement = cookie(rotated.headers['set-cookie']);
    expect(replacement).not.toBe(original);
    expect((await refresh(original)).statusCode).toBe(401);
    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect((await refresh(replacement)).statusCode).toBe(401);
  });

  it('rate-limits the unauthenticated health probe', async () => {
    const remoteAddress = '127.2.5.1';
    const health = () => app.inject({ method: 'GET', url: '/api/practice/health', remoteAddress });
    for (let index = 1; index <= 60; index++) {
      expect((await health()).statusCode, 'probe ' + index).toBe(200);
    }
    expect((await health()).statusCode).toBe(429);
  }, 60_000);

  it('refresh does not count against the shared auth ceiling', async () => {
    const remoteAddress = '127.1.2.1';
    const refresh = (cookie: string) => app.inject({ method: 'POST', url: '/api/auth/refresh', remoteAddress,
      cookies: { refreshToken: cookie } });
    for (let index = 0; index < 350; index++) {
      expect((await refresh(randomUUID() + randomUUID())).statusCode, 'refresh ' + index).not.toBe(429);
    }
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress,
      payload: { email: 'refresh-ceiling-' + randomUUID() + '@x.test', password } });
    expect(login.statusCode).toBe(401);
  }, 120_000);

  it('counts judge runs per signed-in user, so two learners behind one IP do not share the cap', async () => {
    const remoteAddress = '127.0.0.62';
    for (const label of ['one', 'two']) {
      const email = 'rate-limit-' + label + '-' + randomUUID() + '@practice.test';
      const user = await db.user.create({ data: {
        email, name: 'Rate Limit ' + label, role: 'STUDENT', passwordHash, emailVerified: true,
      } });
      created.push(user.id);
      const session = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress, payload: { email, password } });
      expect(session.statusCode).toBe(200);
      const headers = { authorization: 'Bearer ' + session.json().accessToken };
      for (let attempt = 1; attempt <= 10; attempt++) {
        const response = await app.inject({ method: 'POST', url: '/api/practice/judge/run', remoteAddress, headers,
          payload: { problemSlug: 'count-above', language: 'javascript', code: 'return-zero' } });
        expect(response.statusCode, label + ' attempt ' + attempt).toBe(200);
      }
    }
  });

  it('caps the new Problem Bank, exam and admin mutations per signed-in user', async () => {
    const remoteAddress = '127.0.0.66';
    async function member(role: 'STUDENT' | 'TEACHER' | 'ADMIN', email: string) {
      const user = await db.user.create({ data: {
        email, name: 'Mutation Limit ' + role, role, passwordHash, emailVerified: true, approvalStatus: 'APPROVED',
        ...(role === 'TEACHER' && { teacher: { create: { universityId: fixtureUniversityId } } }),
        ...(role === 'ADMIN' && { adminProfile: { create: { universityId: fixtureUniversityId } } }),
      } });
      created.push(user.id);
      const session = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress, payload: { email, password } });
      expect(session.statusCode).toBe(200);
      return { authorization: 'Bearer ' + session.json().accessToken };
    }
    const call = (method: 'POST' | 'PUT', url: string, headers: Record<string, string>, payload: object) =>
      app.inject({ method, url, remoteAddress, headers, payload });
    const teacher = await member('TEACHER', 'mutation-limit-teacher-' + randomUUID() + '@practice.test');
    for (let attempt = 1; attempt <= 6; attempt++) {
      expect((await call('POST', '/api/practice/problem-bank/import', teacher, { problems: [] })).statusCode,
        'problem bank attempt ' + attempt).toBe(400);
    }
    expect((await call('POST', '/api/practice/problem-bank/import', teacher, { problems: [] })).statusCode).toBe(429);
    const admin = await member('ADMIN', 'mutation-limit-admin-' + randomUUID() + '@practice.test');
    for (let attempt = 1; attempt <= 30; attempt++) {
      const response = await call('PUT', '/api/practice/admin/users/' + randomUUID(), admin, { name: 'renamed' });
      expect(response.statusCode, 'admin write attempt ' + attempt).toBe(404);
    }
    expect((await call('PUT', '/api/practice/admin/users/' + randomUUID(), admin, { name: 'renamed' })).statusCode).toBe(429);
    const student = await member('STUDENT', 'mutation-limit-student-' + randomUUID() + '@practice.test');
    for (let attempt = 1; attempt <= 30; attempt++) {
      const response = await call('POST', '/api/practice/exams/' + randomUUID() + '/start', student, {});
      expect(response.statusCode, 'exam start attempt ' + attempt).toBe(404);
    }
    expect((await call('POST', '/api/practice/exams/' + randomUUID() + '/start', student, {})).statusCode).toBe(429);
  }, 30_000);

  it.skipIf(!redisUrl)('stores limiter counters in Redis when REDIS_URL is configured', async () => {
    const email = 'rate-limit-redis-' + randomUUID() + '@practice.test';
    const warmEmail = 'rate-limit-warm-' + randomUUID() + '@practice.test';
    const remoteAddress = '127.0.0.63';
    const redisApp = createApp(db, {
      NODE_ENV: 'production', PORT: 5010, DATABASE_URL: connection!, REDIS_URL: redisUrl,
      JWT_SECRET: 'rate-limit-test-signing-key-with-sufficient-length',
    }, executor);
    const client = new Redis(redisUrl!, { lazyConnect: true, maxRetriesPerRequest: 1 });
    try {
      await client.connect();
      const written = () => client.keys('codeclub:rl:*127.0.0.63*');
      const attempt = (address = email) => redisApp.inject({ method: 'POST', url: '/api/auth/login', remoteAddress,
        payload: { email: address, password } });
      // The limiter client refuses commands until it is connected; keep sending until a counter lands in Redis.
      await attempt(warmEmail);
      await vi.waitFor(async () => {
        if (!(await written()).length) await attempt(warmEmail);
        expect((await written()).length).toBeGreaterThan(0);
      }, { timeout: 10_000, interval: 100 });
      for (let index = 0; index < 8; index++) expect((await attempt()).statusCode).toBe(401);
      expect((await attempt()).statusCode).toBe(429);
      const keys = await written();
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.every((key) => !key.includes('@'))).toBe(true);
      await client.del(...keys);
    } finally {
      await redisApp.close();
      client.disconnect();
    }
  }, 20_000);
});
