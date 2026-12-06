import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import type { Prisma } from '@prisma/client';
import { createDatabase } from '../backend/src/database.js';
import { tokenHash } from '../backend/src/auth/sessions.js';
import type { Config } from '../backend/src/config.js';

type Signing = Pick<Config, 'JWT_SECRET' | 'JWT_PRIVATE_KEY'>;
/** Run before the plaintext-drop migration, using exactly the API's signing configuration.
 * Caller owns the transaction. No refresh token or signing material is logged. */
export async function backfillRefreshHashes(tx: Prisma.TransactionClient, signing: Signing, apply = false) {
  tokenHash('configuration-probe', signing);
  const columns = await tx.$queryRaw<Array<{ name: string }>>`
    SELECT attname AS name FROM pg_attribute
    WHERE attrelid = to_regclass('sessions') AND attnum > 0 AND NOT attisdropped`;
  const names = new Set(columns.map(row => row.name));
  if (!names.has('refresh_token_hash')) throw new Error('Apply the add-refresh-token-hash migration first.');
  if (!names.has('refresh_token')) return { mode: apply ? 'apply' : 'preview', checked: 0, missing: 0, alreadyMigrated: true };
  // Stop refresh rotation while validating and updating legacy rows in one transaction.
  if (apply) await tx.$executeRaw`LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE`;
  let cursor: string | null = null;
  let checked = 0, missing = 0;
  type Row = { id: string; token: string | null; hash: string | null };
  for (;;) {
    const rows: Row[] = cursor === null
      ? await tx.$queryRaw<Row[]>`SELECT id::text, refresh_token AS token, refresh_token_hash AS hash FROM sessions ORDER BY id LIMIT 500`
      : await tx.$queryRaw<Row[]>`SELECT id::text, refresh_token AS token, refresh_token_hash AS hash FROM sessions WHERE id > ${cursor}::uuid ORDER BY id LIMIT 500`;
    if (!rows.length) break;
    for (const row of rows) {
      if (!row.token) throw new Error('Legacy session has no plaintext token; resolve the row before migration.');
      const hash = tokenHash(row.token, signing);
      if (row.hash && row.hash !== hash) throw new Error('Existing hash does not match this signing configuration; no changes committed.');
      if (!row.hash) {
        missing++;
        if (apply) await tx.$executeRaw`UPDATE sessions SET refresh_token_hash = ${hash} WHERE id = ${row.id}::uuid AND refresh_token_hash IS NULL`;
      }
      checked++;
    }
    cursor = rows.at(-1)!.id;
  }
  return { mode: apply ? 'apply' : 'preview', checked, missing, remainingUnhashed: apply ? 0 : missing, alreadyMigrated: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL and the same JWT signing configuration used by the API. Preview is the default; pass --apply to write.');
  const db = createDatabase(process.env.DATABASE_URL);
  try {
    const result = await db.$transaction(tx => backfillRefreshHashes(tx, {
      JWT_SECRET: process.env.JWT_SECRET || undefined, JWT_PRIVATE_KEY: process.env.JWT_PRIVATE_KEY || undefined,
    }, process.argv.includes('--apply')), { timeout: 120_000 });
    console.log(JSON.stringify(result));
  } finally { await db.$disconnect(); }
}
