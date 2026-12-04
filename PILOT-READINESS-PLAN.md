# CodeClub · Pilot readiness plan (task cards for an implementing model)

Written 1 December 2026 for repository `D:\PROJECTS\CodeClub` (remote `github.com/Iamdivy69/Code-club`).
It is written so that a lower-cost coding model (for example DeepSeek V4.1 Flash) can implement it **one task card at a time**. Every card says which files to change, what code to write, how to check it, and what not to touch.

Background: [STANDALONE-COMPLETION-PLAN.md](STANDALONE-COMPLETION-PLAN.md), [README.md](README.md), [integration/catalogue/README.md](integration/catalogue/README.md).

---

## Part 1 · How to use this plan (for the human)

1. Work through the cards in the order of the **task index** (Part 4). Never give the model more than one card at a time.
2. Start every new chat with the **model prompt** below, then paste **Part 2 (rules)**, **Part 3 (environment)**, and the **one card**.
3. When the model says it is done, check the card's **Verify** section yourself. Run the commands and look at the output. Do not trust a "done" message without output.
4. Review the diff (`git diff`) before committing. Reject the work if it touches files the card does not list, deletes tests, or changes test expectations without an explanation.
5. Commit after each accepted card: `git commit -m "<card id>: <title>"`.
6. Cards marked **HUMAN** need accounts, money, or decisions. Do them yourself. The model can explain the steps, but it cannot buy a domain or sign an agreement.

### Model prompt (copy this)

```text
You are implementing ONE task card in the CodeClub repository at D:\PROJECTS\CodeClub
(TypeScript, Fastify 5, Prisma 7 with @prisma/adapter-pg, PostgreSQL 16, Redis 7, React + Vite frontend,
npm workspaces: backend, frontend, shared). Follow the RULES exactly. Implement only the card below.
Before editing a file, read it fully. After finishing, run every command in the card's "Verify" section
and paste the real output. If something in the card does not match the code you see, STOP and report
the mismatch instead of guessing.

<paste Part 2 rules>
<paste Part 3 environment>
<paste the task card>
```

### Pilot decisions already made (change them here if you disagree)

| Topic | Decision |
| --- | --- |
| Pilot size | One institution, 50–150 students, 2–5 teachers, 4–6 weeks |
| Executable problems | 17 originals plus all 250 imported problems (owner decision, 3 Dec 2026; replaces the earlier 30–50 subset). Each import is executable only for the languages its digest-bound release entry lists. |
| Pilot languages for imported problems | All 6: JavaScript, TypeScript, Python, Java, C++, C (owner decision, 3 Dec 2026) |
| Judge | **Pilot: self-hosted Codebox** (Judge0-compatible, owner's decision 2026-12-02) on its own VM; see H04-CB. All 52 fixture pairs passed on Codebox on 2026-12-02. Codebox has no licence, so get written permission from its author before real users rely on it. **Fallback: Judge0 CE 1.13.1** (MIT licence, H04); the app needs no code change to switch, only `JUDGE0_API_URL` and `JUDGE0_API_KEY`. |
| Hosting | App VM (4 vCPU / 8 GB, Ubuntu 24.04) and judge VM (8 vCPU / 16 GB; Ubuntu 24.04 for Codebox, which uses cgroup v2, or **Ubuntu 22.04** for the Judge0 fallback), both on the same private network |
| Off for the pilot | Billing, AI hints and coaching, weekly review, LeetCode sync, recruiter access, public signup (students join through teacher rosters or cohort codes) |

On 3 December 2026, a full release re-judge against local Codebox passed all 250 imported problems and 1,488 of 1,488 language pairs (`integration/catalogue/release-runtime-summary.json`), after the owner-approved test corrections. With the resulting allowlist the local API lists all 267 problems as executable (17 originals and 250 imports). Production releases the same 250 imports in all six languages (`deploy/CATALOGUE-RELEASE.md`).

---

## Part 2 · Rules for the implementing model (paste with every card)

1. **Scope:** change only the files the card names. If another file must change, stop and ask.
2. **Never** edit or print `.env`, any `*.pem`/`*.key` file, or anything under `.local/`. `.local/` holds hidden test cases that must stay private. Never commit it, never paste its contents into chat, and never send it to a public service.
3. **Never** send code or test cases from `.local/` to `ce.judge0.com`, RapidAPI, or any public endpoint. Only use the private judge URL the human gives you.
4. **Docker safety:**
   - Only create, stop, or remove containers whose names start with `cc-ai-`.
   - Never run `docker system prune`, `docker image prune`, `docker volume prune`, or `docker rm` on other containers, and never `docker compose down -v` on the `dsa-practice` or `cctest` projects.
5. **Storage:** put anything large (downloads, caches, dumps) on drive **D:**, never C:.
6. **Tests:**
   - Do not delete tests.
   - Do not weaken an assertion just to make it pass. If you believe a test expectation is wrong, stop, explain why with evidence, and wait.
   - New behaviour needs a new test.
7. **Style:** match the surrounding code. The code uses ESM imports with a `.js` suffix, zod for input, `AppError(status, CODE, message)` for errors, and 2-space indentation. Don't add new dependencies unless the card says so.
8. **Secrets in code:** never hard-code passwords, tokens, or keys. Read them from environment variables, and add the variable *name* (with an empty value) to `.env.example`.
9. **Reporting:** finish with
   - the list of files changed,
   - the exact verify commands you ran and their output,
   - anything you were unsure about.
10. **No git pushes** and no commits unless the card says so.

---

## Part 3 · Local environment for code cards

Use **Git Bash** in `D:\PROJECTS\CodeClub`. Create a private test database and Redis once. They use their own ports and won't touch existing containers.

```bash
docker run -d --name cc-ai-postgres -p 127.0.0.1:25432:5432 \
  -e POSTGRES_USER=practice -e POSTGRES_PASSWORD=ai_test_only -e POSTGRES_DB=practice_test postgres:16-alpine
docker run -d --name cc-ai-redis -p 127.0.0.1:26379:6379 redis:7-alpine
```

Put this in a file **outside the repo**, for example `D:/cc-ai/test-env.sh`. These are throwaway, test-only values.

```bash
export NODE_ENV=test
export DATABASE_URL='postgresql://practice:ai_test_only@127.0.0.1:25432/practice_test?schema=public'
export PRACTICE_TEST_DATABASE_URL="$DATABASE_URL"
export PRACTICE_TEST_REDIS_URL='redis://127.0.0.1:26379'
export JWT_SECRET='test-only-secret-0123456789abcdef0123456789abcdef'
```

The standard check sequence, which most cards refer to as **"the standard checks"**:

```bash
source D:/cc-ai/test-env.sh
npm ci                       # only the first time, or after package.json changes
npm run db:generate
npm run db:migrate
npm run build                # also runs contracts:check
npm test                     # vitest, backend
```

Expected today, before any card is done: the build passes and `npm test` shows exactly **4 failing tests** (listed in card T03).

If the containers are stopped later, run `docker start cc-ai-postgres cc-ai-redis`.

---

## Part 4 · Task index

| ID | Title | Who | Depends on | Size |
| --- | --- | --- | --- | --- |
| T01 | Baseline commit and tag | AI + human review | – | S |
| T02 | Run the test suite and record the baseline | AI | T01 | S |
| T03 | Fix the 4 failing tests | AI | T02 | M |
| T04 | Unit tests for `isUniqueViolation` | AI | T02 | S |
| T05 | Java driver without `java.lang.reflect` | AI | T02 | S |
| T06 | Rate limits per user and per email, stored in Redis | AI | T02 | M |
| T07 | Allow a private-network HTTP judge | AI | T02 | S |
| T08 | Configurable judge timeout | AI | T07 | S |
| T09 | Unlock verified imported problems through a release allowlist | AI | T02 | M |
| T10 | Forwarded-for chain through two proxies | AI | – | S |
| T11 | Production Compose, Caddy, env template, secret generator | AI | T07, T10 | M |
| T12 | Create-admin script | AI | T02 | S |
| T13 | Backup, restore-test, and health-check scripts | AI | T11 | M |
| T14 | GitHub Actions CI | AI | T03 | S |
| T15 | Release-grade catalogue batch script | AI | T05, T07 | M |
| T16 | Load-test accounts and k6 script | AI | T11 | M |
| T17 | Privacy, terms, and feedback links in the UI | AI + human text | – | S |
| H01–H09 | Accounts, servers, judge install, email, DNS, monitoring, legal | HUMAN | see cards | – |
| C01–C04 | Pilot problem content | AI + human | T15, H04 | L |
| V01–V07 | Verification on staging | AI + human | everything above | M |
| P01–P05 | Pilot launch | HUMAN | V-cards | – |

Rough calendar for one person steering the model:
- **Week 1:** T01–T10
- **Week 2:** T11–T17, plus H01–H05 in parallel
- **Weeks 2–4:** C-cards
- **Week 5:** V-cards
- **Week 6:** pilot starts

---

## Part 5 · Code task cards

### T01 · Baseline commit and tag

**Why:** the repo has a single commit, and almost all current work is uncommitted. Nothing can be rolled back.

**Steps**
1. `git status --porcelain | wc -l` to see the number of changed files.
2. Make sure no secrets or private data would be committed. **All of these commands must print nothing:**
   ```bash
   git status --porcelain --untracked-files=all | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$|\.dump$|^.. \.local/' | grep -v '.env.example'
   git diff --cached --name-only | grep -E '^\.local/'
   grep -rIl --exclude-dir=node_modules --exclude-dir=.local --exclude-dir=.git -E 'BEGIN (RSA |EC )?PRIVATE KEY' .
   ```
   If anything prints, **stop** and show the human.
3. `git checkout -b pilot/readiness`
4. `git add -A && git commit -m "Standalone candidate baseline before pilot readiness work"`
5. `git tag pilot-baseline`

**Verify:** `git status` shows a clean working tree. `git log --oneline -2` shows the new commit. `git ls-files | grep -c '^\.local/'` prints `0`.

**Do not:** push. The human decides when to push, and must first confirm whether the GitHub repo is private.

---

### T02 · Run the test suite and record the baseline

**Steps:** do Part 3 completely, then run the standard checks. Save the output of `npm test` to `D:/cc-ai/baseline-tests.txt`.

**Verify:** report the number of passed, failed, and skipped tests. The failures should be exactly the 4 listed in T03. If the result differs, report it and stop.

---

### T03 · Fix the 4 failing tests

The current failures:

| # | File | Test name | Symptom |
| --- | --- | --- | --- |
| 1 | `backend/tests/external-stats.integration.test.ts` | *uses manual provenance and respects public and recruiter consent without changing Practice totals* | `expected undefined to be null` |
| 2 | `backend/tests/practice.integration.test.ts` | *locks an invite-only event, requires joining, and awards points once for each accepted problem* | `expected 400 to be 201` |
| 3 | `backend/tests/practice.integration.test.ts` (around line 686) | *seals an exclusive problem through the contest window and retains the result in contest history* | the preview object lacks `contestOnly: true` |
| 4 | `backend/tests/practice.integration.test.ts` | *scopes assignment notices and reminders to eligible recipients and runs the automatic sweep once* | expected `{ notifications: [], next: null }` |

**Procedure for each failure, one at a time:**
1. Run only that test, for example `npx vitest run tests/practice.integration.test.ts -t "locks an invite-only event"` from `backend/`.
2. Read the test from the start up to the failing assertion, then read the route or service it calls. Use `grep -rn "<route path>" backend/src` to find it.
3. Decide whether the **code** is wrong or the **test data** is outdated:
   - **#2:** a 400 on create usually means the test creates an event whose start time is now in the past because a fixed date has expired. If so, change the test to use a time relative to `Date.now()` and keep the assertion. If the route rejects valid input, fix the route.
   - **#1:** `undefined` versus `null` usually means a response field is missing instead of being `null`. Fix the response mapper so the field is always present, as `null` when empty. Don't change the test.
   - **#3 and #4:** find where the response is built and why the field or filter differs. #4 is about a notification cursor from another user being accepted. The API must ignore or reject foreign cursors and return the empty page the test expects.
4. Make the smallest fix, then rerun that test and then the whole file.

**Verify:** the standard checks show **0 failures**. List, per test, which file and line you changed and why.

**Do not:** use `.skip`, delete assertions, or loosen `toEqual` to `toMatchObject`.

---

### T04 · Unit tests for `isUniqueViolation`

**File to create:** `backend/tests/unique-violation.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { isUniqueViolation } from '../src/unique-violation.js';

const known = (meta: Record<string, unknown>, code = 'P2002') =>
  new Prisma.PrismaClientKnownRequestError('unique', { code, clientVersion: 'test', meta });

describe('isUniqueViolation', () => {
  it('reads array targets from the query engine', () => {
    expect(isUniqueViolation(known({ target: ['user_id', 'request_key'] }), 'user_id', 'request_key')).toBe(true);
    expect(isUniqueViolation(known({ target: ['email'] }), 'user_id')).toBe(false);
  });
  it('reads a constraint-name target', () => {
    expect(isUniqueViolation(known({ target: 'users_email_key' }), 'email')).toBe(true);
  });
  it('reads the pg driver adapter shape', () => {
    const meta = { driverAdapterError: { cause: { constraint: { index: 'practice_submissions_user_id_request_key_key' } } } };
    expect(isUniqueViolation(known(meta), 'user_id', 'request_key')).toBe(true);
    expect(isUniqueViolation(known(meta), 'email')).toBe(false);
  });
  it('reads adapter field arrays', () => {
    const meta = { driverAdapterError: { cause: { constraint: { fields: ['join_code'] } } } };
    expect(isUniqueViolation(known(meta), 'join_code')).toBe(true);
  });
  it('ignores other errors', () => {
    expect(isUniqueViolation(known({ target: ['email'] }, 'P2025'), 'email')).toBe(false);
    expect(isUniqueViolation(new Error('x'), 'email')).toBe(false);
    expect(isUniqueViolation(known({}), 'email')).toBe(false);
  });
});
```

If the `PrismaClientKnownRequestError` constructor signature differs in the installed Prisma version, check `node_modules/@prisma/client/runtime/*.d.ts` and adapt only the `known` helper.

**Verify:** `cd backend && npx vitest run tests/unique-violation.test.ts` passes 5 of 5.

---

### T05 · Java driver without `java.lang.reflect`

**Why:** Codebox's scanner rejects any Java source containing `java.lang.reflect`. Avoiding reflection also makes the driver portable to any judge. Judge0 CE runs OpenJDK 13, so **don't use** pattern-matching `instanceof` (Java 16+), records, or `var` in lambdas.

**File:** `backend/src/modules/practice/drivers.ts`. Find `const javaOutput = \``, at around line 237. Replace **only** the beginning of `emit`: from `static void emit(Object v) {` up to the line before `} else if (v instanceof Iterable<?>) {`. Insert a `boxed` helper before `emit`. The result should look like this:

```java
  static Object[] boxed(Object v) {
    if (v instanceof Object[]) return (Object[]) v;
    if (v instanceof int[]) { int[] a = (int[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof long[]) { long[] a = (long[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof double[]) { double[] a = (double[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof float[]) { float[] a = (float[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof char[]) { char[] a = (char[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof boolean[]) { boolean[] a = (boolean[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof byte[]) { byte[] a = (byte[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof short[]) { short[] a = (short[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    return null;
  }
  static void emit(Object v) {
    if (v == null) { System.out.print("null"); return; }
    Object[] array = boxed(v);
    if (array != null) {
      System.out.print("[");
      for (int i = 0; i < array.length; i++) {
        if (i > 0) System.out.print(",");
        emit(array[i]);
      }
      System.out.print("]");
    } else if (v instanceof Iterable<?>) {
```

Keep everything from `} else if (v instanceof Iterable<?>) {` onwards unchanged. The template is a TypeScript backtick string, so don't introduce `${` or backticks.

**Add a regression test** in `backend/tests/advanced-drivers.test.ts`. Find how existing tests build a Java program (search for `'java'` in that file), build one for an array-returning problem, and assert:

```ts
expect(javaSource).not.toContain('java.lang.reflect');
expect(javaSource).toContain('static Object[] boxed(Object v)');
```

**Verify**
1. The standard checks pass.
2. `grep -n "java.lang.reflect" backend/src/modules/practice/*.ts` prints nothing.
3. Optionally, if the human gives you a private judge URL, run the live checks: `PRACTICE_LIVE_JUDGE0_URL=<url> PRACTICE_LIVE_JUDGE0_TOKEN=<token> npx vitest run tests/judge.live.test.ts` from `backend/`. All Java cases must pass.

---

### T06 · Rate limits per user and per email, stored in Redis

**Why:** right now every limit is **per IP address**. A whole college lab shares one public IP, so 8 logins per 15 minutes or 10 runs per minute would be shared by the entire class. The limits also live in memory, so they reset on restart and aren't shared between API instances.

**Files:** `backend/src/auth/sessions.ts`, `backend/src/app.ts`, a new test `backend/tests/rate-limit.integration.test.ts`.

**Steps**
1. **`sessions.ts`:** in the object returned at around line 100, next to `authenticate`, add:
   ```ts
   accessUserId(request: FastifyRequest): string | undefined {
     try { return accessClaims(request).userId; } catch { return undefined; }
   },
   ```
   It verifies the token signature without a database lookup. If `accessClaims` returns `userId` under a different name, use that name.
2. **`app.ts`:** `auth` is created at around line 49, before `app.register(rateLimit, …)` at around line 64. Replace `app.register(rateLimit, { global: false });` with:
   ```ts
   const limiterRedis = config.REDIS_URL
     ? new Redis(config.REDIS_URL, { connectTimeout: 2_000, maxRetriesPerRequest: 1, enableOfflineQueue: false })
     : undefined;
   if (limiterRedis) {
     limiterRedis.on('error', () => undefined);
     app.addHook('onClose', async () => { limiterRedis.disconnect(); });
   }
   app.register(rateLimit, {
     global: false,
     hook: 'preHandler',            // body is parsed, so per-email keys work
     redis: limiterRedis,
     skipOnError: true,             // if Redis is down, allow the request instead of failing it
     nameSpace: 'codeclub:rl:',
     keyGenerator: (request) => {
       const userId = auth.accessUserId(request);
       return userId ? 'user:' + userId : 'ip:' + request.ip;
     },
   });
   ```
   Add `import { Redis } from 'ioredis';` if it isn't imported. Check how `config` is accessed in this file; it may be `options.config` or similar.
3. **Per-email keys** for unauthenticated email routes. Near `requestLinkLimit` (around line 22), add:
   ```ts
   const bodyField = (request: FastifyRequest, field: string) =>
     String((request.body as Record<string, unknown> | undefined)?.[field] ?? '').trim().toLowerCase().slice(0, 254);
   const byEmail = (request: FastifyRequest) => 'email:' + request.ip + ':' + bodyField(request, 'email');
   const byToken = (request: FastifyRequest) => 'token:' + bodyField(request, 'token').slice(0, 64);
   ```
   Then:
   - `requestLinkLimit` becomes `{ config: { rateLimit: { max: 5, timeWindow: '15 minutes', keyGenerator: byEmail } } }`
   - `consumeLinkLimit` becomes `{ config: { rateLimit: { max: 12, timeWindow: '15 minutes', keyGenerator: byToken } } }`
   - the login route (around line 119) gets `{ config: { rateLimit: { max: 8, timeWindow: '15 minutes', keyGenerator: byEmail } } }`

   If these constants are defined above the imports of `FastifyRequest`, add the type import.
4. Leave the existing per-route limits on `/compiler/run`, `/judge/run`, `/judge/submit` (10 per minute) as they are. They now count per user automatically.
5. **Test:** create `backend/tests/rate-limit.integration.test.ts`. Copy the way `practice.integration.test.ts` builds the app and signs users in (look at its `beforeAll`). Then:
   - **Login:** send 9 failed logins for `a@x.test` from the same `remoteAddress` and expect the 9th to return 429. Then one login for `b@x.test` from the same IP must **not** return 429.
   - **Run:** two signed-in users from the same `remoteAddress` each call `/api/practice/judge/run` 10 times with a fake executor. Neither gets a 429 within its own 10 calls.

   If the existing helpers make the second scenario hard, do only the login scenario and say so.

**Verify:** the standard checks pass, including the new test file.

---

### T07 · Allow a private-network HTTP judge

**Why:** `validJudgeEndpoint` (`backend/src/execution.ts`) only accepts loopback or HTTPS. A judge VM on a private network is normally reached as `http://10.x.x.x:2358`.

**Files:** `backend/src/execution.ts`, `backend/src/config.ts`, `compose.yml`, `.env.example`, a new test `backend/tests/judge-endpoint.test.ts`.

**Steps**
1. In `judgeSettings` (`execution.ts`), add:
   ```ts
   JUDGE0_ALLOW_PRIVATE_HTTP: z.preprocess((value) => value || undefined, z.enum(['true', 'false']).optional()),
   ```
2. Change `validJudgeEndpoint` to:
   ```ts
   const privateIpv4 = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
   export function validJudgeEndpoint(value: string, environment: string, allowPrivateHttp = false) {
     const url = new URL(value);
     const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
       (environment === 'development' && url.hostname === 'host.docker.internal');
     const privateNetwork = allowPrivateHttp && privateIpv4.test(url.hostname);
     return (local || privateNetwork || url.protocol === 'https:') && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
   }
   ```
3. In `config.ts`, the call at around line 54 becomes `validJudgeEndpoint(value.JUDGE0_API_URL, value.NODE_ENV, value.JUDGE0_ALLOW_PRIVATE_HTTP === 'true')`. Update the message to `'Use HTTPS, a local HTTP endpoint, or a private-network HTTP endpoint with JUDGE0_ALLOW_PRIVATE_HTTP=true.'`.
4. Find every other caller with `grep -rn "validJudgeEndpoint" backend scripts` and pass the same flag where configuration is available.
5. In the `api` service environment in `compose.yml`, add `JUDGE0_ALLOW_PRIVATE_HTTP: ${JUDGE0_ALLOW_PRIVATE_HTTP:-false}` and `JUDGE0_MAX_CONCURRENCY: ${JUDGE0_MAX_CONCURRENCY:-}`. Add `JUDGE0_ALLOW_PRIVATE_HTTP=` and `JUDGE0_MAX_CONCURRENCY=` to `.env.example` under the other JUDGE0 lines.
6. Test cases for `judge-endpoint.test.ts`:
   - `http://10.0.0.5:2358` is false without the flag and true with it
   - `http://8.8.8.8` is false even with the flag
   - `https://judge.example.com` is true
   - `http://127.0.0.1:2358` is true
   - `http://user:pw@10.0.0.5` is false
   - `http://172.32.0.1` is false with the flag

**Verify:** the standard checks pass, and `docker compose config --quiet` prints nothing.

---

### T08 · Configurable judge timeout

**Files:** `backend/src/execution.ts`, `backend/src/modules/practice/judge.ts`, `compose.yml`, `.env.example`.

1. Add `JUDGE0_TIMEOUT_MS: z.preprocess((value) => value || undefined, z.coerce.number().int().min(5_000).max(120_000).optional()),` to `judgeSettings`.
2. In `judge.ts`, extend the options type of `judge0()` with `timeoutMs?: number` and replace `AbortSignal.timeout(20_000)` with `AbortSignal.timeout(options.timeoutMs ?? 20_000)`.
3. In `attachPracticeExecutor` (`execution.ts`), pass `timeoutMs: config.JUDGE0_TIMEOUT_MS`.
4. Add `JUDGE0_TIMEOUT_MS: ${JUDGE0_TIMEOUT_MS:-}` to the `api` environment in `compose.yml`, and `JUDGE0_TIMEOUT_MS=` to `.env.example`.
5. In `backend/tests/judge.test.ts`, add a test where a fake `fetch` never resolves and `timeoutMs: 5_000` makes the call reject with `JUDGE_UNAVAILABLE`. Follow how the existing tests stub `fetch`, and use fake timers if they do.

**Verify:** the standard checks pass.

---

### T09 · Unlock verified imported problems through a release allowlist

**Why:** `backend/src/modules/practice/execution-policy.ts` blocks execution for **every** imported problem (`catalogueExecutionPending = (catalogue) => Boolean(catalogue)`). An imported problem needs to become executable once its exact content digest has passed release verification, and only for the languages that passed.

**Allowlist file format.** It is generated by card C04 and kept outside git in `.local/`:

```json
{
  "version": 1,
  "entries": {
    "contains-duplicate": { "contentDigest": "<64 hex>", "languages": ["python", "java", "cpp"] }
  }
}
```

**Files:** `execution-policy.ts`, `backend/src/modules/practice/repository.ts`, `backend/src/modules/practice/service.ts`, `backend/src/config.ts` (or wherever settings are read), `compose.yml`, `.env.example`, new tests.

**Steps**
1. **New env `PRACTICE_RELEASED_CATALOGUE_FILE`**, an optional path.
   - Load it **once at startup**. Validate it with zod: keys are slugs, `contentDigest` matches `/^[0-9a-f]{64}$/`, and `languages` is a non-empty array of `languageKey`.
   - If the file is set but missing or invalid, **startup must fail** with a clear message. Don't silently unlock anything.
2. **`execution-policy.ts`:** replace the module with a factory:
   ```ts
   export type ReleasedCatalogue = Map<string, { contentDigest: string; languages: Set<string> }>;
   type CatalogueRef = { sourceSlug: string; contentDigest: string } | null | undefined;
   export function executionPolicy(released: ReleasedCatalogue = new Map()) {
     const entry = (catalogue: CatalogueRef) => {
       if (!catalogue) return undefined;
       const item = released.get(catalogue.sourceSlug);
       return item && item.contentDigest === catalogue.contentDigest ? item : undefined;
     };
     return {
       /** true when this imported problem cannot run at all */
       pending: (catalogue: CatalogueRef) => Boolean(catalogue) && !entry(catalogue),
       /** languages allowed for an imported problem; undefined means "not imported, all languages" */
       languages: (catalogue: CatalogueRef) => catalogue ? [...(entry(catalogue)?.languages ?? [])] : undefined,
       require(catalogue: CatalogueRef, language: string) {
         if (!catalogue) return;
         const item = entry(catalogue);
         if (!item || !item.languages.has(language)) throw new AppError(409, 'CATALOGUE_EXECUTION_PENDING',
           'This problem is available for reading and editing. Code execution is not available yet.');
       },
     };
   }
   ```
3. **`repository.ts`:** both catalogue selects must include the fields the policy needs:
   - line 21: `catalogue: { select: { display: true, sourceSlug: true, contentDigest: true } }`
   - line 34: `catalogue: { select: { display: true, visualizerPath: true, sourceSlug: true, contentDigest: true } }`

   Check that any other `catalogue: { select` in `service.ts` also gets these two fields.
4. **`service.ts`:**
   - Make `practiceService` accept the policy as a parameter, with `executionPolicy()` as the default so existing tests still compile.
   - Replace `catalogueExecutionPending(x)` at lines 67 and 80 with `policy.pending(x)`.
   - Replace `requireProblemExecution(contract.catalogue)` at lines 86 and 130 with `policy.require(contract.catalogue, input.language)`, using the language from the run or submit input.
   - Where the list response at line 80 builds `languages`, filter it by `policy.languages(...)` when that returns an array, so the UI only offers released languages.
5. Wire it through: `app.ts`, then the practice plugin registration, then `practiceRoutes`, then `practiceService`. Follow how `billingEnabled` is passed today.
6. In the `api` service environment in `compose.yml`, add `PRACTICE_RELEASED_CATALOGUE_FILE: ${PRACTICE_RELEASED_CATALOGUE_FILE:-}`, and add the name to `.env.example`. Production mounts the file read-only (see T11).
7. **Tests**, in a new `backend/tests/execution-policy.test.ts`:
   - an empty policy blocks an imported problem and allows `null` (an original)
   - a matching slug and digest allows a listed language and blocks an unlisted one
   - a different digest for the same slug is blocked; this is the case where content changed after verification
   - an invalid file makes the loader throw
8. The frontend already hides Run and Submit when `executionPending` is true (`frontend/src/features/practice/Solver.tsx`, `Catalogue.tsx`), so no UI change is needed. Confirm by grepping `executionPending` there.

**Verify:** the standard checks pass, and all existing practice integration tests still pass, so originals still run.

---

### T10 · Forwarded-for chain through two proxies

**Why:** in production the request path is browser → Caddy (TLS) → `web` nginx → `api`. `docker/nginx.conf` currently overwrites `X-Forwarded-For` with `$remote_addr`, which would be Caddy's container IP. All users would then look like one IP.

**File:** `docker/nginx.conf`. Change
`proxy_set_header X-Forwarded-For $remote_addr;`
to
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`

Leave the rest unchanged. In production, `PRACTICE_TRUST_PROXY_HOPS` must be `2` (set in T11).

> **Warning:** local dev without Caddy keeps hops = 1. With hops = 1 and `$proxy_add_x_forwarded_for`, a client can't spoof its IP, because Fastify takes the entry added by nginx.

**Verify:** `docker compose config --quiet` prints nothing. Optionally, `docker compose build web` succeeds.

---

### T11 · Production Compose, Caddy, env template, secret generator

**Files to create:** `compose.prod.yml`, `docker/Caddyfile`, `.env.production.example`, `scripts/generate-secrets.sh`.
Don't change `compose.yml` except where T07, T08, and T09 already did.

**`compose.prod.yml`** is an overlay, used as `docker compose -f compose.yml -f compose.prod.yml …`:

```yaml
name: codeclub-prod

x-db-url: &db-url postgresql://practice:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}@postgres:5432/practice?schema=public
x-logging: &logging
  driver: json-file
  options: { max-size: '10m', max-file: '5' }

services:
  postgres:
    ports: !reset []
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}
    logging: *logging
  redis:
    ports: !reset []
    command: ['redis-server', '--appendonly', 'yes']
    volumes: ['practice_redis:/data']
    logging: *logging
  migrate:
    environment:
      DATABASE_URL: *db-url
      NODE_ENV: production
      PRACTICE_SEED_PASSWORD: ''       # never seed demo data in production
    logging: *logging
  api:
    ports: !reset []
    environment:
      DATABASE_URL: *db-url
      NODE_ENV: production
      PRACTICE_TRUST_PROXY_HOPS: '2'
      PRACTICE_RELEASED_CATALOGUE_FILE: /run/codeclub/released-catalogue.json
    volumes:
      - ./deploy/released-catalogue.json:/run/codeclub/released-catalogue.json:ro
    logging: *logging
  reminders:
    environment: { DATABASE_URL: *db-url }
    logging: *logging
  weekly-review:
    environment: { DATABASE_URL: *db-url }
  web:
    ports: !reset []
    logging: *logging
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ['80:80', '443:443', '443:443/udp']
    environment:
      CODECLUB_DOMAIN: ${CODECLUB_DOMAIN:?set CODECLUB_DOMAIN}
    volumes:
      - ./docker/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      web: { condition: service_healthy }
    logging: *logging

volumes:
  practice_redis:
  caddy_data:
  caddy_config:
```

Notes for the model:
- `!reset` needs Docker Compose ≥ 2.24. Check with `docker compose version`.
- If no catalogue has been released yet, create `deploy/released-catalogue.json` containing `{"version":1,"entries":{}}`. Add `deploy/` to `.gitignore`, except a committed `deploy/released-catalogue.example.json` that holds the same empty content.

**`docker/Caddyfile`**

```caddyfile
{$CODECLUB_DOMAIN} {
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		-Server
	}
	reverse_proxy web:3010
}
```

**`.env.production.example`:** copy every variable name from `.env.example`, add `POSTGRES_PASSWORD=`, `CODECLUB_DOMAIN=` and `JUDGE0_ALLOW_PRIVATE_HTTP=true`, and give each a one-line comment. Set the pilot defaults:
- `NODE_ENV=production`
- `PRACTICE_BILLING_ENABLED=false`
- `PRACTICE_PUBLIC_SIGNUP_ENABLED=false`
- `PRACTICE_WEEKLY_REVIEW_ENABLED=false`
- `EMAIL_ENABLED=true`
- `PRACTICE_ACCOUNT_EMAIL_ENABLED=true`
- `FRONTEND_URL=https://<your-domain>/`
- `JUDGE0_QUEUE_MODE` must not be `local`

Leave `JWT_SECRET` empty, because production uses RSA keys.

**`scripts/generate-secrets.sh`** prints fresh values to stdout. It never writes into `.env`:

```bash
#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$tmp/jwt.key" 2>/dev/null
openssl rsa -in "$tmp/jwt.key" -pubout -out "$tmp/jwt.pub" 2>/dev/null
echo "JWT_PRIVATE_KEY=$(base64 -w0 "$tmp/jwt.key")"
echo "JWT_PUBLIC_KEY=$(base64 -w0 "$tmp/jwt.pub")"
echo "PRACTICE_PROFILE_SIGN_SECRET=$(openssl rand -hex 32)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "PRACTICE_STAFF_PASSWORD=$(openssl rand -base64 18)"
```

**Verify**
1. `POSTGRES_PASSWORD=x CODECLUB_DOMAIN=example.test docker compose -f compose.yml -f compose.prod.yml config --quiet` prints nothing.
2. `bash scripts/generate-secrets.sh | cut -d= -f1` prints the 5 names. Don't print the values in the report.
3. `docker compose config --quiet` still passes for dev.

---

### T12 · Create-admin script

**Why:** production must not run the demo seed, but it needs one super admin.

**Steps**
1. Read `backend/prisma/staff.ts`, `backend/prisma/seed.ts`, and `scripts/prepare-manual-accounts.mjs` to learn how staff and super-admin users are created: which role enum, which related rows, and how passwords are hashed.
2. Create `backend/scripts/create-admin.ts`, or put it in `backend/src/` if the build only includes `src`. Check `backend/tsconfig.json`. Behaviour:
   - It reads `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD` from the environment and refuses to run if any is missing or the password is shorter than 14 characters.
   - It creates the super-admin user with the same structure the seed uses, with `emailVerified: true`.
   - It is **idempotent**: if the email exists, it prints `exists` and exits 0 without changing the password.
   - It never logs the password.
3. Add the npm script `"admin:create": "tsx scripts/create-admin.ts"` (adjust the path) to `backend/package.json`. Make sure it runs inside the api container. If `tsx` is not available in the production image, compile it into `dist/` and use `node dist/…` instead.
4. Add a test that runs the function twice against the test database and checks there is one user with the super-admin role.

**Verify:** the standard checks pass, and the README gets a 3-line "Create the first admin" section.

---

### T13 · Backup, restore-test, and health-check scripts

**Files to create:** `deploy/backup.sh`, `deploy/restore-test.sh`, `deploy/health-check.sh`, and `deploy/README.md` with the cron lines. These run **on the Linux app VM** in `/opt/codeclub`. Commit them, but keep `deploy/released-catalogue.json` ignored (see T11).

**`deploy/backup.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail
cd /opt/codeclub
: "${BACKUP_REMOTE:?rclone remote path, e.g. b2:codeclub-backups}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DIR=/var/backups/codeclub
mkdir -p "$DIR"
FILE="$DIR/codeclub-$STAMP.dump"
docker compose -f compose.yml -f compose.prod.yml exec -T postgres pg_dump -U practice -d practice -Fc > "$FILE"
test "$(stat -c %s "$FILE")" -gt 10000
rclone copy "$FILE" "$BACKUP_REMOTE/"
find "$DIR" -name 'codeclub-*.dump' -mtime +7 -delete
if [ -n "${BACKUP_PING_URL:-}" ]; then curl -fsS -m 10 "$BACKUP_PING_URL" >/dev/null || true; fi
echo "backup ok $FILE"
```

**`deploy/restore-test.sh <dump-file>`** restores into a throwaway container and prints row counts:

```bash
#!/usr/bin/env bash
set -euo pipefail
FILE=${1:?usage: restore-test.sh <dump>}
NAME=cc-ai-restore-test
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_USER=practice -e POSTGRES_PASSWORD=restore_only -e POSTGRES_DB=practice postgres:16-alpine >/dev/null
trap 'docker rm -f "$NAME" >/dev/null' EXIT
for i in $(seq 1 30); do docker exec "$NAME" pg_isready -U practice -d practice >/dev/null 2>&1 && break; sleep 1; done
docker exec -i "$NAME" pg_restore -U practice -d practice --no-owner --exit-on-error < "$FILE"
docker exec "$NAME" psql -U practice -d practice -At -c \
  "select 'users', count(*) from users union all select 'practice_submissions', count(*) from practice_submissions union all select 'sessions', count(*) from sessions;"
echo "restore ok"
```

Check the real table names first with `grep -n '@@map("' backend/prisma/schema.prisma`, and fix the query if they differ.

**`deploy/health-check.sh`** runs from cron every 5 minutes. It is a dead-man switch: it pings `HEALTH_PING_URL` (for example healthchecks.io) only when everything is fine, so a missing ping raises an alert.

```bash
#!/usr/bin/env bash
set -uo pipefail
: "${CODECLUB_DOMAIN:?}" "${HEALTH_PING_URL:?}"
body=$(curl -fsS -m 10 "https://$CODECLUB_DOMAIN/api/practice/health") || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "health endpoint down" >/dev/null; exit 1; }
echo "$body" | grep -q '"database":"ready"' || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "db: $body" >/dev/null; exit 1; }
echo "$body" | grep -q '"coordination":"redis-ready"' || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "redis: $body" >/dev/null; exit 1; }
used=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ "$used" -lt 80 ] || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "disk ${used}%" >/dev/null; exit 1; }
curl -fsS -m 10 "$HEALTH_PING_URL" >/dev/null
```

**`deploy/README.md`** must contain:
- the cron lines: backup at `15 2 * * *`, and health every 5 minutes as `*/5 * * * *`
- where the env vars for cron live: `/etc/codeclub/ops.env`, mode 600, loaded with `set -a; . /etc/codeclub/ops.env; set +a;` in the cron command
- how to run the restore test once a week

**Verify**
1. `bash -n deploy/*.sh` reports no syntax errors.
2. `shellcheck deploy/*.sh` passes, if shellcheck is installed.
3. Run `restore-test.sh` locally against a dump of the `cc-ai-postgres` test DB:
   ```bash
   docker exec cc-ai-postgres pg_dump -U practice -d practice_test -Fc > D:/cc-ai/t.dump
   ```
   Then edit the script copy to use `-d practice_test`, or restore into the default DB. It must print `restore ok`.

---

### T14 · GitHub Actions CI

**File to create:** `.github/workflows/ci.yml`

```yaml
name: ci
on:
  push: { branches: [main, 'pilot/**'] }
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    services:
      postgres:
        image: postgres:16-alpine
        env: { POSTGRES_USER: practice, POSTGRES_PASSWORD: ci_only, POSTGRES_DB: practice_test }
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U practice -d practice_test" --health-interval 5s --health-timeout 5s --health-retries 20
      redis:
        image: redis:7-alpine
        ports: ['6379:6379']
    env:
      NODE_ENV: test
      DATABASE_URL: postgresql://practice:ci_only@localhost:5432/practice_test?schema=public
      PRACTICE_TEST_DATABASE_URL: postgresql://practice:ci_only@localhost:5432/practice_test?schema=public
      PRACTICE_TEST_REDIS_URL: redis://localhost:6379
      JWT_SECRET: ci-only-secret-0123456789abcdef0123456789abcdef
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npm run db:generate
      - run: npm run db:migrate
      - run: npm run build
      - run: npm test
      - run: npm audit --omit=dev --audit-level=high
      - run: docker compose config --quiet
```

If a test needs a file from `.local/`, it must skip cleanly when that file is missing. Check by running the suite with `.local` temporarily renamed: `mv .local .local.off`, run, then `mv .local.off .local`. **Rename it back even if the run fails.**

**Verify:** the YAML parses (`npx yaml-lint .github/workflows/ci.yml` or similar). The human pushes the branch and confirms the run is green.

---

### T15 · Release-grade catalogue batch script

**Why:** `scripts/catalogue-development-check.mts` verifies the prepared solutions against a *local* container runtime, which the repo marks as development evidence only. We need the same check against the **private Judge0**, producing a report that card C04 can turn into the allowlist.

**File to create:** `scripts/catalogue-release-batch.mts`. Base it on `scripts/catalogue-development-check.mts` and keep its filtering logic (lines 9–18), with these changes:
1. **Arguments:** `--judge <url>`, which is required; `--token-env <NAME>`, the name of the env var holding the X-Auth-Token, defaulting to `RELEASE_JUDGE0_TOKEN`; `--only <slug,slug,…>`, optional; `--out <path>`, defaulting to `.local/catalogue/release-runtime-report.json`. The output stays in `.local/` because it contains case details.
2. **Refuse to run** (exit 3) if the judge hostname is `ce.judge0.com`, contains `rapidapi`, or is not one of: loopback, a private IPv4 (use the T07 regex), or a hostname listed in env `RELEASE_JUDGE0_ALLOWED_HOSTS`. Print why.
3. **Executor:** replace `createLocalRuntime(...)` with
   ```ts
   const execute = judge0(judgeUrl, process.env[tokenEnv], { schedule: boundedExecutionQueue(undefined, 4), timeoutMs: 60_000 });
   ```
   imported from `../backend/src/modules/practice/judge.js` and `../backend/src/modules/practice/execution-queue.js`. Check the exact `boundedExecutionQueue` signature in that file.
4. **Report:** write `evidenceKind: 'controlled-judge0'`, `releaseGrade: true`, the judge host (no token), the date, and the full `result`, plus a compact summary file `integration/catalogue/release-runtime-summary.json`. The summary contains **only** slugs, languages, pass/fail, content digests, and counts, with no case data. The summary may be committed.
5. **Exit codes:** exit 2 if any pair fails, like the development check.
6. Add a short "Release batch" section to `integration/catalogue/README.md` with an example command that uses a placeholder URL.

**Verify**
1. `npx tsx scripts/catalogue-release-batch.mts --judge https://ce.judge0.com/submissions` exits 3 with the refusal message.
2. With a private judge (from H04) and `--only contains-duplicate`, it exits 0 and the summary lists that slug.

---

### T16 · Load-test accounts and k6 script

**Files to create:** `backend/scripts/seed-load-accounts.ts` (put it wherever T12 put its script) and `loadtest/contest.js`.

**Seed script rules**
- It refuses to run unless `LOAD_SEED_CONFIRM=staging` **and** `NODE_ENV` is not `production`.
- It creates `LOAD_ACCOUNTS` learners (default 300) named `load-001@load.test` and so on, using `createStandaloneLearner` from `backend/src/auth/signup.ts` with `verified: true`. Hash `LOAD_PASSWORD` **once** with bcrypt cost 12 and reuse the hash for every account.
- It skips existing emails so it is idempotent. Print only counts.

**`loadtest/contest.js`** for k6. It simulates a contest start: logins ramp up, then students alternately read the problem and submit.

```js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE = __ENV.BASE_URL;                 // e.g. https://staging.example.com
const ACCOUNTS = Number(__ENV.ACCOUNTS || 300);
const SLUG = __ENV.SLUG;                     // an ORIGINAL executable problem
const LANGUAGE = __ENV.LANGUAGE || 'python';
const CODE = open(__ENV.CODE_FILE);          // accepted solution for SLUG

export const options = {
  scenarios: { contest: { executor: 'ramping-vus', startVUs: 0,
    stages: [{ duration: '1m', target: 150 }, { duration: '5m', target: 300 }, { duration: '1m', target: 0 }] } },
  thresholds: {
    'http_req_duration{kind:read}': ['p(95)<500'],
    'http_req_duration{kind:submit}': ['p(95)<10000'],
    'checks': ['rate>0.99'],
  },
};

let token;
export default function () {
  if (!token) {
    const n = String(((__VU - 1) % ACCOUNTS) + 1).padStart(3, '0');
    const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: `load-${n}@load.test`, password: __ENV.LOAD_PASSWORD }),
      { headers: { 'content-type': 'application/json' }, tags: { kind: 'login' } });
    check(res, { 'login 200': (r) => r.status === 200 });
    token = res.json('accessToken');
  }
  const auth = { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } };
  check(http.get(`${BASE}/api/practice/problems/${SLUG}`, { ...auth, tags: { kind: 'read' } }), { 'read 200': (r) => r.status === 200 });
  sleep(3 + Math.random() * 4);
  const sub = http.post(`${BASE}/api/practice/judge/submit`,
    JSON.stringify({ problemSlug: SLUG, language: LANGUAGE, code: CODE, requestKey: uuidv4() }),
    { ...auth, tags: { kind: 'submit' }, timeout: '60s' });
  check(sub, { 'submit 200': (r) => r.status === 200 });
  sleep(6 + Math.random() * 6);              // stay under 10 submits/min per user
}
```

Check the submit response's status code and shape against `backend/src/modules/practice/routes.ts` and fix the checks if they differ. Write `loadtest/README.md` with the run command:

```bash
k6 run -e BASE_URL=… -e SLUG=… -e CODE_FILE=… -e LOAD_PASSWORD=… loadtest/contest.js
```

Add the warning: **staging only, never production.**

**Verify:** `k6 inspect loadtest/contest.js` succeeds if k6 is installed. The seed script refuses to run without `LOAD_SEED_CONFIRM=staging`. A local run against the test DB creates 5 accounts with `LOAD_ACCOUNTS=5` and running it a second time creates 0.

---

### T17 · Privacy, terms, and feedback links in the UI

1. Find the router with `grep -rn "createBrowserRouter\|<Route" frontend/src | head`.
2. Add public routes `/privacy` and `/terms` that render static pages from `frontend/src/features/legal/Privacy.tsx` and `Terms.tsx`. Reuse the layout and typography components that existing public pages use. Use the placeholder text the human provides (H09). Until then, use a heading and "To be published before the pilot."
3. Add links to Privacy, Terms, and "Send feedback" in the existing footer, or in the user menu if there is no footer. The feedback URL comes from `import.meta.env.VITE_FEEDBACK_URL`. Hide the link when it is empty. Add `VITE_FEEDBACK_URL=` to `.env.example` with a comment.
4. The pages must work in both themes and on mobile widths. Check at 375 px.

**Verify:** `npm run build` passes. Start `npm run dev` with the API running, open `/privacy` and `/terms` signed out, and the links appear.

---

## Part 6 · Human cards (H)

| ID | What | Details |
| --- | --- | --- |
| H01 | Domain | Buy a domain and create DNS `A` records for `app.<domain>` (production) and `staging.<domain>`, pointing to the app VM's public IP. |
| H02 | Servers | Create the two VMs from the decisions table in the same region and private network. Use SSH keys only (`PasswordAuthentication no`) and turn on `unattended-upgrades`. Firewall: the app VM allows 22 from your IP only, plus 80 and 443. The judge VM allows **the judge port (3000 for Codebox, 2358 for Judge0) only from the app VM's private IP** and nothing public except SSH from your IP. Install Docker Engine plus the Compose plugin on both. |
| H03 | Deploy the app | On the app VM: clone to `/opt/codeclub` and check out the release tag. Create `.env` from `.env.production.example` with values from `scripts/generate-secrets.sh`, then `chmod 600 .env`. Create `deploy/released-catalogue.json`. Run `docker compose -f compose.yml -f compose.prod.yml up -d --build --wait`, then `admin:create` (T12). Create staging as a second checkout in `/opt/codeclub-staging` with `name: codeclub-staging`, different ports, and a separate domain. If both run on one VM, give staging its own Caddy site block or run it on a small separate VM. |
| H04 | Install the judge | On the judge VM (Ubuntu 22.04): set `GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=0"` in `/etc/default/grub`, run `update-grub`, and reboot. Check that `stat -fc %T /sys/fs/cgroup` prints `tmpfs`. Download the Judge0 CE **v1.13.1** release zip from its GitHub releases page. In `judge0.conf`, set strong `REDIS_PASSWORD` and `POSTGRES_PASSWORD`, `AUTHN_HEADER=X-Auth-Token`, `AUTHN_TOKEN=<random>`, `ALLOW_ENABLE_NETWORK=false`, `ENABLE_NETWORK=false`, `ENABLE_WAIT_RESULT=true`, and `MAX_QUEUE_SIZE=500`. Then `docker compose up -d db redis`, wait, and `docker compose up -d`. Put the private URL and token in the app `.env` (`JUDGE0_API_URL=http://<private-ip>:2358/submissions`, `JUDGE0_API_KEY=<token>`, `JUDGE0_ALLOW_PRIVATE_HTTP=true`, `JUDGE0_MAX_CONCURRENCY=8`). |
| H04-CB | Install Codebox (pilot judge) | Use this **instead of** H04. On the judge VM (Ubuntu 24.04, cgroup v2: `stat -fc %T /sys/fs/cgroup` prints `cgroup2fs`): copy the Codebox compose files that run locally (`D:\PROJECTS\Codebox\docker-compose.hub.yml` and `docker-compose.local.yml`). The worker must run `privileged` with the host cgroup namespace, as it does locally. Set a new random `AUTH_TOKEN` (32+ chars). **Raise Codebox's API rate limit**: it defaults to `RATE_LIMIT_MAX_REQUESTS` per `RATE_LIMIT_WINDOW_MS` (60 s) per client, and the app server is its only client, so every student shares it (one submission is one request per test case). Set `RATE_LIMIT_MAX_REQUESTS=100000`; the firewall, not the rate limit, protects the judge. CodeClub retries a 429 after `Retry-After`, but should never need to. Keep the redis service internal (no published port), and publish the API port only to the private interface (`<private-ip>:3000:3000`). The firewall allows 3000 only from the app VM's private IP. Then in the app `.env`: `JUDGE0_API_URL=http://<private-ip>:3000/submissions`, `JUDGE0_API_KEY=<AUTH_TOKEN>`, `JUDGE0_ALLOW_PRIVATE_HTTP=true`, `JUDGE0_MAX_CONCURRENCY=8`. Check: from the app VM, `curl -s -H "X-Auth-Token: $TOKEN" http://<private-ip>:3000/languages` lists language 71 (Python), 62 (Java), and 54 (C++). Then rerun the release batch against it (`--judge http://<private-ip>:3000/submissions`). **Redis memory (learned 4 Dec 2026):** Codebox's Redis runs with `--maxmemory 256mb --maxmemory-policy noeviction`, and its BullMQ event log (`bull:submissions:events`) keeps the full input of the last ~10,000 jobs. With the performance tests (inputs up to ~0.6 MB), that log alone reached 150–250 MB, and a full Redis rejects new jobs (HTTP 500, "ReplyError"). On the judge VM set `REDIS_MAXMEMORY=1gb` and add a cron job that caps the log every 5 minutes: `docker exec <redis> redis-cli XTRIM bull:submissions:events MAXLEN '~' 1000`. `RESULT_CACHE_TTL=300` (instead of 1800) also helps a little. **Sandbox check:** after a worker restart the isolate cgroup root (`/sys/fs/cgroup/isolate`) has twice disappeared, and every run then fails with status 13 ("execution unavailable"). Monitor it (`docker exec <worker> test -d /sys/fs/cgroup/isolate`, every minute) and restart the worker when it is missing. |
| H05 | Email | Pick a transactional email provider and verify the domain with SPF, DKIM, and DMARC. Fill in `SMTP_*` and `EMAIL_FROM` (for example `CodeClub <no-reply@<domain>>`). Send yourself a sign-up verification and a password reset, and confirm Gmail and Outlook don't put them in spam. |
| H06 | Backups storage | Create an S3-compatible bucket with a 30-day lifecycle rule. Run `rclone config` on the app VM, then fill in `/etc/codeclub/ops.env` and add the cron lines (T13). Run one backup and one restore test manually. |
| H07 | Monitoring | Create healthchecks.io checks for "health" (5 min period) and "backup" (1 day period) with email or phone alerts. Create an external uptime monitor on `https://app.<domain>/api/practice/health`. |
| H08 | GitHub | Confirm the repo is **private**, then push `pilot/readiness`. Confirm CI is green. Turn on branch protection for `main`. |
| H09 | Legal and institution | Write the privacy policy and terms: what data is stored (name, email, code, progress), who sees it (the student, their cohort's teachers, admins), retention, deletion on request, and a contact address. India's DPDP Act 2023 likely applies, so have the institution review it. Sign a short pilot agreement covering scope, dates, data, and the support contact. |

---

## Part 7 · Content cards (C)

### C01 · Run the 52 prepared pairs on the private judge

**Who:** AI. Needs H04, T05, and T15.

Run `npx tsx scripts/catalogue-release-batch.mts --judge http://<judge-private-ip>:2358/submissions`. Run it from a machine that can reach the judge, for example through an SSH tunnel: `ssh -L 2358:<private-ip>:2358 app-vm`, then use `--judge http://127.0.0.1:2358/submissions`.

Expected result: every prepared pair passes.

For each failure, record the slug, language, verdict, and the first failing case number (never its contents) in `integration/catalogue/release-issues.md`. Then classify it:
- **Driver bug:** the same solution passes locally but fails on Judge0. Fix the driver in a separate card.
- **Solution bug:** fix the solution file.
- **Case bug:** the expected output contradicts the statement. Don't edit the case; record it for human review.

### C02 · Choose the pilot problem set

**Superseded on 3 Dec 2026:** the owner released all 250 imports in all six languages, so no subset is picked; the allowlist comes from the full release summary (see `deploy/CATALOGUE-RELEASE.md`). Original card, kept for reference: **Who:** HUMAN with the teachers. Pick 30–50 imported slugs that cover the course topics: arrays, strings, hashing, two pointers, sliding window, stacks and queues, linked lists, binary search, trees, graphs, DP. Prefer slugs already among the 52 prepared. Skip `two-sum` and `min-stack` until their case repairs are reviewed (see `integration/catalogue/PREPARATION.md`). Write the list to `.local/catalogue/pilot-slugs.txt`, one slug per line.

### C03 · Write the missing solutions, one problem per model session

**Who:** AI, with one problem per chat. Don't batch several problems.

1. Read the problem in `.local/catalogue/candidate/problems/<slug>/`: statement, starter code per language, signature.
2. Read an existing complete example, for example `.local/catalogue/candidate/solutions/contains-duplicate/`, to copy the exact file shape. A solution fills in the starter; it does not write its own `main`.
3. For each pilot language (python, java, cpp), write:
   - `accepted.<ext>`: a correct, standard-complexity solution. It must handle the edge cases in the constraints (empty input, single element, duplicates, negatives, maximum sizes).
   - `wrong.<ext>`: compiles and runs within limits, but returns a **wrong answer** on at least one case. Use a plausible bug, such as an off-by-one, a missing edge case, or the wrong comparison. It must **not** crash, time out, or fail to compile.
4. Add or extend the entry in `.local/catalogue/candidate/solutions.json` with `contentDigest` copied exactly from `reviewed.json` for that slug, and the file paths.
5. Run `npx tsx scripts/catalogue-release-batch.mts --judge <private> --only <slug>`.
6. If **accepted** fails, fix the solution. **Never** change test cases. If you think a case is wrong, write it in `release-issues.md` and stop.
7. If **wrong** passes every case, make the bug more substantial and rerun.

Done when the summary shows `<slug>` passing for every pilot language.

**Human check:** read each accepted solution, or at least one language per problem. An "accepted" solution that is itself wrong would make bad verification evidence.

### C04 · Build the allowlist and release

**Who:** AI writes the script, the human deploys.

1. Write `scripts/catalogue-allowlist.mts`.
   - Input: `integration/catalogue/release-runtime-summary.json` and `.local/catalogue/pilot-slugs.txt`.
   - Output: `.local/catalogue/released-catalogue.json` in the T09 format.
   - It includes a slug only if it is in the pilot list **and** every listed language passed for that `contentDigest`. List only the languages that passed.
   - Print a table of slug, languages, and status.
2. The human copies the file to `/opt/codeclub-staging/deploy/released-catalogue.json` and restarts the api (`docker compose … up -d api`). Check in the UI that those problems show Run and Submit and others don't. Then do the same for production.

---

## Part 8 · Verification cards on staging (V)

| ID | Check | Pass criterion |
| --- | --- | --- |
| V01 | Live judge suite | `PRACTICE_LIVE_JUDGE0_URL=<staging judge> npx vitest run tests/judge.live.test.ts`: all six languages pass. |
| V02 | Sandbox abuse | Through `/api/practice/compiler/run` as a learner, submit each of these and confirm a safe verdict (time limit, memory limit, runtime error, or output truncated), with the judge still healthy afterwards: fork bomb (C `while(1) fork();`), infinite loop, allocating 2 GB, writing a 1 GB file, `socket`/`urllib` to `8.8.8.8`, reading `/etc/passwd` (it may succeed inside the sandbox but must not show the host's file), printing 100 MB, and a C++ template-recursion compile bomb. |
| V03 | Role walkthroughs | Follow the Gate E table in `STANDALONE-COMPLETION-PLAN.md` for learner, teacher, placement officer, and super admin, on desktop and a phone, in light and dark. Log every issue in GitHub Issues with the `pilot` label. |
| V04 | Contest dry run | 10–20 real people run a 30-minute contest on staging. Check that start and end are enforced, the leaderboard is correct, and nobody can submit after the end. |
| V05 | Load test | T16 at 300 VUs against staging. Pass: thresholds green, no 5xx, judge queue drains within 2 minutes after the test, and the DB connection count stays below the pool limit. If Submit p95 is over 10 s, raise `JUDGE0_MAX_CONCURRENCY` and the judge workers, or resize the judge VM, then rerun. |
| V06 | Failure drills | (a) `docker stop` the judge during a submit: the UI shows "code runner unavailable", no submission is recorded, and it recovers after a restart. (b) Restart the api during load: there is no data loss. (c) Restore last night's dump with `restore-test.sh`: counts match production. |
| V07 | Security pass | `npm audit --omit=dev` shows no high or critical issues. A teacher A token **can't** read teacher B's cohort; try swapping IDs in URLs. A learner can't call admin routes (expect 403). Logout invalidates the refresh token. Cookies are `Secure`, `HttpOnly`, `SameSite=Lax` in production. `curl -I https://app.<domain>` shows HSTS. Postgres, Redis, and the judge ports are closed from the internet (scan with `nmap` from outside). |

---

## Part 9 · Pilot launch (P)

| ID | Step |
| --- | --- |
| P01 | Tag `0.3.0-pilot.1` and deploy to production with the go/no-go checklist below. Take a backup before migrations. |
| P02 | Accounts: create teacher accounts and cohorts. Import students with the cohort roster CSV (`backend/src/modules/placement/cohort-roster.ts`) or share a cohort code. Send the one-page student quick start and teacher guide. |
| P03 | Soft launch (week 0): 5–10 friendly students and 1 teacher. Read logs daily (`docker compose logs --since 24h api | grep -i error`). |
| P04 | Weeks 1–6: full cohort, first contest in week 3 at a time you can watch live. Ship fixes weekly through staging, and back up before each release. Hold a weekly 15-minute check-in with the teachers. |
| P05 | Exit review. Metrics: weekly active students, submissions per student, share of students with 5 or more solves, teacher dashboard use, Submit p95, judge error rate, and bugs opened versus fixed. Decide go or no-go for a wider launch. |

### Rollback (keep this printed)

1. `cd /opt/codeclub && git checkout <previous tag>`
2. `docker compose -f compose.yml -f compose.prod.yml up -d --build --wait`
3. If a migration broke data, stop `api` and restore the pre-release dump:
   ```bash
   docker compose … exec -T postgres pg_restore -U practice -d practice --clean --if-exists < dump
   ```
   Then start `api`.

---

## Part 10 · Go/no-go checklist for pilot day

- [x] Local catalogue contains all 17 originals and 250 imports. The smoke verified the pending-execution guard and ran four problems in Python, Java, C++, and C.
- [ ] T01–T17 merged; CI green on the release tag
- [ ] HTTPS with HSTS on `app.<domain>`; DB, Redis and the judge are closed to the internet (V07)
- [ ] `NODE_ENV=production`, RSA keys, all secrets fresh and stored in a password manager; `.env` is mode 600
- [ ] No demo seed data in production; first admin created with `admin:create`
- [ ] Verify with public signup disabled that staff can provision teachers and students, then enroll students through a teacher roster or cohort code. The local account admin currently supports account search and suspension or restoration. The teacher roster enrolls existing students or reserves invitation seats. Confirm the approved account creation flow before the pilot.
- [ ] Private judge passes V01 and V02
- [ ] Every executable imported problem is in `released-catalogue.json` with a passing release summary (C04)
- [ ] Follow the [production catalogue release runbook](deploy/CATALOGUE-RELEASE.md) and verify the 250 imported problems alongside the 17 originals.
- [ ] Load test passed (V05), and failure drills passed (V06)
- [ ] Nightly off-site backup ran; restore test passed this week
- [ ] Health and backup alerts arrive on your phone (test one by stopping the api on staging)
- [ ] Verification and reset emails arrive in inboxes, not spam
- [ ] Contest dry run passed (V04)
- [ ] Privacy and terms live; institution agreement signed
- [ ] Guides sent; feedback link works; rollback steps printed

---

## Part 11 · Risks

| Risk | Mitigation |
| --- | --- |
| The model "fixes" tests by weakening them | Rule 6, a diff review for every card, and CI |
| The model invents API shapes | Every card names real files and lines. The prompt says to stop on mismatch. |
| A wrong accepted solution gets released | The wrong solution must fail, a human reads the accepted code (C03), and the allowlist is bound to the content digest (T09) |
| Hidden cases leak | `.local/` is git-ignored, T15 refuses public judges, rule 2, and only the summary file is committed |
| Judge overloaded at contest start | Per-user limits (T06), the load test (V05), and a bigger judge VM on contest days |
| Campus NAT causes rate-limit lockouts | Per-user and per-email keys (T06), and the real client IP through the proxy chain (T10, T11) |
| Data loss | Nightly off-site dumps, a weekly restore test, and a backup before every release |
