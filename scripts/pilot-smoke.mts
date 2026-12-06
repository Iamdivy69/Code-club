/**
 * Live loopback smoke. Set PILOT_SMOKE_ADMIN_PASSWORD, then run
 * `npx tsx scripts/pilot-smoke.mts` from the repository root.
 */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type {
  CompilerResult, NotificationPage, PracticeAccountPage, ProblemDetail, ProblemSummary, RunResult,
} from '../backend/src/modules/practice/contracts.js';

const api = (process.env.PILOT_SMOKE_API_URL ?? 'http://127.0.0.1:3010/api').replace(/\/+$/, '');
const practice = '/practice';
const adminAccounts = `${practice}/admin/accounts`;
const slug = `pilot-smoke-${randomUUID()}`;
const adminEmail = (process.env.PILOT_SMOKE_ADMIN_EMAIL ?? 'admin@practice.test').trim().toLowerCase();
const adminPassword = process.env.PILOT_SMOKE_ADMIN_PASSWORD;
const originals = [
  'clip-tree-leaves', 'count-above', 'drop-matching-links', 'first-decrease', 'first-failing-reading',
  'first-shared-relay', 'letter-transitions', 'longest-level-run', 'minimum-stack-checkpoints', 'reverse-neighbor-order',
  'row-endpoints', 'shared-branch', 'shared-prefix-length', 'strongest-window', 'tree-checkpoint', 'undo-counter', 'weighted-ticket-draw',
];
const languages = ['python', 'java', 'cpp', 'c'] as const;
type Language = typeof languages[number];
type User = { id: string; email: string; role: string };
type Session = { authorization: string; cookie: string };
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Check = readonly [string, () => Promise<void | string>];

let admin: Session | undefined;
let problems: ProblemSummary[] = [];
let importedSlugs: Set<string>;
let nextRunAt = 0;
let signupEnabled: unknown;
let provisioningStatus: number;

async function request(path: string, method: Method, payload?: object, headers: HeadersInit = {}) {
  const outgoing = new Headers(headers);
  if (payload) outgoing.set('Content-Type', 'application/json');
  return fetch(api + path, {
    method, headers: outgoing, body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error', signal: AbortSignal.timeout(180_000),
  });
}

async function expectStatus(response: Response, status: number, context: string) {
  if (response.status === status) return;
  const data = await response.json().catch(() => null);
  const code = typeof data?.error === 'string' && /^[A-Z_]+$/.test(data.error) ? ` ${data.error}` : '';
  throw new Error(`${context} returned HTTP ${response.status}${code}, expected ${status}`);
}

async function signed<T>(path: string, method: Method = 'GET', body?: object, status = 200): Promise<T> {
  const response = await request(path, method, body, { Authorization: admin!.authorization });
  await expectStatus(response, status, `${method} ${path}`);
  return status === 204 ? undefined as T : response.json() as Promise<T>;
}

async function session(response: Response) {
  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
  const body = await response.json() as { accessToken: string; user: User };
  assert.ok(cookie?.includes('=') && body.accessToken, 'Login or refresh omitted a session credential');
  return { user: body.user, session: { authorization: `Bearer ${body.accessToken}`, cookie: cookie! } };
}

async function detail(problemSlug: string) {
  return (await signed<{ problem: ProblemDetail }>(`${practice}/problems/${problemSlug}`)).problem;
}

async function run(problemSlug: string, language: Language, code: string) {
  if (Date.now() < nextRunAt) await sleep(nextRunAt - Date.now());
  const response = await request(`${practice}/judge/run`, 'POST', { problemSlug, language, code }, { Authorization: admin!.authorization });
  await expectStatus(response, 200, `Run ${problemSlug}/${language}`);
  if (response.headers.get('x-ratelimit-remaining') === '0') {
    const seconds = Number(response.headers.get('x-ratelimit-reset'));
    if (Number.isFinite(seconds) && seconds > 0) nextRunAt = Date.now() + seconds * 1000 + 250;
  }
  return response.json() as Promise<RunResult>;
}

const programs: Record<string, Record<Language, string>> = {
  'count-above': {
    python: 'def countAbove(values, threshold):\n    return sum(value > threshold for value in values)',
    java: `class Solution {
  public int countAbove(int[] values, int threshold) {
    int count = 0;
    for (int value : values) if (value > threshold) count++;
    return count;
  }
}`,
    cpp: `class Solution {
public:
  int countAbove(const vector<int>& values, int threshold) {
    return std::count_if(values.begin(), values.end(), [threshold](int value) { return value > threshold; });
  }
};`,
    c: `int countAbove(const int* values, int valuesSize, int threshold) {
  int count = 0;
  for (int i = 0; i < valuesSize; i++) if (values[i] > threshold) count++;
  return count;
}`,
  },
  'design-hashmap': {
    python: `class MyHashMap:
    def __init__(self):
        self.entries = {}
    def put(self, key, value):
        self.entries[key] = value
    def get(self, key):
        return self.entries.get(key, -1)
    def remove(self, key):
        self.entries.pop(key, None)`,
    java: `class MyHashMap {
  private final java.util.Map<Integer, Integer> entries = new java.util.HashMap<>();
  public void put(int key, int value) { entries.put(key, value); }
  public int get(int key) { return entries.getOrDefault(key, -1); }
  public void remove(int key) { entries.remove(key); }
}`,
    cpp: `class MyHashMap {
  std::unordered_map<int, int> entries;
public:
  void put(int key, int value) { entries[key] = value; }
  int get(int key) { auto it = entries.find(key); return it == entries.end() ? -1 : it->second; }
  void remove(int key) { entries.erase(key); }
};`,
    c: `typedef struct { int entries[1000001]; } MyHashMap;
MyHashMap* MyHashMap_create(void) { return calloc(1, sizeof(MyHashMap)); }
void MyHashMap_put(MyHashMap* self, int key, int value) { self->entries[key] = value + 1; }
int MyHashMap_get(MyHashMap* self, int key) { return self->entries[key] - 1; }
void MyHashMap_remove(MyHashMap* self, int key) { self->entries[key] = 0; }`,
  },
  'linked-list-cycle': {
    python: `class Solution:
    def hasCycle(self, head):
        slow = fast = head
        while fast is not None and fast.next is not None:
            slow = slow.next
            fast = fast.next.next
            if slow is fast:
                return True
        return False`,
    java: `class Solution {
  public boolean hasCycle(ListNode head) {
    ListNode slow = head, fast = head;
    while (fast != null && fast.next != null) {
      slow = slow.next;
      fast = fast.next.next;
      if (slow == fast) return true;
    }
    return false;
  }
}`,
    cpp: `class Solution {
public:
  bool hasCycle(ListNode* head) {
    ListNode *slow = head, *fast = head;
    while (fast && fast->next) {
      slow = slow->next;
      fast = fast->next->next;
      if (slow == fast) return true;
    }
    return false;
  }
};`,
    c: `bool hasCycle(ListNode* head) {
  ListNode *slow = head, *fast = head;
  while (fast && fast->next) {
    slow = slow->next;
    fast = fast->next->next;
    if (slow == fast) return true;
  }
  return false;
}`,
  },
  triangle: {
    python: `class Solution:
    def minimumTotal(self, triangle):
        best = triangle[-1][:]
        for row in reversed(triangle[:-1]):
            best = [value + min(best[i:i+2]) for i, value in enumerate(row)]
        return best[0]`,
    java: `class Solution {
  public int minimumTotal(List<List<Integer>> triangle) {
    int[] best = new int[triangle.size() + 1];
    for (int row = triangle.size() - 1; row >= 0; row--) {
      for (int i = 0; i <= row; i++) best[i] = triangle.get(row).get(i) + Math.min(best[i], best[i + 1]);
    }
    return best[0];
  }
}`,
    cpp: `class Solution {
public:
  int minimumTotal(vector<vector<int>>& triangle) {
    vector<int> best(triangle.size() + 1);
    for (int row = (int)triangle.size() - 1; row >= 0; row--) {
      for (int i = 0; i <= row; i++) best[i] = triangle[row][i] + std::min(best[i], best[i + 1]);
    }
    return best[0];
  }
};`,
    c: `int minimumTotal(int** triangle, int triangleRows, int* triangleColSize) {
  int best[triangleRows + 1];
  for (int i = 0; i <= triangleRows; i++) best[i] = 0;
  for (int row = triangleRows - 1; row >= 0; row--) {
    for (int i = 0; i < triangleColSize[row]; i++) {
      best[i] = triangle[row][i] + (best[i] < best[i + 1] ? best[i] : best[i + 1]);
    }
  }
  return best[0];
}`,
  },
};

const acceptedRuns: Check[] = Object.entries(programs).flatMap(([problemSlug, solutions]) => languages.map((language) => [
  `Run ${problemSlug}/${language}`,
  async () => {
    const result = await run(problemSlug, language, solutions[language]);
    assert.ok(!result.compileFailed && result.results.length && result.results.every(({ passed }) => passed), 'Expected all visible cases to pass');
  },
]));

const checks: Check[] = [
  ['Health', async () => {
    const response = await request(`${practice}/health`, 'GET');
    await expectStatus(response, 200, 'Practice health');
    const health = await response.json();
    assert.ok(health.database === 'ready' && health.judge0 === 'configured', 'Database must be ready and judge configured');
  }],
  ['Login, identity, refresh, wrong password, and rate-limit headers', async () => {
    assert.ok(adminPassword, 'Set PILOT_SMOKE_ADMIN_PASSWORD for the local admin');
    const login = await request('/auth/login', 'POST', { email: adminEmail, password: adminPassword });
    await expectStatus(login, 200, 'Admin login');
    const loggedIn = await session(login);
    admin = loggedIn.session;
    for (const key of ['limit', 'remaining', 'reset']) {
      assert.match(login.headers.get(`x-ratelimit-${key}`) ?? '', /^\d+$/, `Missing x-ratelimit-${key}`);
    }
    const { user } = await signed<{ user: User }>('/auth/me');
    assert.ok(user.id && user.id === loggedIn.user.id && user.role === 'SUPER_ADMIN' && user.email === adminEmail, 'Unexpected admin identity');
    const refreshed = await request('/auth/refresh', 'POST', undefined, { Cookie: admin.cookie });
    await expectStatus(refreshed, 200, 'Cookie refresh');
    const rotation = await session(refreshed);
    assert.ok(rotation.session.cookie !== admin.cookie && rotation.user.id === user.id, 'Refresh did not rotate the cookie for the same user');
    admin = rotation.session;
    const wrong = await request('/auth/login', 'POST', { email: adminEmail, password: randomUUID() });
    await expectStatus(wrong, 401, 'Incorrect password');
  }],
  ['Email-neutral password reset and verification resend', async () => {
    const options = await request('/auth/options', 'GET');
    await expectStatus(options, 200, 'Authentication options');
    const authOptions = await options.json();
    assert.equal(authOptions.accountEmailEnabled, false, 'Run the recovery smoke with account email disabled');
    signupEnabled = authOptions.signupEnabled;
    for (const endpoint of ['forgot-password', 'resend-verification']) {
      const bodies = [];
      const missingEmail = `${slug}-${endpoint}@smoke.invalid`;
      for (const email of [adminEmail, missingEmail]) {
        const response = await request(`/auth/${endpoint}`, 'POST', { email });
        await expectStatus(response, 202, endpoint);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        bodies.push(await response.json());
      }
      assert.deepEqual(bodies, [{ accepted: true }, { accepted: true }]);
    }
  }],
  ['Catalogue has all 17 originals and all 250 imports', async () => {
    const inventory = JSON.parse(await readFile(new URL('../integration/catalogue/release-inventory.json', import.meta.url), 'utf8')) as {
      entries: { proposedTargetSlug: string }[];
    };
    importedSlugs = new Set(inventory.entries.map(({ proposedTargetSlug }) => proposedTargetSlug));
    assert.equal(importedSlugs.size, 250);
    ({ problems } = await signed<{ problems: ProblemSummary[] }>(`${practice}/problems`));
    const listed = new Set(problems.map((problem) => problem.slug));
    assert.equal(problems.length, 267);
    assert.equal(listed.size, problems.length);
    const missing = [...originals, ...importedSlugs].filter((problemSlug) => !listed.has(problemSlug));
    assert.equal(missing.length, 0, `Missing problems ${missing.join(', ')}`);
  }],
  ['Released catalogue languages', async () => {
    for (const problemSlug of Object.keys(programs).filter((name) => importedSlugs.has(name))) {
      const entry = problems.find((problem) => problem.slug === problemSlug);
      const problem = await detail(problemSlug);
      assert.ok(entry && !entry.executionPending && !problem.executionPending, `${problemSlug} needs a local execution release`);
      const solverLanguages = problem.languages.map(({ key }) => key);
      for (const language of languages) {
        assert.ok(entry.languages?.includes(language) && solverLanguages.includes(language), `${problemSlug} is missing ${language}`);
      }
      assert.deepEqual([...solverLanguages].sort(), [...entry.languages!].sort(), `${problemSlug} language lists disagree`);
    }
  }],
  ['Unreleased catalogue Submit is refused', async () => {
    const pending = problems.find((problem) => importedSlugs.has(problem.slug) && problem.executionPending);
    if (!pending) {
      return 'the local catalogue is fully released, so there is no executionPending import to probe; ' +
        'run this check against a catalogue with an unreleased import';
    }
    assert.ok(pending.languages?.includes('python'), 'The local smoke needs a reading-only import with a Python starter');
    assert.equal((await detail(pending.slug)).executionPending, true);
    const result = await signed<{ error: string }>(`${practice}/judge/submit`, 'POST', {
      problemSlug: pending.slug, language: 'python', code: 'raise AssertionError()', requestKey: randomUUID(),
    }, 409);
    assert.equal(result.error, 'CATALOGUE_EXECUTION_PENDING');
  }],
  ...acceptedRuns,
  ['Wrong Answer on Run', async () => {
    const result = await run('count-above', 'python', 'def countAbove(values, threshold):\n    return -1');
    assert.ok(!result.compileFailed && result.results.length && result.results.every(({ passed, error }) => !passed && error === null), 'Expected comparison failures');
  }],
  ['Compiler verdicts for compile error, runtime error, and time limit', async () => {
    for (const [language, code, status] of [
      ['c', 'int main(void) { return missing_symbol; }', 'Compilation Error'],
      ['python', 'raise RuntimeError("smoke")', 'Runtime Error'],
      ['python', 'while True:\n    pass', 'Time Limit Exceeded'],
    ]) {
      const result = await signed<CompilerResult>(`${practice}/compiler/run`, 'POST', { language, code });
      assert.equal(result.status, status);
    }
  }],
  ['Admin authoring, audit, and saved study item', async () => {
    const authoring = `${practice}/admin/problems`;
    const draft = await signed<{ id: string; slug: string; isPublished: boolean }>(authoring, 'POST', {
      slug, title: 'Pilot smoke identity', topic: 'Arrays', description: 'Return the integer supplied as input.', difficulty: 'EASY',
      functionName: 'identity', parameterOrder: ['value'], starters: { python: 'def identity(value):\n    return value' },
      visible: [{ input: { value: 7 }, expected: 7 }], hidden: [{ input: { value: -1 }, expected: -1 }],
    }, 201);
    assert.equal(draft.isPublished, false);
    const publish = (published: boolean) => signed<{ isPublished: boolean }>(`${authoring}/${slug}/publish`, 'PUT', { published });
    try {
      assert.equal((await publish(true)).isPublished, true);
      const state = await signed<{ study: { saved: boolean; note: string } }>(`${practice}/study/problems/${slug}`, 'PUT', { saved: true, note: slug });
      assert.deepEqual(state.study, { saved: true, note: slug });
      assert.equal((await detail(slug)).saved, true);
      assert.equal((await publish(false)).isPublished, false);
      await signed(`${practice}/problems/${slug}`, 'GET', undefined, 404);
      assert.equal((await publish(true)).isPublished, true);
      assert.equal((await detail(slug)).id, draft.id);
      const { entries } = await signed<{ entries: { action: string; target: { id: string }; actor: { email: string } }[] }>(`${practice}/admin/audit?area=catalogue&limit=50`);
      const actions = entries.filter(({ target, actor }) => target.id === draft.id && actor.email === adminEmail).map(({ action }) => action);
      assert.equal(actions.filter((action) => action === 'Problem published').length, 2);
      assert.ok(actions.includes('Problem unpublished'), 'Missing unpublish audit entry');
    } finally {
      await publish(false);
    }
  }],
  ['Notification inbox, certification tracks, and community/interview data', async () => {
    const { notifications } = await signed<NotificationPage>(`${practice}/notifications`);
    const { count } = await signed<{ count: number }>(`${practice}/notifications/unread-count`);
    assert.ok(Array.isArray(notifications) && Number.isInteger(count) && count >= 0, 'Invalid notification data');
    const { tracks } = await signed<{ tracks: unknown[] }>(`${practice}/study/certificate-tracks`);
    assert.ok(tracks.length, 'No certification tracks');
    const { requests } = await signed<{ requests: unknown[] }>(`${practice}/community/board`);
    assert.ok(Array.isArray(requests), 'Invalid community board');
    const interviews = await signed<{ enabled: boolean; sessions: unknown[] }>(`${practice}/interviews`);
    assert.ok(typeof interviews.enabled === 'boolean' && Array.isArray(interviews.sessions), 'Invalid interview availability');
  }],
  ['Admin account search and onboarding discovery', async () => {
    const accounts = await signed<PracticeAccountPage>(`${adminAccounts}?q=${encodeURIComponent(adminEmail)}`);
    assert.ok(accounts.accounts.some(({ email, role }) => email === adminEmail && role === 'SUPER_ADMIN'), 'Admin account search did not find the actor');
    // The frontend's account resource currently supports search and access updates.
    // Probe with an invalid payload to avoid onboarding anyone during discovery.
    const provisioning = await request(adminAccounts, 'POST', {}, { Authorization: admin!.authorization });
    provisioningStatus = provisioning.status;
  }],
  ['Logout revokes the refresh and access credentials', async () => {
    const { cookie, authorization } = admin!;
    const response = await request('/auth/logout', 'POST', undefined, { Cookie: cookie });
    await expectStatus(response, 204, 'Logout');
    admin = undefined;
    const refreshed = await request('/auth/refresh', 'POST', undefined, { Cookie: cookie });
    await expectStatus(refreshed, 401, 'Refresh after logout');
    const me = await request('/auth/me', 'GET', undefined, { Authorization: authorization });
    await expectStatus(me, 401, 'Access after logout');
  }],
  ['Pilot admin onboarding without public signup', async () => {
    // The provisioning surface must never be exposed, regardless of the signup configuration.
    assert.equal(provisioningStatus, 404,
      `Public account creation must not be exposed; the approved flow is the create-admin script (HTTP ${provisioningStatus}).`);
    // A pilot gate that exits 0 while public signup is enabled does not gate anything.
    assert.equal(signupEnabled, false,
      'Public signup must be disabled for the pilot (PRACTICE_PUBLIC_SIGNUP_ENABLED=false with NODE_ENV=production).');
  }],
];

let passed = 0;
let skipped = 0;
for (const [label, check] of checks) {
  const position = passed + skipped + 1;
  try {
    const outcome = await check();
    if (typeof outcome === 'string') {
      console.log(`SKIP ${position}/${checks.length} ${label}: ${outcome}`);
      skipped += 1;
      continue;
    }
    passed += 1;
    console.log(`PASS ${position}/${checks.length} ${label}`);
  } catch (error) {
    const message = error instanceof Error ? error.message.replace(/\s+/g, ' ') : 'Unknown failure';
    console.error(`FAIL ${position}/${checks.length} ${label}: ${message}`);
    process.exitCode = 1;
    break;
  }
}
if (!process.exitCode && skipped) console.log(`SMOKE OK: ${passed} passed, ${skipped} skipped.`);
if (admin?.cookie) await request('/auth/logout', 'POST', undefined, { Cookie: admin.cookie }).catch(() => undefined);
