/**
 * C04: turn the release summary into the digest-bound allowlist the API reads
 * (PRACTICE_RELEASED_CATALOGUE_FILE).
 *
 *   npx tsx scripts/catalogue-allowlist.mts [--slugs <file>] [--out <file>]
 *
 * A problem is released with exactly the languages whose release check passed for its
 * contentDigest. With --slugs (one slug per line, # comments allowed) only listed slugs are
 * considered. The default output is .local/catalogue/released-catalogue.json.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const argument = (name: string, fallback = '') => {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  // An omitted value must never turn --slugs into "release the whole catalogue".
  if (!value || value.startsWith('--')) throw new Error(name + ' requires a value.');
  return value;
};

type Language = { language: string; status: string };
type Entry = { slug: string; status: string; contentDigest?: string; languages?: Language[] };

const summary = JSON.parse(await readFile(join(root, 'integration/catalogue/release-runtime-summary.json'), 'utf8')) as { entries?: Entry[] };
const slugFile = argument('--slugs');
const wanted = slugFile
  ? new Set((await readFile(resolve(root, slugFile), 'utf8')).split(/\r?\n/).map((line) => line.replace(/#.*/, '').trim()).filter(Boolean))
  : null;
const out = resolve(root, argument('--out', '.local/catalogue/released-catalogue.json'));

const entries: Record<string, { contentDigest: string; languages: string[] }> = {};
const rows: string[] = [];
for (const entry of [...(summary.entries ?? [])].sort((a, b) => a.slug.localeCompare(b.slug))) {
  if (wanted && !wanted.has(entry.slug)) continue;
  const passed = (entry.languages ?? []).filter((row) => row.status === 'passed').map((row) => row.language).sort();
  const failed = (entry.languages ?? []).filter((row) => row.status !== 'passed').map((row) => row.language).sort();
  if (!entry.contentDigest || !/^[0-9a-f]{64}$/.test(entry.contentDigest) || !passed.length) {
    rows.push(entry.slug.padEnd(44) + 'not released' + (failed.length ? '  (failed: ' + failed.join(', ') + ')' : ''));
    continue;
  }
  entries[entry.slug] = { contentDigest: entry.contentDigest, languages: passed };
  rows.push(entry.slug.padEnd(44) + passed.join(', ') + (failed.length ? '  (held back: ' + failed.join(', ') + ')' : ''));
}
if (wanted) for (const slug of wanted) if (!(summary.entries ?? []).some((entry) => entry.slug === slug)) rows.push(slug.padEnd(44) + 'no release result');

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ version: 1, entries }, null, 2) + '\n');
console.log(rows.join('\n'));
console.log('\nreleased ' + Object.keys(entries).length + ' problems, ' +
  Object.values(entries).reduce((total, entry) => total + entry.languages.length, 0) + ' language pairs -> ' + out);
