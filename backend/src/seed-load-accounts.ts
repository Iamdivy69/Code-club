import 'dotenv/config';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { createDatabase } from './database.js';
import { createStandaloneLearner } from './auth/signup.js';
import { loadSeedHost } from './seed-load-guard.js';

// Load-test accounts are disposable and must never exist in production.
if (process.env.LOAD_SEED_CONFIRM !== 'staging' || process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed load accounts. Set LOAD_SEED_CONFIRM=staging and run with NODE_ENV other than production.');
  process.exit(1);
}

const settings = z.object({
  DATABASE_URL: z.url(),
  LOAD_PASSWORD: z.string().min(12).max(72),
  LOAD_ACCOUNTS: z.coerce.number().int().min(1).max(2_000).default(300),
}).parse(process.env);
try {
  loadSeedHost(settings.DATABASE_URL);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Refusing to seed load accounts.');
  process.exit(1);
}
const total = settings.LOAD_ACCOUNTS;
const label = (index: number) => String(index).padStart(3, '0');
const emails = Array.from({ length: total }, (_, index) => 'load-' + label(index + 1) + '@load.test');

const db = createDatabase(settings.DATABASE_URL);
try {
  const existing = new Set((await db.user.findMany({
    where: { email: { in: emails } }, select: { email: true },
  })).map(({ email }) => email));
  const passwordHash = await bcrypt.hash(settings.LOAD_PASSWORD, 12);
  let created = 0;
  for (const [index, email] of emails.entries()) {
    if (existing.has(email)) continue;
    await db.$transaction((tx) => createStandaloneLearner(tx, {
      name: 'Load ' + label(index + 1), email, passwordHash, verified: true,
    }));
    created++;
  }
  // Re-running with a rotated LOAD_PASSWORD must update the existing load accounts too.
  const updated = existing.size ? await db.user.updateMany({
    where: { email: { in: [...existing] } }, data: { passwordHash },
  }) : { count: 0 };
  console.log(JSON.stringify({ requested: total, created, updated: updated.count, skipped: total - created }));
} finally {
  await db.$disconnect();
}
