# CodeClub v3 features: RBAC, roadmap, bulk problem publishing, live exams

Owner request (4 Dec 2026): "same RBAC system as DSA V2, progress tracking with roadmap system along
with bulk import problems with real test cases, publish and unpublish them, create a test where
multiple people can give test all at once just like real exam".

Owner decisions:
- CodeClub will be merged with DSA V2 later, so everything must stay compatible with DSA V2:
  - the same roles;
  - the same university-scoped admin model;
  - the same tables and columns where they already exist;
  - DSA V2-style API shapes.
- Roadmap: built from CodeClub's judged problems, in DSA V2's chapter order; progress comes only
  from Accepted submissions.
- Publishing:
  - teachers and admins can bulk-import problems;
  - teachers publish to their own university, and only SUPER_ADMIN publishes platform-wide;
  - unpublishing hides a problem everywhere except open exams and contests that pinned it.
- Exam: all four parts are in scope: timer and auto-submit, integrity monitoring, a live teacher
  dashboard, and partial marks with results release.

Reference implementation:
- DSA V2 backend: `D:\PROJECTS\DSA-Visualiser-Backend\backend` (Fastify, Prisma). Read-only.
- DSA V2 frontend: `D:\PROJECTS\DSA V2\frontend`. Read-only.
- CodeClub already has the shared base tables: University, AdminProfile, Student, Teacher, Class,
  ClassStudent, BulkImport, RoadmapChapter, RoadmapProblem, RoadmapProgress, AuditLog. AdminProfile,
  BulkImport and RoadmapChapter are unused today. Solving a problem already writes RoadmapProgress
  (`backend/src/modules/practice/repository.ts`).

Global rules for every phase:
- Prefer existing tables and columns over new ones. New tables use the `practice_` prefix only
  where they are CodeClub-only (exams). Shared concepts (roles, admin scope, bulk imports, roadmap)
  use DSA V2's existing tables unchanged.
- Never weaken judging. Exams and published problems use the same judge, verdicts and
  release/allowlist rules as practice.
- Public signup stays off. Billing and AI stay off. Keep existing rate limits.
- Every phase ships with backend tests, including DB integration tests, plus frontend regression
  tests where they exist. All gates must pass (see "Gates").

## Phase 1: RBAC (DSA V2-compatible)

Roles: STUDENT, TEACHER, ADMIN, SUPER_ADMIN (existing enum).
- **SUPER_ADMIN** is platform-wide (scope `*`). It manages universities and creates ADMINs; an
  ADMIN gets an AdminProfile row linking them to one university.
- **ADMIN** acts only on its own university, via `AdminProfile.universityId`. An ADMIN without an
  AdminProfile is refused, as in DSA V2. ADMINs:
  - manage users in their university (list, view, edit, activate/deactivate, approve or reject
    teachers, change role between STUDENT and TEACHER only);
  - manage classes (create, assign the primary teacher, archive);
  - bulk-import students and teachers;
  - read their university's audit logs.
- **TEACHER** must have `approvalStatus = APPROVED` and a verified email (existing CodeClub rule).
  Teachers manage their own classes (existing cohort features) and see their students' progress.
- **STUDENT**: unchanged.

Backend work:
1. **Guards:** add `backend/src/auth/rbac.ts` with `requireRole(...roles)`, `requireAdmin` (ADMIN or
   SUPER_ADMIN, returns `{ universityId | '*' }`), `requireApprovedTeacher`,
   `requireTeacherOrAdmin`, and `adminScope(user)` (port of DSA V2's resolver). The DB is the
   source of truth for role and approval state; the JWT claim may be stale. Replace the ad-hoc
   `role: 'SUPER_ADMIN'` checks in the admin modules with these guards so that ADMIN gets
   university-scoped access to the admin console. SUPER_ADMIN keeps everything.
2. **Admin endpoints:** under `/api/practice/admin`, mirroring DSA V2's `admin.routes.ts`: users,
   `users/:id`, `users/:id/role`, `users/:id/approve`, `users/:id/reject`, deactivate, stats,
   classes CRUD, `classes/:id/teacher`, and audit-logs. Every query is filtered by scope. Every
   change writes an AuditLog row. Before changing role or approval, lock the target (as the
   existing accounts.ts does). An ADMIN can never touch ADMIN or SUPER_ADMIN accounts or another
   university.
3. **University and admin management** (SUPER_ADMIN): list and create universities (name, short
   name, email domains, limits) and create ADMIN accounts with an AdminProfile.
4. **Bulk account import** (DSA V2 CSV format):
   - columns `name,email,registerNumber,degree,batch,password` for students, and
     `name,email,department,password` for teachers;
   - validation endpoint (`validate-csv`) with per-row errors;
   - import endpoint that writes a BulkImport row (total, successful, failed, failedRows,
     durationMs);
   - template download.

   Rules:
   - Rows are created in the importer's university.
   - An email domain must match `University.emailDomains` when the university defines any.
   - A blank password generates a random temporary one; the import result returns it once, for
     download, and never stores it in clear text.
   - Every imported account gets `mustResetPassword = true` and `emailVerified = true` (trusted
     institutional import), and is APPROVED.
   - Limits: at most 2,000 rows per file; `maxStudents` and `maxTeachers` are enforced.
   - Import is idempotent per email: existing emails are reported as failed rows, never
     overwritten.
5. **First-login password reset:** today a `mustResetPassword` account cannot sign in at all. Add
   a "set a new password" step: sign-in returns a short-lived reset token for that user only, and
   the new password must differ from the old one and meet the existing password rules.
6. **Contracts:** keep `shared/` in sync (`npm run contracts:check`).

Frontend: an admin console with Users, Teachers awaiting approval, Classes, Bulk import (upload,
preview errors, confirm, download results with temporary passwords), Audit log and, for
SUPER_ADMIN, Universities and Admins. Pages and menus appear by role. Add the first-login
"set new password" screen.

Tests:
- scope isolation: an ADMIN of university A gets 404 for users or classes of B;
- role-change limits; teacher approval flow;
- CSV validation errors, duplicate emails, domain mismatch, limits, and BulkImport accounting;
- first-login reset;
- SUPER_ADMIN access unchanged.

## Phase 2: Bulk problem import with real test cases, publish and unpublish

Builds on the teacher JSON import (`docs/TEACHER-PROBLEM-IMPORT.md`,
`backend/src/modules/practice/teacher-problems.ts`) and the catalogue import pipeline.

1. **Bundle format:** one JSON file holds up to 50 problems, each in the existing teacher-problem
   format. A ZIP of such files is optional if it is simple; otherwise JSON only. Per problem:
   statement, examples, constraints, function signature, starters per language, public tests,
   hidden tests (at least 5), comparison mode or checker, optional reference solutions per
   language.
2. **Validation on import:**
   - schema, sizes and unique slugs;
   - test inputs match the signature;
   - every example and public test is consistent;
   - per-problem errors are listed without failing the whole bundle.

   Problems are created as **DRAFT** (`Problem.isPublished = false`).
3. **"Real test cases" check (judge run):** before a problem can be published, run it on the
   judge.
   - If reference solutions are supplied: each one must pass all public and hidden tests in its
     language. Expected outputs come from the bundle and are never trusted blindly; a mismatch
     blocks publishing.
   - If none are supplied: every test must still run through the driver without error. Generate
     the program, and check that the starter compiles in each offered language. The problem is
     marked "unverified" and only teachers can use it in their own exams.

   Store the verification result (per language: passed or failed, time) on the problem.
   Re-verify automatically after any edit to the tests. Run verification through the existing
   bounded execution queue so that it never starves student submissions.
4. **Publish scopes** (store as a field on the practice contract or a small table):
   - DRAFT: visible to the owner only.
   - UNIVERSITY (teacher or admin): visible to students of the owner's university. The catalogue
     filter must respect the student's `Student.universityId`.
   - PLATFORM: SUPER_ADMIN only.

   Unpublishing goes back to DRAFT. A problem pinned by an open contest, exam or assignment stays
   usable inside that event, but disappears from the catalogue and pickers. Both publish and
   unpublish write audit entries.
5. **Bulk actions:** select many problems, then verify, publish (to the allowed scope) or
   unpublish. The list filters by status, scope, owner, topic and difficulty.
6. **Visibility:** problems published to a university never leak to other universities: catalogue,
   problem detail, submissions, contest pickers, roadmap, search and leaderboards. Platform
   catalogue problems keep the release allowlist rules.

Frontend:
- Problem Bank for teachers and admins: upload a bundle, show a validation report, show the
  verification status per language, and offer Publish/Unpublish and bulk actions.
- A downloadable bundle template.

Tests:
- bundle validation, draft invisibility, and university versus platform visibility (cross-university
  isolation);
- verification pass and fail, including a bad expected output caught by the reference solution;
- unpublish while pinned in an open exam or contest;
- role limits (a teacher cannot publish PLATFORM).

## Phase 3: Roadmap with progress tracking

Reuse DSA V2's tables: RoadmapChapter (order, title, totalProblems), RoadmapProblem (chapterId,
order, title, difficulty, topic, problemId → CodeClub Problem) and RoadmapProgress (studentId,
roadmapProblemId, status, solvedAt). Make no schema changes unless an index is needed.

1. **Seed:** a seed or admin script builds the default roadmap. Use DSA V2's chapter order and
   titles (`prisma/seed-problems-roadmap.ts` in DSA V2: Learn the Basics, Sorting, Arrays, Binary
   Search, Strings, Linked List, Recursion, Bit Manipulation, Stack/Queue, Sliding Window, Heaps,
   Greedy, Binary Trees, BST, Graphs, DP, Tries, …). Each item links to a released or published
   CodeClub problem chosen by topic and pattern from the 267 problems. Leave out items with no
   matching judged problem. The script is idempotent, keyed by chapter order and item order.
2. **Progress:**
   - SOLVED only after a verified Accepted submission (already written by the solve path; backfill
     existing solves with a one-off script);
   - ATTEMPTED after any submission;
   - IN_PROGRESS when the problem is opened. Clients cannot set SOLVED (DSA V2's
     `resolveVerifiedStatus` rule).
3. **Endpoints** (DSA V2 shapes):
   - `GET /api/practice/roadmap`: chapters, items and the user's status;
   - `GET /api/practice/roadmap/stats`: per chapter solved/total, overall percentage, streak,
     solved by difficulty;
   - `PATCH /roadmap/problems/:id/status`: only NOT_STARTED, IN_PROGRESS or ATTEMPTED; SOLVED is
     verified.
   - Teacher view: roadmap progress per student and per class, as a matrix of chapter completion.
   - Admin: edit the roadmap (reorder chapters and items, add or remove items, which must link to
     visible judged problems).
4. **Frontend:**
   - a Roadmap page with collapsible chapters, progress bars, status badges, "continue where you
     left off", and links into the solver;
   - a dashboard widget;
   - a teacher class progress view.

Tests:
- SOLVED cannot be forged;
- backfill correctness;
- chapter totals;
- visibility: roadmap items hide problems the student cannot see;
- teachers see only their students.

## Phase 4: Live exams (many students at once)

New CodeClub-only tables:
- `PracticeExam`: id, ownerId, universityId, classIds (or a join table), title, instructions,
  startsAt, endsAt (window), durationMinutes (per student), lateJoinMinutes, status
  (DRAFT/SCHEDULED/LIVE/ENDED/RESULTS_RELEASED), integrity settings (requireFullscreen,
  blockPaste, maxFocusLosses), allowed languages, showResults (after release only).
- `PracticeExamProblem`: examId, problemId, position, marks, pinned contentVersion.
- `PracticeExamCandidate`: examId, userId, startedAt, deadline (= min(startedAt + duration +
  extension, endsAt + extension)), extensionMinutes, submittedAt, status (NOT_STARTED,
  IN_PROGRESS, SUBMITTED, AUTO_SUBMITTED, DISQUALIFIED), score, ip and userAgent at start.
- `PracticeExamEvent`: examId, userId, type (FULLSCREEN_EXIT, TAB_HIDDEN, FOCUS_LOST, PASTE,
  COPY, RECONNECT, DEVTOOLS_SUSPECT), at, detail. Rate-limited and capped per candidate.
- `PracticeExamDraft`: examId, userId, problemId, language, code, updatedAt (server autosave
  every ~10 s, so a refresh or crash loses nothing).
- Exam submissions reuse PracticeSubmission with an `examId` link (like competitionId and
  assessmentId), so the judge, verdicts and history are shared.

Rules:
1. **Who:** teachers (own classes) and admins (own university) create exams from problems visible
   to them: released catalogue, university-published, or the owner's verified drafts. Candidates
   are the students enrolled in the selected classes.
2. **Starting:**
   - a student can start between startsAt and startsAt + lateJoinMinutes;
   - the server stores startedAt, and the deadline is computed server-side;
   - all timing uses server time, and the client shows a countdown synced from a
     `serverNow` field.
3. **During the exam:**
   - only exam problems are accessible;
   - practice hints, editorials and the AI are hidden;
   - Run is allowed on sample tests and Submit is judged on hidden tests;
   - unlimited submissions until the deadline, and the best one counts;
   - submits after the deadline are refused, with a small grace period for requests already in
     flight.
4. **Auto-submit:** at the deadline, mark the candidate AUTO_SUBMITTED. Optionally, the latest
   autosaved draft of each problem that was never submitted is judged once, as a "final
   submission". Make this an exam setting with default on. A server job (interval sweep) finalizes
   expired candidates even when the browser is closed.
5. **Scoring:**
   - per problem: marks × (hidden tests passed / total hidden tests) of the best submission;
   - store the per-submission passed and total test counts (the evaluation already computes them;
     persist them);
   - tie-break by earliest time of the best total.

   Results stay hidden from students until the teacher releases them. Release shows score,
   per-problem marks, and verdicts (not hidden inputs).
6. **Integrity:** the client reports events (fullscreen exit, visibility change, blur, paste) and
   the server stores them. The teacher sees counts per student. An optional auto-flag happens above
   maxFocusLosses; there is no automatic disqualification unless the setting is on. Paste blocking
   is a client setting (soft).
7. **Live teacher dashboard:** polling every 5 s, or SSE if simple. It shows joined/started/
   submitted counts and, per student: status, time left, problems solved and partial score, and
   integrity event count. Actions: extend time (one student or everyone), end the exam early, and
   disqualify or reinstate (audited).
8. **Results:** a table with a CSV export (name, register number, class, per-problem marks, total,
   integrity events, submitted time), release and unrelease, and a per-student detail view with
   their code.
9. **Scale ("all at once"):**
   - **Target:** 300 concurrent candidates in one exam.
   - **Judge capacity:** exam submits go through the existing bounded execution queue with a fair
     per-user limit (at most 1 in-flight submit per candidate, so one student cannot flood the
     judge), plus an exam priority over practice traffic while an exam is LIVE.
   - **Keep requests light:** idempotent submit keys; autosave and dashboard endpoints are
     lightweight, indexed, and avoid N+1 queries.
   - **Load test:** add a script (`scripts/exam-load-test.mts`) that simulates N candidates
     against a fake judge, measuring p95 latency and DB connections. Run it with N = 300 and
     record the result.

Frontend:
- **Exam builder:** problems, marks, window, duration, classes, and integrity settings.
- **Student exam lobby:** instructions, countdown to the start, Start button, fullscreen prompt.
- **Exam workspace:** problem tabs, timer, autosave indicator, submit state, final "Finish exam"
  confirmation, and a warning banner on integrity events.
- **Teacher pages:** live dashboard and results page.

Tests:
- the timing rules (late join, deadline, extension, grace period, auto-submit sweep);
- isolation: students outside the classes get 404; problems are inaccessible outside the window;
  no hidden data leaks;
- scoring with partial tests, best submission, and tie-breaks;
- results hidden until release;
- integrity event caps;
- concurrency: double submit, start twice;
- the load-test script runs in CI mode with a small N.

## Execution

- **Order:** Phase 1 → 2 → 3 → 4. Each is one GPT-6.2 Sol run at high reasoning effort.
- **Claude supervises each phase:**
  1. audit GPT's commands;
  2. review the diff (access rules first);
  3. run all gates;
  4. fix or send back;
  5. commit;
  6. update this file's status.
- **Gates:**
  - backend `npx tsc --noEmit -p .` and `npm run typecheck:tools`;
  - root `npm run contracts:check` and `npm run build`;
  - frontend `node --test frontend/tests/*.test.mjs`;
  - the full DB suite `bash D:/cc-ai/local/run-db-tests.sh`;
  - migrations applied with `bash D:/cc-ai/local/migrate-local.sh`.

## Status
- Phase 1 RBAC: done (4 Dec 2026)
- Phase 2 Bulk problems / publish: done (4 Dec 2026)
- Phase 3 Roadmap: done (4 Dec 2026)
- Phase 4 Live exams: done (4 Dec 2026). Open owner questions: exam solves counting toward roadmap/analytics (currently no), auto-enrol students added to a class after scheduling (currently no), class primary teacher seeing admin-created exams, releasing results when a grading attempt failed (currently warned), 5 s submit grace.
