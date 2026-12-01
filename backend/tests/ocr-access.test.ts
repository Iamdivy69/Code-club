import { generateKeyPairSync, randomUUID, createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { downloadActivityReport } from '../src/modules/billing/policy.js';
import { readConfig } from '../src/config.js';
import { tokenHash } from '../src/auth/sessions.js';
import { completionConnection } from '../src/modules/ai/structured-completion.js';
import { notificationInbox, notify } from '../src/modules/notifications/service.js';
import { awardAssessmentSolve } from '../src/modules/placement/assessment.js';
import { billingRoutes } from '../src/modules/billing/routes.js';
import { progressResetRoutes } from '../src/modules/admin/progress-reset.js';
import { reportPeriod } from '../src/modules/placement/readiness.js';
import { errorDiagnostic } from '../src/diagnostics.js';

const actor = randomUUID();
const userId = randomUUID();
const asDb = (value: unknown) => value as PrismaClient;
afterEach(() => vi.unstubAllEnvs());
function env() {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused/unused');
  vi.stubEnv('JWT_SECRET', 'test-only-secret-at-least-32-characters');
  for (const name of ['JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY', 'FRONTEND_URL', 'PRACTICE_API_HOST', 'PRACTICE_PUBLIC_SIGNUP_ENABLED', 'PRACTICE_ACCOUNT_EMAIL_ENABLED', 'PRACTICE_TRUST_PROXY_HOPS', 'JUDGE0_API_URL', 'JUDGE0_QUEUE_MODE', 'EMAIL_ENABLED']) vi.stubEnv(name, '');
}
function keys() {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  return { privateKey: Buffer.from(pair.privateKey).toString('base64'), publicKey: Buffer.from(pair.publicKey).toString('base64') };
}
it('normalizes blank optional env values and rejects invalid proxy hops and non-origin frontend URLs', () => {
  env();
  expect(readConfig().PRACTICE_API_HOST).toBeUndefined();
  for (const value of ['javascript:alert(1)', 'https://app.test/subpath', 'https://user:pass@app.test', 'https://app.test/?key=secret']) {
    vi.stubEnv('FRONTEND_URL', value); expect(() => readConfig()).toThrow();
  }
  vi.stubEnv('FRONTEND_URL', 'https://app.test'); vi.stubEnv('PRACTICE_TRUST_PROXY_HOPS', '1');
  expect(readConfig().PRACTICE_TRUST_PROXY_HOPS).toBe(1);
  vi.stubEnv('PRACTICE_TRUST_PROXY_HOPS', '6'); expect(() => readConfig()).toThrow();
});
it('validates RSA signing pairs at startup and peppers refresh hashes with private material', () => {
  env(); const pair = keys();
  vi.stubEnv('JWT_SECRET', ''); vi.stubEnv('JWT_PRIVATE_KEY', pair.privateKey); vi.stubEnv('JWT_PUBLIC_KEY', pair.publicKey);
  const config = readConfig();
  expect(tokenHash('refresh', config)).toBe(createHash('sha256').update('refresh:' + Buffer.from(pair.privateKey, 'base64').toString()).digest('hex'));
  expect(tokenHash('refresh', config)).not.toBe(createHash('sha256').update('refresh:' + Buffer.from(pair.publicKey, 'base64').toString()).digest('hex'));
  vi.stubEnv('JWT_PUBLIC_KEY', keys().publicKey); expect(() => readConfig()).toThrow();
  vi.stubEnv('JWT_PRIVATE_KEY', 'malformed'); expect(() => readConfig()).toThrow();
});
it('rejects whitespace AI credentials and invalid report dates and redacts diagnostic messages', () => {
  expect(completionConnection('https://provider.test', '   ', 'model', false)).toBeNull();
  expect(completionConnection('https://provider.test', 'key', '   ', false)).toBeNull();
  expect(completionConnection('https://provider.test', ' key ', ' model ', false)?.key).toBe('key');
  expect(() => reportPeriod('invalid', 'also-invalid')).toThrow(/date range/);
  expect(errorDiagnostic(Object.assign(new Error('secret database URL'), { code: 'EADDRINUSE' }))).toEqual({ kind: 'Error', code: 'EADDRINUSE' });
});
it('deduplicates and batches notification audiences and rejects foreign cursors', async () => {
  const createMany = vi.fn(async ({ data }) => ({ count: data.length }));
  const db = asDb({ practiceNotification: { createMany, findFirst: vi.fn(async () => null) } });
  const audience = Array.from({ length: 1001 }, (_, index) => String(index));
  expect(await notify(db, [...audience, audience[0]!], { title: 'Class', message: 'Due soon', link: '/practice/placement' })).toBe(1001);
  expect(createMany.mock.calls.map(([arg]) => arg.data.length)).toEqual([1000, 1]);
  await expect(notificationInbox(db).list(userId, { limit: 25, unread: false, before: randomUUID() })).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_NOTIFICATION_CURSOR' });
});
it('does not report an existing assessment solve as newly awarded', async () => {
  const tx = { $queryRaw: vi.fn(async () => [{ started_at: new Date(), finished_at: null, duration_minutes: 60 }]), practiceAssessmentSolve: { createMany: vi.fn(async () => ({ count: 0 })) } };
  expect(await awardAssessmentSolve(tx as unknown as Prisma.TransactionClient, randomUUID(), userId, randomUUID(), randomUUID())).toBe(false);
});
it('paginates complete membership histories and scopes the cursor to the looked-up account', async () => {
  const grants = Array.from({ length: 51 }, () => ({ id: randomUUID() }));
  const findMany = vi.fn(async () => grants);
  const db = asDb({ user: { findFirst: vi.fn(async () => ({ id: actor })), findUnique: vi.fn(async () => ({ id: userId, name: 'Learner' })) }, practiceMembershipGrant: { findMany, findFirst: vi.fn(async () => null) } });
  const app = Fastify(); await app.register(billingRoutes, { db, authenticate: async () => ({ id: actor, name: 'Admin', email: 'admin@test.test', role: 'SUPER_ADMIN' }) });
  try {
    const page = await app.inject({ method: 'POST', url: '/admin/lookup', payload: { email: 'learner@test.test' } });
    expect(page.statusCode).toBe(200); expect(page.json().grants).toHaveLength(50); expect(page.json().next).toBe(grants[49]!.id);
    const invalid = await app.inject({ method: 'POST', url: '/admin/lookup', payload: { email: 'learner@test.test', before: randomUUID() } });
    expect(invalid.statusCode).toBe(400); expect(findMany).toHaveBeenCalledTimes(1);
  } finally { await app.close(); }
});
it('binds reset replay to both original digest and reason', async () => {
  const digest = 'a'.repeat(64);
  const tx = { user: { findFirst: vi.fn(async () => ({ id: actor })) }, $queryRaw: vi.fn(), practiceProgressReset: { findUnique: vi.fn(async () => ({ userId, actorId: actor, snapshot: { digest, reason: 'Original reason' } })) } };
  const db = asDb({ $transaction: async (operation: (value: unknown) => unknown) => operation(tx) });
  const app = Fastify(); await app.register(progressResetRoutes, { db, authenticate: async () => ({ id: actor, name: 'Admin', email: 'admin@test.test', role: 'SUPER_ADMIN' }) });
  try {
    for (const changed of [{ digest: 'b'.repeat(64), reason: 'Original reason' }, { digest, reason: 'Different reason' }]) {
      const response = await app.inject({ method: 'POST', url: `/admin/accounts/${userId}/reset`, payload: { requestKey: randomUUID(), confirmation: 'RESET PRACTICE', ...changed } });
      expect(response.statusCode).toBe(409);
    }
  } finally { await app.close(); }
});

it('uses configured proxy hops for client identity and ignores forwarding headers by default', async () => {
  env();
  for (const hops of [undefined, 1]) {
    const app = createApp(asDb({}), { ...readConfig(), PRACTICE_TRUST_PROXY_HOPS: hops });
    app.get('/fixture-ip', async request => ({ ip: request.ip }));
    try {
      const response = await app.inject({ url: '/fixture-ip', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '203.0.113.9' } });
      expect(response.json().ip).toBe(hops ? '203.0.113.9' : '127.0.0.1');
    } finally { await app.close(); }
  }
});
it('regenerates malformed cached activity reports without consuming another monthly download', async () => {
  const requestKey = randomUUID();
  const update = vi.fn(async () => ({}));
  const tx = { $queryRaw: vi.fn(), practiceMembershipGrant: { findFirst: vi.fn(async () => null) },
    practiceProfileDownload: { findUnique: vi.fn(async () => ({ month: new Date().toISOString().slice(0, 7), requestKey, snapshot: { legacy: true } })), update },
    user: { findUniqueOrThrow: vi.fn(async () => ({ name: 'Learner', practiceProfile: null, practiceProgress: [] })) } };
  const db = asDb({ $transaction: async (operation: (value: unknown) => unknown) => operation(tx) });
  expect(await downloadActivityReport(db, userId, true, requestKey)).toMatchObject({ name: 'Learner', solved: 0, handle: null });
  expect(update).toHaveBeenCalledTimes(1);
});
it('shows revoked public proofs in the reset preview and invalidates a stale preview when its proof changes', async () => {
  let proof: unknown = null;
  const tx = { user: { findFirst: vi.fn(async () => ({ id: userId, email: 'learner@test.test' })) },
    practiceProgress: { findMany: vi.fn(async () => []) }, practiceSubmission: { count: vi.fn(async () => 2) }, practiceCertificate: { count: vi.fn(async () => 1) },
    practiceProgressEpoch: { findUnique: vi.fn(async () => null) }, practiceProfileProof: { findUnique: vi.fn(async () => proof) } };
  const app = Fastify(); await app.register(progressResetRoutes, { db: asDb(tx), authenticate: async () => ({ id: actor, name: 'Admin', email: 'admin@test.test', role: 'SUPER_ADMIN' }) });
  try {
    const before = (await app.inject(`/admin/accounts/${userId}/reset-preview`)).json();
    proof = { id: randomUUID(), signedAt: new Date(), digest: 'signed-data' };
    const after = (await app.inject(`/admin/accounts/${userId}/reset-preview`)).json();
    expect(before.profileProofsRevoked).toBe(0); expect(after.profileProofsRevoked).toBe(1);
    expect(after.digest).not.toBe(before.digest); expect(after.retainedSubmissions).toBe(2); expect(after.retainedCertificates).toBe(1);
  } finally { await app.close(); }
});
