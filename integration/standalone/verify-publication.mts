import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { parse } from 'dotenv';
const output = resolve('integration/standalone/publication-evidence'); await mkdir(output, { recursive: true });
await writeFile(resolve(output, 'report.json'), JSON.stringify({ verdict: 'RUNNING', date: new Date().toISOString() }));
let browser: any, page: any; // Playwright is supplied at runtime.
try {
const env = parse(await readFile(resolve(process.env.CODECLUB_VERIFY_ENV ?? '.local/rehearsal/clean.env')));
assert.ok(env.PRACTICE_WEB_PORT, 'Set PRACTICE_WEB_PORT in CODECLUB_VERIFY_ENV.');
assert.ok(env.PRACTICE_SEED_PASSWORD, 'Set PRACTICE_SEED_PASSWORD in CODECLUB_VERIFY_ENV.');
assert.notEqual(env.PRACTICE_WEB_PORT, '34120', 'Use a disposable Docker project for publication checks.');
const origin = 'http://127.0.0.1:' + env.PRACTICE_WEB_PORT;
const snapshot = JSON.parse(await readFile(resolve('integration/standalone/published-content.json'), 'utf8')) as { problems: Array<{ executionMode: string }> };
const expectedPending = snapshot.problems.filter(problem => problem.executionMode === 'read-edit-only').length;
const expectedExecutable = snapshot.problems.length - expectedPending;
const login = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'student@practice.test', password: env.PRACTICE_SEED_PASSWORD }) });
assert.equal(login.status, 200); const auth = await login.json(); const headers = { Authorization: 'Bearer ' + auth.accessToken, 'Content-Type': 'application/json' };
const get = async (path: string) => { const response = await fetch(origin + '/api' + path, { headers }); assert.equal(response.status, 200, path); return response.json(); };
const { problems } = await get('/practice/problems'); assert.equal(problems.length, snapshot.problems.length); assert.equal(problems.filter((p: any) => p.executionPending).length, expectedPending);
const pending = problems.filter((p: any) => p.executionPending); let checked = 0;
for (let offset = 0; offset < pending.length; offset += 8) await Promise.all(pending.slice(offset, offset + 8).map(async (p: any) => {
  const { problem } = await get('/practice/problems/' + p.slug); assert.equal(problem.executionPending, true); assert.ok(problem.description && problem.languages.length && Object.keys(problem.starterCode).length); checked++;
}));
for (const slug of ['two-sum', 'min-stack']) for (const action of ['run', 'submit']) {
  const response = await fetch(origin + '/api/practice/judge/' + action, { method: 'POST', headers, body: JSON.stringify({ problemSlug: slug, language: 'javascript', code: '/* execution must remain blocked */', ...(action === 'submit' && { requestKey: randomUUID() }) }) });
  assert.equal(response.status, 409); assert.equal((await response.json()).error, 'CATALOGUE_EXECUTION_PENDING');
}
assert.equal((await get('/practice/problems/count-above')).problem.executionPending, undefined);
const options = (await get('/practice/competitions/problem-options')).problems; assert.equal(options.length, expectedExecutable); assert.ok(options.every((p: any) => !pending.some((q: any) => p.slug === q.slug)));
const publicIndex = await (await fetch(origin + '/api/practice/reading-index')).json(); assert.equal(publicIndex.problems.length, snapshot.problems.length);
const runtime = process.env.PLAYWRIGHT_MODULE; assert.ok(runtime, 'Set PLAYWRIGHT_MODULE to the installed playwright/index.mjs file.');
const { chromium } = await import(pathToFileURL(resolve(runtime)).href);
browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE });
const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } }); page = await context.newPage(); page.on('pageerror', (error: Error) => errors.push(error.message));
  await page.goto(origin + '/login'); await page.getByLabel('Email', { exact: true }).fill('student@practice.test'); await page.getByLabel('Password', { exact: true }).fill(env.PRACTICE_SEED_PASSWORD!); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Practice Problems', exact: true }).waitFor();
  await page.goto(origin + '/practice/solve/two-sum'); await page.getByText('Read & edit · Code execution is not available for this problem yet.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Run', exact: true }).isDisabled(), true); assert.equal(await page.getByRole('button', { name: 'Submit', exact: true }).isDisabled(), true);
  await page.locator('.monaco-editor').first().waitFor(); await page.locator('.monaco-editor').first().click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText('//publication-edit-check'); assert.match(await page.locator('.monaco-editor .view-lines').first().innerText(), /publication-edit-check/);
  await page.screenshot({ path: resolve(output, 'two-sum-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.mobile-tabs').waitFor(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await page.screenshot({ path: resolve(output, 'two-sum-mobile.png'), fullPage: true });
  const reader = await context.newPage(); await reader.goto(origin + '/practice-reading/?slug=two-sum'); await reader.locator('#problem h1').waitFor(); await reader.getByText('Read & edit · Code execution is not available for this problem yet.', { exact: true }).waitFor(); assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ verdict: 'PASS', published: snapshot.problems.length, importedReadEditOnly: checked, originalsExecutable: expectedExecutable, blockedExecutionChecks: 4, gradedEventOptions: options.length, publicDiscovery: publicIndex.problems.length, desktopMobileEditorAndReader: 'PASS', pageErrors: errors }, null, 2) + '\n'); console.log(JSON.stringify({ verdict: 'PASS', published: snapshot.problems.length, checkedImports: checked, browser: 'PASS' }));
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ verdict: 'FAIL', date: new Date().toISOString(), error: String(error), url: page?.url(), body: page && !page.isClosed() ? await page.locator('body').innerText().catch(() => '') : '' }, null, 2));
  throw error;
} finally { await browser?.close(); }
