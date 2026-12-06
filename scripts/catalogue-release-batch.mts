import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { readManifest, scanCatalogue } from '../backend/src/modules/practice/catalogue-source.js';
import { loadCatalogueSolutions, verifyCatalogue } from '../backend/src/modules/practice/catalogue-verification.js';
import { judge0 } from '../backend/src/modules/practice/judge.js';
import { boundedExecutionQueue } from '../backend/src/modules/practice/execution-queue.js';

// Release-grade evidence: the prepared solutions run against a controlled private Judge0.
// Only a summary (no case data) is written inside the repository.
const root = resolve(import.meta.dirname, '..');
const storage = join(root, '.local/catalogue/candidate');
const privateIpv4 = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
const usage = 'usage: catalogue-release-batch.mts --judge <url> [--token-env RELEASE_JUDGE0_TOKEN] [--only slug,slug] [--out path]';
process.on('unhandledRejection', (error) => {
  console.error((error instanceof Error ? error.message : String(error)) + '\n' + usage);
  process.exit(3);
});

function argument(name: string, fallback?: string) {
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    const current = args[index]!;
    if (current === name) {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(name + ' requires a value. ' + usage);
      return value;
    }
    if (current.startsWith(name + '=')) return current.slice(name.length + 1);
  }
  if (fallback !== undefined) return fallback;
  throw new Error('Missing ' + name + '. ' + usage);
}

function refused(url: URL) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return 'The judge URL must be an http(s) URL without embedded credentials.';
  }
  const allowedHosts = (process.env.RELEASE_JUDGE0_ALLOWED_HOSTS ?? '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (url.hostname === 'ce.judge0.com') return 'ce.judge0.com is a public service and is never allowed.';
  if (url.hostname.includes('rapidapi')) return 'RapidAPI endpoints are a public service and are never allowed.';
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!loopback && !privateIpv4.test(url.hostname) && !allowedHosts.includes(url.hostname)) {
    return 'The judge host must be loopback, a private IPv4 address, or listed in RELEASE_JUDGE0_ALLOWED_HOSTS.';
  }
  return undefined;
}

const judgeUrl = argument('--judge');
const tokenEnv = argument('--token-env', 'RELEASE_JUDGE0_TOKEN');
const generatedAt = new Date().toISOString();
const stamp = generatedAt.replaceAll(':', '-');
const out = resolve(root, argument('--out', '.local/catalogue/release-runtime-report-' + stamp + '.json'));
const only = argument('--only', '').split(',').map((slug) => slug.trim()).filter(Boolean);
const summaryPath = join(root, 'integration/catalogue/release-runtime-summary.json');

type SummaryEntry = {
  slug: string; status: string; contentDigest?: string;
  languages?: Array<{ language: string; status: string; acceptedCases?: number; rejectedCases?: number; totalCases?: number }>;
};
type SummaryRun = { generatedAt: string; judgeHost: string; slugs: string[] };

async function previousSummary(): Promise<{ entries: SummaryEntry[]; runs: SummaryRun[] }> {
  try {
    const parsed = JSON.parse(await readFile(summaryPath, 'utf8')) as { entries?: unknown; runs?: unknown };
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries.filter((entry): entry is SummaryEntry =>
        Boolean(entry) && typeof entry === 'object' && typeof (entry as { slug?: unknown }).slug === 'string')
      : [];
    const runs = Array.isArray(parsed.runs)
      ? parsed.runs.filter((run): run is SummaryRun =>
        Boolean(run) && typeof run === 'object' && typeof (run as { generatedAt?: unknown }).generatedAt === 'string')
      : [];
    return { entries, runs };
  } catch (error) {
    // Only a missing summary is empty history. A malformed file must stop the run rather than
    // silently discard the previous release evidence on the next write.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { entries: [], runs: [] };
    throw error;
  }
}

let target: URL;
try {
  target = new URL(judgeUrl);
} catch {
  throw new Error('--judge must be an absolute URL. ' + usage);
}
const refusal = refused(target);
if (refusal) {
  console.error('Refused: ' + refusal + ' Got ' + target.host + '.');
  process.exit(3);
}

const selectedBy = (slug: string) => !only.length || only.includes(slug);
const review = await readManifest(join(storage, 'reviewed.json'));
const scan = await scanCatalogue(join(storage, 'problems'), review);
const fixtures = await loadCatalogueSolutions(join(storage, 'solutions.json'));
const selected = new Set(Object.entries(fixtures.manifest.entries)
  .filter(([slug, record]) => selectedBy(slug) && Object.keys(record.languages).length > 0)
  .map(([slug]) => slug));
const releaseReview = { ...review, entries: Object.fromEntries(Object.entries(review.entries).filter(([slug]) => selected.has(slug))) };
for (const [slug, candidate] of scan.candidates) {
  if (!selected.has(slug)) { scan.candidates.delete(slug); continue; }
  candidate.spec.starters = Object.fromEntries(Object.entries(candidate.spec.starters)
    .filter(([language]) => Boolean(fixtures.manifest.entries[slug]!.languages[language as keyof typeof fixtures.manifest.entries[string]['languages']])));
}
fixtures.manifest.entries = Object.fromEntries(Object.entries(fixtures.manifest.entries).filter(([slug]) => selected.has(slug)));
if (!selected.size) {
  console.error('Refused: the selection contains no solution-backed catalogue candidates, so an empty run cannot be release evidence.');
  process.exit(3);
}

const token = process.env[tokenEnv];
if (!token) console.warn('Warning: ' + tokenEnv + ' is not set; requests will be sent without X-Auth-Token.');
const execute = judge0(judgeUrl, token, { schedule: boundedExecutionQueue(undefined, 4), timeoutMs: 60_000 });
const result = await verifyCatalogue(scan, releaseReview, fixtures.manifest, fixtures.readSolution, execute);
const checkedPairs = result.reports.reduce((sum, row) => sum + (row.languages ? row.languages.length : 0), 0);
if (!checkedPairs) {
  console.error('Refused: no language pair was checked, so this run cannot produce release-grade evidence.');
  process.exit(3);
}
const report = {
  evidenceKind: 'controlled-judge0', releaseGrade: true, judgeHost: target.host, generatedAt,
  candidate: review.version,
  languages: [...new Set(result.reports.flatMap((row) => row.languages ? row.languages.map((entry) => entry.language) : []))],
  skippedLanguages: ['javascript', 'typescript', 'python', 'java', 'cpp', 'c']
    .filter((language) => !result.reports.some((row) => row.languages && row.languages.some((entry) => entry.language === language))),
  ...result,
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(report, null, 2) + '\n');
// The committed summary carries no case inputs, outputs, or source.
const compact = {
  evidenceKind: 'controlled-judge0', releaseGrade: true, judgeHost: target.host, generatedAt,
  candidate: review.version, passed: result.passed, checkedPairs,
  entries: result.reports.map((row) => ({
    slug: row.slug, status: row.status,
    ...('contentDigest' in row && row.contentDigest ? { contentDigest: row.contentDigest } : {}),
    languages: (row.languages ?? []).map((entry) => ({
      language: entry.language, status: entry.status,
      ...('acceptedCases' in entry && entry.acceptedCases !== undefined ? { acceptedCases: entry.acceptedCases } : {}),
      ...('rejectedCases' in entry && entry.rejectedCases !== undefined ? { rejectedCases: entry.rejectedCases } : {}),
      ...('totalCases' in entry && entry.totalCases !== undefined ? { totalCases: entry.totalCases } : {}),
    })),
  })),
};
// Merge into the committed summary: this run replaces only its own slugs and keeps the rest.
const previous = await previousSummary();
const runSlugs = new Set(compact.entries.map((entry) => entry.slug));
const entries = [...previous.entries.filter((entry) => !runSlugs.has(entry.slug)), ...compact.entries]
  .sort((left, right) => left.slug.localeCompare(right.slug));
const runs = [...previous.runs, { generatedAt, judgeHost: target.host, slugs: [...runSlugs].sort() }].slice(-200);
const merged = {
  ...compact,
  updatedAt: generatedAt,
  passed: entries.length > 0 && entries.every((entry) => entry.status === 'passed'),
  checkedPairs: entries.reduce((total, entry) => total + (entry.languages?.length ?? 0), 0),
  runs,
  entries,
};
await writeFile(summaryPath, JSON.stringify(merged, null, 2) + '\n');
console.log(JSON.stringify({ passed: result.passed, checkedPairs, judgeHost: target.host,
  report: out.replace(root + '/', ''), summary: relative(root, summaryPath),
  mergedEntries: entries.length }, null, 2));
if (!result.passed) process.exitCode = 2;
