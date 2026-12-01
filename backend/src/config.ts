import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { z } from 'zod';
import { judgeSettings, validJudgeEndpoint } from './execution.js';
import { billingSettings } from './modules/billing/policy.js';

const runtime = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(5010),
  PRACTICE_API_HOST: z.preprocess((value) => value || undefined, z.enum(['127.0.0.1', '0.0.0.0']).optional()),
  PRACTICE_TRUST_PROXY_HOPS: z.preprocess((value) => value === '' ? undefined : value, z.coerce.number().int().min(0).max(5).optional()),
  EMAIL_ENABLED: z.preprocess((value) => value || undefined, z.enum(['true', 'false']).optional()),
  PRACTICE_ACCOUNT_EMAIL_ENABLED: z.preprocess((value) => value || undefined, z.enum(['true', 'false']).optional()),
  PRACTICE_PUBLIC_SIGNUP_ENABLED: z.preprocess((value) => value || undefined, z.enum(['true', 'false']).optional()),
  PRACTICE_GOOGLE_CLIENT_ID: z.string().optional(),
  PRACTICE_GOOGLE_CLIENT_SECRET: z.string().optional(),
  FRONTEND_URL: z.preprocess((value) => value || undefined, z.url().refine((value) => {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash;
  }, 'Use the application origin without credentials, path, query or fragment.').optional()),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.preprocess((value) => value || undefined, z.string().min(32).optional()),
  JWT_PRIVATE_KEY: z.preprocess((value) => value || undefined, z.string().min(1).optional()),
  JWT_PUBLIC_KEY: z.preprocess((value) => value || undefined, z.string().min(1).optional()),
  PRACTICE_PROFILE_SIGN_SECRET: z.preprocess((value) => value || undefined, z.string().min(32).optional()),
  ...judgeSettings,
  ...billingSettings,
  REDIS_URL: z.preprocess((value) => value || undefined, z.url().refine((url) => /^rediss?:\/\//i.test(url)).optional()),
  JUDGE0_QUEUE_MODE: z.preprocess((value) => value || undefined, z.enum(['local', 'redis']).optional()),
  PRACTICE_RELEASED_CATALOGUE_FILE: z.preprocess((value) => value || undefined, z.string().optional()),
}).superRefine((value, ctx) => {
  const keys = value.JWT_PRIVATE_KEY && value.JWT_PUBLIC_KEY;
  if (!keys && (!value.JWT_SECRET || value.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Configure a local JWT secret or an RSA key pair. Production requires RSA keys.' });
  }
  if (Boolean(value.JWT_PRIVATE_KEY) !== Boolean(value.JWT_PUBLIC_KEY)) {
    ctx.addIssue({ code: 'custom', path: ['JWT_PUBLIC_KEY'], message: 'Configure both RSA keys together.' });
  }
  if (value.JWT_PRIVATE_KEY && value.JWT_PUBLIC_KEY) {
    try {
      const privateKey = createPrivateKey(Buffer.from(value.JWT_PRIVATE_KEY, 'base64'));
      const publicKey = createPublicKey(Buffer.from(value.JWT_PUBLIC_KEY, 'base64'));
      if (privateKey.asymmetricKeyType !== 'rsa' || publicKey.asymmetricKeyType !== 'rsa' ||
          (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 ||
          !verify('RSA-SHA256', Buffer.from('codeclub-key-validation'), publicKey,
            sign('RSA-SHA256', Buffer.from('codeclub-key-validation'), privateKey))) throw new Error('Invalid key pair');
    } catch {
      ctx.addIssue({ code: 'custom', path: ['JWT_PUBLIC_KEY'], message: 'Configure a matching RSA key pair of at least 2048 bits, encoded as base64 PEM.' });
    }
  }
  const needsRedis = value.JUDGE0_QUEUE_MODE === 'redis' ||
    (value.NODE_ENV === 'production' && value.JUDGE0_API_URL && value.JUDGE0_QUEUE_MODE !== 'local');
  if (needsRedis && !value.REDIS_URL) {
    ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'Configure shared Redis execution capacity.' });
  }
  if (value.JUDGE0_API_URL && !validJudgeEndpoint(value.JUDGE0_API_URL, value.NODE_ENV, value.JUDGE0_ALLOW_PRIVATE_HTTP === 'true')) {
    ctx.addIssue({ code: 'custom', path: ['JUDGE0_API_URL'], message: 'Use HTTPS, a local HTTP endpoint, or a private-network HTTP endpoint with JUDGE0_ALLOW_PRIVATE_HTTP=true.' });
  }
});
export type Config = z.infer<typeof runtime>;
export function readConfig() {
  return runtime.parse(process.env);
}
