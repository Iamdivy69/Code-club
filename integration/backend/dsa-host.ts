import type { FastifyPluginAsync } from 'fastify';
import { z, ZodError } from 'zod';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { AppError as HostAppError } from '../../utils/errors.js';
import { AppError } from './errors.js';
import { attachPracticeExecutor, judgeSettings, validJudgeEndpoint } from './execution.js';
import { practicePlatform } from './platform.js';
import { practiceEnabled } from './rollout.js';
import { billingSettings } from './modules/billing/policy.js';

const configSchema = z.object({
  ...judgeSettings,
  ...billingSettings,
  PRACTICE_PROFILE_SIGN_SECRET: z.preprocess((value) => value || undefined, z.string().min(32).optional()),
}).superRefine(({ JUDGE0_API_URL, JUDGE0_ALLOW_PRIVATE_HTTP }, ctx) => {
  if (JUDGE0_API_URL && !validJudgeEndpoint(JUDGE0_API_URL, env.NODE_ENV, JUDGE0_ALLOW_PRIVATE_HTTP === 'true')) {
    ctx.addIssue({ code: 'custom', path: ['JUDGE0_API_URL'], message: 'Use HTTPS or a local HTTP Judge0 endpoint.' });
  }
});

export const dsaPractice: FastifyPluginAsync = async (app) => {
  if (!practiceEnabled()) {
    app.get('/availability', async () => ({ enabled: false }));
    app.get('/health', async () => ({ database: 'not-checked', judge0: 'disabled', coordination: 'disabled' }));
    return;
  }

  const configResult = configSchema.safeParse(process.env);
  if (!configResult.success) {
    // A malformed practice value must disable this plugin, not abort the whole DSA host startup.
    app.log.error({ issues: configResult.error.issues.length }, 'Practice configuration is invalid; practice endpoints are disabled');
    app.get('/availability', async () => ({ enabled: false }));
    app.get('/health', async () => ({ database: 'not-checked', judge0: 'not-configured', coordination: 'disabled' }));
    return;
  }
  const config = configResult.data;
  if (!env.REDIS_URL) {
    app.log.warn('REDIS_URL is not configured; using the in-process practice execution queue.');
  }
  const executor = attachPracticeExecutor(app, {
    ...config,
    REDIS_URL: env.REDIS_URL,
    JUDGE0_QUEUE_MODE: env.REDIS_URL ? 'redis' : 'local',
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError || (error instanceof HostAppError && error.isOperational)) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Check the submitted fields.' });
    }
    const status = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode : 500;
    if (status === 429) return reply.code(429).send({ error: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.' });
    if (status === 400 || status === 413 || status === 415) return reply.code(status).send({ error: 'BAD_REQUEST', message: 'The request could not be read.' });
    request.log.error({ kind: error instanceof Error ? error.name : 'UnknownError' }, 'Practice request failed');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'The request failed. Please try again.' });
  });

  app.get('/health', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { database: 'ready', ...executor.status() };
  });

  await app.register(practicePlatform, {
    db: prisma,
    execute: executor.execute,
    billingEnabled: config.PRACTICE_BILLING_ENABLED,
    proofSecret: config.PRACTICE_PROFILE_SIGN_SECRET ?? env.JWT_PRIVATE_KEY ?? env.JWT_SECRET,
    async authenticate(request) {
      await requireAuth(request);
      const userId = request.user?.userId;
      const principal = userId && await prisma.user.findFirst({
        where: { id: userId, isActive: true, deletedAt: null, approvalStatus: 'APPROVED' },
        select: { id: true },
      });
      if (!principal) throw new AppError(401, 'AUTHENTICATION_ERROR', 'Sign in to continue.');
      return principal;
    },
  });
};
