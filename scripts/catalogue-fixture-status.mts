/**
 * Shows which catalogue problems still need reference solutions, and prints work batches.
 *
 *   npx tsx scripts/catalogue-fixture-status.mts                 # totals
 *   npx tsx scripts/catalogue-fixture-status.mts --batch 3       # slugs of batch 3 (25 per batch)
 *   npx tsx scripts/catalogue-fixture-status.mts --batch 3 --size 10
 *
 * A pair (problem, language) is "done" when solutions.json lists accepted and wrong files for it
 * and both files exist. Batches are taken from the problems that still have a missing pair, in
 * slug order, so finished problems drop out and batch numbers shift as work completes.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const storage = join(root, '.local/catalogue/candidate');
const argument = (name: string, fallback = '') => {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1]! : fallback;
};
const languageOf: Record<string, string> = { c: 'c', cpp: 'cpp', java: 'java', javascript: 'javascript', python: 'python', typescript: 'typescript' };

const manifest = JSON.parse(readFileSync(join(storage, 'solutions.json'), 'utf8')) as {
  entries: Record<string, { languages: Record<string, { accepted: string; wrong: string }> }>;
};
const slugs = readdirSync(join(storage, 'problems')).filter((slug) => existsSync(join(storage, 'problems', slug, 'meta.json'))).sort();
const missing = new Map<string, string[]>();
let total = 0;
for (const slug of slugs) {
  const languages = readdirSync(join(storage, 'problems', slug, 'starter')).map((file) => languageOf[file.split('.')[0]!]).filter(Boolean) as string[];
  total += languages.length;
  const have: Record<string, { accepted: string; wrong: string }> = manifest.entries[slug]?.languages ?? {};
  const open = languages.filter((language) => {
    const files = have[language];
    return !files || !existsSync(join(storage, files.accepted)) || !existsSync(join(storage, files.wrong));
  }).sort();
  if (open.length) missing.set(slug, open);
}

const batch = Number(argument('--batch', '0'));
const size = Number(argument('--size', '25'));
if (!Number.isInteger(batch) || batch < 0 || !Number.isInteger(size) || size <= 0) {
  console.error('--batch must be a non-negative integer and --size a positive integer.');
  process.exit(1);
}
if (batch > 0) {
  const pending = [...missing.keys()];
  const chosen = pending.slice((batch - 1) * size, batch * size);
  if (!chosen.length) { console.log('No problems left in batch ' + batch + '.'); process.exit(0); }
  for (const slug of chosen) console.log(slug.padEnd(44) + missing.get(slug)!.join(', '));
  console.log('\n--only ' + chosen.join(','));
} else {
  const open = [...missing.values()].reduce((sum, list) => sum + list.length, 0);
  console.log('problems ' + slugs.length + ', pairs ' + total + ', with solutions ' + (total - open) + ', missing ' + open);
  console.log('problems with a missing pair: ' + missing.size + ' (' + Math.ceil(missing.size / size) + ' batches of ' + size + ')');
}
