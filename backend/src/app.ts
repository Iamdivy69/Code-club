import { createHash } from 'node:crypto';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { Redis } from 'ioredis';
import type { PrismaClient } from '@prisma/client';
import { z, ZodError } from 'zod';
import type { Config } from './config.js';
import { AppError } from './errors.js';
import { makeSessions, sessionDays } from './auth/sessions.js';
import type { Execute } from './modules/practice/judge.js';
import { attachPracticeExecutor } from './execution.js';
import { practicePlatform } from './platform.js';
import { createStandaloneAccount, signupInput } from './auth/signup.js';
import { emailAddress } from './auth/account-state.js';
import { accountRecovery, resetPasswordInput, verifyEmailInput } from './auth/recovery.js';
import { smtpDelivery, type MailDelivery } from './modules/notifications/smtp.js';
import { googleProvider, type GoogleProvider } from './auth/google-provider.js';
import { registerGoogleSignIn } from './auth/google-sign-in.js';
import { executionPolicy, loadReleasedCatalogue } from './modules/practice/execution-policy.js';

const loginInput = z.object({ email: emailAddress, password: z.string().min(1).max(72) });
const emailInput = z.strictObject({ email: emailAddress });
const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32);
const bodyField = (request: FastifyRequest, field: string) =>
  String((request.body as Record<string, unknown> | undefined)?.[field] ?? '').trim().toLowerCase().slice(0, 254);
// Collapse plus-addresses (and Gmail dots) so aliases of one inbox share a mail ceiling.
const inboxField = (request: FastifyRequest) => {
  const address = bodyField(request, 'email');
  const at = address.lastIndexOf('@');
  if (at <= 0) return address;
  const domain = address.slice(at + 1);
  let local = address.slice(0, at).split('+')[0]!;
  if (domain === 'gmail.com' || domain === 'googlemail.com') local = local.replaceAll('.', '');
  return local + '@' + domain;
};
const byEmail = (request: FastifyRequest) => 'email:' + request.ip + ':' + digest(bodyField(request, 'email'));
// Link tokens are attacker-chosen, so a per-token bucket can be rotated away. Bound link
// consumption per source address instead (the tokens themselves are single-use and hashed).
const byToken = (request: FastifyRequest) => 'token-ip:' + request.ip;
const requestLinkLimit = { config: { rateLimit: { max: 5, timeWindow: '15 minutes', keyGenerator: byEmail } } };
const consumeLinkLimit = { config: { rateLimit: { max: 12, timeWindow: '15 minutes', keyGenerator: byToken } } };

const ceilingScript = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return current
`;

/**
 * A fixed-window counter that does not go through @fastify/rate-limit. That plugin marks a
 * request once and skips every further limiter, so adding a second limiter to a route that
 * already has a config limit would silently disable the config limit.
 */
function fixedWindow(redis: Redis | undefined, limit: number, windowMs: number) {
  const local = new Map<string, { count: number; expires: number }>();
  return async (key: string) => {
    if (redis) {
      try {
        return Number(await redis.eval(ceilingScript, 1, 'codeclub:rl-extra:' + key, windowMs)) <= limit;
      } catch {
        return true;
      }
    }
    const now = Date.now();
    if (local.size > 10_000) {
      for (const [entry, row] of local) if (row.expires <= now) local.delete(entry);
      // Keep the fallback bounded even when every remaining entry is live.
      while (local.size > 20_000) {
        const oldest = local.keys().next().value;
        if (oldest === undefined) break;
        local.delete(oldest);
      }
    }
    const row = local.get(key);
    if (!row || row.expires <= now) {
      local.set(key, { count: 1, expires: now + windowMs });
      return true;
    }
    row.count += 1;
    return row.count <= limit;
  };
}

export function createApp(db: PrismaClient, config: Config, overrideExecute?: Execute, overrideMail?: MailDelivery,
  overrideGoogle?: GoogleProvider) {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : {
      serializers: {
        req(request: FastifyRequest) {
          const version = request.headers['accept-version'];
          return { method: request.method,
            url: request.url.split('?', 1)[0],
            version: typeof version === 'string' ? version : undefined, host: request.host,
            remoteAddress: request.ip, remotePort: request.socket?.remotePort };
        },
      },
    },
    bodyLimit: 300_000,
    trustProxy: config.PRACTICE_TRUST_PROXY_HOPS ? (_address, hop) => hop < config.PRACTICE_TRUST_PROXY_HOPS! : false,
  });
  const executor = attachPracticeExecutor(app, config, overrideExecute);
  const mailEnabled = config.PRACTICE_ACCOUNT_EMAIL_ENABLED === 'true';
  if (mailEnabled && (config.EMAIL_ENABLED ?? process.env.EMAIL_ENABLED) !== 'true' && !overrideMail) throw new Error('Enable SMTP email for standalone account links.');
  const mail = overrideMail ?? (mailEnabled ? smtpDelivery(process.env, config.NODE_ENV === 'production') : undefined);
  // An explicit flag always wins; only an absent flag falls back to "open outside production".
  const allowSignup = config.PRACTICE_PUBLIC_SIGNUP_ENABLED === 'true'
    || (config.NODE_ENV !== 'production' && config.PRACTICE_PUBLIC_SIGNUP_ENABLED === undefined);
  const signupEnabled = allowSignup && (config.NODE_ENV !== 'production' || Boolean(mail));
  const google = overrideGoogle ?? googleProvider(config);
  const auth = makeSessions(db, config, Boolean(mail));
  const recovery = accountRecovery(db, mail);
  // Loaded once: a configured allowlist that cannot be read or validated must stop startup.
  const policy = executionPolicy(config.PRACTICE_RELEASED_CATALOGUE_FILE
    ? loadReleasedCatalogue(config.PRACTICE_RELEASED_CATALOGUE_FILE) : undefined);
  async function sendLink(kind: Parameters<typeof recovery.sendLink>[0], email: string) {
    try { await recovery.sendLink(kind, email); }
    catch { app.log.warn({ kind }, 'Account email could not be delivered'); }
  }
  const cookieName = 'refreshToken';
  const byRefreshCookie = (request: FastifyRequest) => {
    const value = request.cookies?.[cookieName];
    if (!value) return 'refresh-ip:' + request.ip;
    // A refresh token rotates on every successful call. Bucket by the session claim inside it so
    // an honest client keeps one bucket while arbitrary tokens still fall back to their digest.
    try {
      const claims = JSON.parse(Buffer.from(value.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sessionId?: unknown };
      if (typeof claims.sessionId === 'string' && claims.sessionId) return 'refresh-session:' + claims.sessionId;
    } catch { /* Fall back to the digest for an opaque or malformed token. */ }
    return 'refresh:' + digest(value);
  };
  const cookieOptions = {
    path: '/', httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax',
  } as const;
  function setSessionCookie(reply: FastifyReply, value: string) {
    reply.setCookie(cookieName, value, { ...cookieOptions, maxAge: sessionDays * 86_400 });
  }
  app.register(cookie);
  app.register(helmet);
  const limiterRedis = config.REDIS_URL
    ? new Redis(config.REDIS_URL, { connectTimeout: 2_000, commandTimeout: 2_000, maxRetriesPerRequest: 1, enableOfflineQueue: false })
    : undefined;
  if (limiterRedis) {
    limiterRedis.on('error', (error) => { app.log.warn({ err: error }, 'Rate-limit Redis error'); });
    app.addHook('onClose', async () => { limiterRedis.disconnect(); });
  }
  app.register(rateLimit, {
    global: false,
    hook: 'preHandler',            // body is parsed, so per-email keys work
    redis: limiterRedis,
    skipOnError: true,             // if Redis is down, allow the request instead of failing it
    nameSpace: 'codeclub:rl:',
    keyGenerator: (request) => {
      const userId = auth.accessUserId(request);
      // An invalid or expired token is keyed by address: keying it by its own digest would give every
      // forged token a fresh bucket and bypass the limiter entirely.
      return userId ? 'user:' + userId : 'ip:' + request.ip;
    },
    // The integration suite issues far more requests per minute than a person can.
    // The dedicated rate-limit test runs with NODE_ENV=production to exercise the limiter.
    allowList: () => config.NODE_ENV === 'test',
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Check the submitted fields.' });
    }
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    }
    const status = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode : 500;
    if (status === 429) return reply.code(429).send({ error: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.' });
    // Any other 4xx (framework/plugin errors) is a client problem, not a server fault.
    if (status >= 400 && status < 500) return reply.code(status).send({ error: 'BAD_REQUEST', message: 'The request could not be read.' });
    // Log the whole error so pino records message, stack and cause for production incidents.
    request.log.error({ err: error }, 'Request failed');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'The request failed. Please try again.' });
  });

  // Routes live in their own plugin so @fastify/rate-limit (registered above) sees them:
  // an onRoute hook only applies to routes registered after the plugin has loaded.
  app.register(async (routes) => {
    // Per-IP ceiling for account traffic. Kept outside the plugin's one-limit-per-request flag.
    // 1200/15 min keeps a campus NAT and a 300-candidate exam from exhausting the shared bucket;
    // the per-account login ceiling below still bounds spraying against one address.
    const authIpHits = fixedWindow(limiterRedis, 1200, 15 * 60_000);
    const limitAuthIp = async (request: FastifyRequest) => {
      if (config.NODE_ENV === 'test') return;
      if (!(await authIpHits('auth-ip:' + request.ip))) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
      }
    };
    // Independent of the source IP: a spray spread across many addresses still shares one budget.
    const loginAccountHits = fixedWindow(limiterRedis, 20, 15 * 60_000);
    const limitLoginAccount = async (request: FastifyRequest) => {
      if (config.NODE_ENV === 'test') return;
      if (!(await loginAccountHits('login-account:' + digest(bodyField(request, 'email'))))) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
      }
    };
    // Per-address mail ceiling, so one inbox cannot be flooded from many campus IPs.
    const mailAddressHits = fixedWindow(limiterRedis, 5, 15 * 60_000);
    const limitMailAddress = async (request: FastifyRequest) => {
      if (config.NODE_ENV === 'test') return;
      if (!(await mailAddressHits('mail:' + digest(inboxField(request))))) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
      }
    };
    // Refresh runs on every app load, so it gets its own, much higher per-IP ceiling.
    const refreshIpHits = fixedWindow(limiterRedis, 1200, 60_000);
    const limitRefreshIp = async (request: FastifyRequest) => {
      if (config.NODE_ENV === 'test') return;
      if (!(await refreshIpHits('refresh-ipcap:' + request.ip))) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
      }
    };
    routes.get('/api/practice/health', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async () => {
      await db.$queryRaw`SELECT 1`;
      return {
        database: 'ready',
        ...executor.status(),
      };
    });
    routes.get('/api/auth/options', async () => ({ signupEnabled, accountEmailEnabled: Boolean(mail), googleEnabled: Boolean(google) }));
    if (google) registerGoogleSignIn(routes, { db, provider: google, auth, allowSignup,
      sendVerification: mail ? (email) => sendLink('verification', email) : undefined,
      refreshCookie: cookieName, setSessionCookie,
    });
    if (signupEnabled) routes.post('/api/auth/signup', { ...requestLinkLimit, onRequest: limitAuthIp, preHandler: limitMailAddress }, async (request, reply) => {
      const input = signupInput.parse(request.body);
      const created = await createStandaloneAccount(db, input);
      reply.header('Cache-Control', 'no-store').code(201).send({ created: true, verificationRequired: Boolean(mail) });
      // Same response for an existing address; only a genuinely new account receives a link.
      if (created) await sendLink('verification', input.email);
    });
    routes.post('/api/auth/resend-verification', { ...requestLinkLimit, onRequest: limitAuthIp, preHandler: limitMailAddress }, async (request, reply) => {
      const { email } = emailInput.parse(request.body);
      reply.header('Cache-Control', 'no-store').code(202).send({ accepted: true });
      await sendLink('verification', email);
    });
    routes.post('/api/auth/forgot-password', { ...requestLinkLimit, onRequest: limitAuthIp, preHandler: limitMailAddress }, async (request, reply) => {
      const { email } = emailInput.parse(request.body);
      reply.header('Cache-Control', 'no-store').code(202).send({ accepted: true });
      await sendLink('reset', email);
    });
    routes.post('/api/auth/verify-email', { ...consumeLinkLimit, onRequest: limitAuthIp }, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await recovery.verifyEmail(verifyEmailInput.parse(request.body).token);
      return { verified: true };
    });
    routes.post('/api/auth/reset-password', { ...consumeLinkLimit, onRequest: limitAuthIp }, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { token, newPassword } = resetPasswordInput.parse(request.body);
      await recovery.resetPassword(token, newPassword);
      return reply.clearCookie(cookieName, cookieOptions).send({ reset: true });
    });
    routes.post('/api/auth/login', { config: { rateLimit: { max: 8, timeWindow: '15 minutes', keyGenerator: byEmail } },
      onRequest: limitAuthIp, preHandler: limitLoginAccount }, async (request, reply) => {
      const input = loginInput.parse(request.body);
      reply.header('Cache-Control', 'no-store');
      const result = await auth.login(input.email, input.password, request);
      if ('mustResetPassword' in result) return reply.clearCookie(cookieName, cookieOptions).send(result);
      setSessionCookie(reply, result.refreshToken);
      return { user: result.user, accessToken: result.accessToken };
    });
    routes.post('/api/auth/first-login-reset', { ...consumeLinkLimit, onRequest: limitAuthIp }, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { token, newPassword } = resetPasswordInput.parse(request.body);
      const { user, accessToken, refreshToken } = await auth.completeFirstLogin(token, newPassword, request);
      setSessionCookie(reply, refreshToken);
      return { user, accessToken };
    });
    routes.get('/api/auth/me', async (request) => ({ user: await auth.authenticate(request) }));
    routes.post('/api/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: byRefreshCookie } }, preHandler: limitRefreshIp }, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { user, accessToken, refreshToken } = await auth.refresh(request.cookies[cookieName]);
      setSessionCookie(reply, refreshToken);
      return { user, accessToken };
    });
    routes.post('/api/auth/logout', async (request, reply) => {
      await auth.revoke(request.cookies[cookieName]);
      return reply.clearCookie(cookieName, cookieOptions).code(204).send();
    });
    routes.register(practicePlatform, { prefix: '/api/practice', db, execute: executor.execute, authenticate: auth.authenticate,
      billingEnabled: config.PRACTICE_BILLING_ENABLED, executionPolicy: policy,
      proofSecret: config.PRACTICE_PROFILE_SIGN_SECRET ?? config.JWT_PRIVATE_KEY ?? config.JWT_SECRET,
    });
  });
  return app;
}
