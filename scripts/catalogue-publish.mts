import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createDatabase } from '../backend/src/database.js';
import { requirePracticeAdmin } from '../backend/src/modules/admin/access.js';
import { recordPracticeAudit } from '../backend/src/modules/admin/audit.js';
import { versionTransaction } from '../backend/src/modules/practice/version-transaction.js';

type Publication = { adminEmail: string; apply: boolean; source?: string };

export function publishCatalogue(db: PrismaClient, { adminEmail, apply, source }: Publication) {
  // The apply loop writes one update plus one audit row per pending entry. Scale the transaction
  // budget with the catalogue so a large but healthy publication does not roll back at 30 s.
  return db.practiceCatalogueEntry.count({ where: { source } }).then((entryCount) =>
    versionTransaction(db, async (tx) => {
      const actor = await tx.user.findUnique({ where: { email: adminEmail }, select: { id: true } });
      if (!actor) throw new Error('Specify an active SUPER_ADMIN with --admin-email.');
      await requirePracticeAdmin(tx, actor.id);

      const entries = await tx.practiceCatalogueEntry.findMany({
        where: { source },
        select: {
          problemId: true, mappedLegacy: true,
          contract: { select: { enabled: true, contestOnly: true, problem: { select: { isPublished: true, slug: true } } } },
        },
        orderBy: { problemId: 'asc' },
      });
      const pending = entries.filter(({ contract, mappedLegacy }) => !contract.enabled || (contract.contestOnly
        ? contract.problem.isPublished
        : !mappedLegacy && !contract.problem.isPublished));

      if (apply) {
        for (const { problemId, mappedLegacy, contract } of pending) {
          // Match the authoring endpoint's publication semantics for both special cases.
          if (mappedLegacy && !contract.contestOnly) {
            await tx.practiceProblemContract.update({ where: { problemId }, data: { enabled: true } });
          } else {
            await tx.problem.update({ where: { id: problemId }, data: {
              isPublished: !contract.contestOnly, practiceContract: { update: { enabled: true } },
            } });
          }
          await recordPracticeAudit(tx, actor.id, 'practice_problem_published', { type: 'problem', id: problemId, label: contract.problem.slug });
        }
      }

      return {
        imported: entries.length,
        contestOnly: entries.filter(({ contract }) => contract.contestOnly).length,
        alreadyPublished: entries.length - pending.length,
        pending: pending.length,
        published: apply ? pending.length : 0,
      };
    }, Math.max(30_000, 10_000 + entryCount * 1_000)));
}

function publicationDatabase(databaseUrl?: string) {
  const url = URL.parse(databaseUrl ?? '');
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !/^\/[^/]+$/.test(url.pathname)) {
    throw new Error('Set DATABASE_URL to the intended PostgreSQL host and database.');
  }
  if (url.searchParams.has('host') || url.searchParams.has('port')) {
    throw new Error('Put the PostgreSQL host and port in the DATABASE_URL authority.');
  }
  // Make the default explicit so node-postgres cannot fall back to PGPORT.
  if (!url.port) url.port = '5432';
  return { target: `${url.hostname}:${url.port}${url.pathname}`, connectionString: url.href };
}

export async function runPublication(args: string[], databaseUrl?: string) {
  const { values } = parseArgs({ args, options: {
    'admin-email': { type: 'string' }, 'confirm-target': { type: 'string' },
    source: { type: 'string' }, apply: { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) return undefined;
  const adminEmail = values['admin-email']?.trim().toLowerCase();
  if (!adminEmail) throw new Error('Specify an active SUPER_ADMIN with --admin-email.');
  if (values.source !== undefined && !values.source.trim()) throw new Error('--source must be nonempty.');
  const { target, connectionString } = publicationDatabase(databaseUrl);
  if ((values.apply || values['confirm-target'] !== undefined) && values['confirm-target'] !== target) {
    throw new Error(`Publication requires --confirm-target=${target}.`);
  }
  const db = createDatabase(connectionString);
  try {
    const counts = await publishCatalogue(db, { adminEmail, apply: Boolean(values.apply), source: values.source?.trim() });
    return { mode: values.apply ? 'apply' : 'dry-run', target, ...counts };
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runPublication(process.argv.slice(2), process.env.DATABASE_URL);
    console.log(result ? JSON.stringify(result) : 'Usage: npx tsx scripts/catalogue-publish.mts --admin-email=<email> [--source=<source>] [--apply --confirm-target=<host:port/db>]');
  } catch (error) {
    const timeout = error instanceof Prisma.PrismaClientKnownRequestError && ['P2028', 'P2034'].includes(error.code);
    const databaseFailure = typeof error === 'object' && error !== null && 'clientVersion' in error;
    console.error(timeout ? 'Catalogue publication timed out; no changes were committed. Retry with a smaller --source selection.'
      : !databaseFailure && error instanceof Error ? error.message : 'Catalogue publication failed. Verify the database connection and migrations.');
    process.exitCode = 1;
  }
}
