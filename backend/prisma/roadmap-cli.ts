import 'dotenv/config';
import { z } from 'zod';
import { createDatabase } from '../src/database.js';
import { executionPolicy, loadReleasedCatalogue } from '../src/modules/practice/execution-policy.js';
import { backfillRoadmapProgress, lockRoadmap } from '../src/modules/roadmap/progress.js';
import { seedRoadmap } from './roadmap.js';

const command = z.enum(['seed', 'backfill']).parse(process.argv[2]);
const databaseUrl = z.url({ protocol: /^postgres(?:ql)?$/i }).parse(process.env.DATABASE_URL);
const db = createDatabase(databaseUrl);
try {
  if (command === 'seed') {
    const releaseFile = process.env.PRACTICE_RELEASED_CATALOGUE_FILE;
    const policy = executionPolicy(releaseFile ? loadReleasedCatalogue(releaseFile) : undefined);
    console.log(await db.$transaction(tx => seedRoadmap(tx, policy), { timeout: 120_000 }));
  } else {
    const progressUpdated = await db.$transaction(async (tx) => {
      await lockRoadmap(tx, true);
      return backfillRoadmapProgress(tx);
    }, { timeout: 120_000 });
    console.log({ progressUpdated });
  }
} finally {
  await db.$disconnect();
}
