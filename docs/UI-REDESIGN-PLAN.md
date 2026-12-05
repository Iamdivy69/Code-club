# CodeClub UI/UX redesign plan (5 Dec 2026)

Owner request: "redesign the whole platform … easier to test and improved UI/UX … take LeetCode's
inspiration … in my theme that is used in DSA V2 … use the design skills installed … implement
overnight with DeepSeek".

## Goals
1. A modern, calm, fast interface that feels like a serious coding platform. LeetCode's information
   architecture and workflows are the inspiration (problem table, split-pane solver, console tabs,
   verdict panel, contest pages); its visuals are not copied.
2. DSA V2's visual identity: deep "void" dark theme, cyan accent, Syne and JetBrains Mono, and
   DSA V2's easing curves. Light mode keeps parity.
3. Easier to test. Every page has clear headings and stable, labelled controls. Key elements carry
   `data-testid` attributes, and loading, empty and error states are explicit.
4. Make no functional changes. API calls, routes, contracts, permissions and judging stay exactly
   as they are. This is a presentation-layer redesign only.

## Design sources (agents must read these files and apply them)
- **Anti-"AI slop"** (distinctive, intentional design, no generic AI look):
  `C:/Users/patha/.agents/skills/frontend-design/SKILL.md`.
- **UI craft, polish and micro-interactions:** `C:/Users/patha/.claude/skills/emil-design-eng/SKILL.md`.
- **Restraint, typography, motion and depth:** `C:/Users/patha/.claude/skills/apple-design/SKILL.md`.
- **Motion:** `C:/Users/patha/.claude/skills/animate/SKILL.md`, `review-animations/SKILL.md` and
  `improve-animations/SKILL.md` (same folder). Keep motion sub-300 ms, transform/opacity only, with
  reduced-motion support.
- **Mobile behaviour:** `C:/Users/patha/.claude/skills/mobile-native/SKILL.md`.
- **Toasts, if added:** `C:/Users/patha/.claude/skills/ask-sonner/SKILL.md`.
- **Theme reference** (read-only):
  - `D:/PROJECTS/DSA V2/frontend/src/styles/index.css` (CSS variables, dark and light);
  - `D:/PROJECTS/DSA V2/frontend/tailwind.config.js` (fonts and breakpoints);
  - DSA V2 pages under `D:/PROJECTS/DSA V2/frontend/src/pages`, for component feel.

## Theme tokens (port from DSA V2, keep names compatible for the future merge)
- **Surfaces and text:** `--surface-root/bg/panel/card/input/hover/chip`,
  `--border-default/strong/subtle/accent-soft`, `--text-primary/secondary/muted/faint`,
  `--accent #22d3ee`, `--accent-text`, `--accent-deep`, plus the syntax colours. Dark is the default;
  light mode uses DSA V2's light values.
- **Status colours** (CodeClub additions, tuned to the theme, AA contrast in both modes):
  - Easy, Medium and Hard difficulty;
  - verdicts: Accepted, Wrong Answer, TLE, MLE, Runtime Error, Compile Error;
  - roles: Student, Teacher, Admin, Super Admin.
- **Fonts:** Syne for headings and UI, JetBrains Mono for code and numbers, served locally if the
  fonts are already available. Otherwise use a system fallback. No external CDN without need.
- **Easing:** `--ease-out cubic-bezier(0.23,1,0.32,1)` and `--ease-in-out`, with durations of 150,
  240 and 320 ms.

## Phases (one DeepSeek run each; every phase must pass the gates before the next)

### R0: Foundation and app shell
- Tokens in `frontend/src/styles/index.css`, mapped into Tailwind (`theme.extend.colors` uses
  `var(...)`). Theme toggle in `app/theme.tsx`, persisted, with no flash on load.
- A component kit in `frontend/src/ui/`:
  - Button (primary, secondary, ghost, danger; sizes; loading state)
  - IconButton, Input, Textarea, Select, Checkbox, Switch
  - Card, Badge (difficulty, verdict, role, status), Tabs, Table (sortable header, sticky,
    zebra-free, row hover), Pagination
  - Modal/Dialog, Sheet, Dropdown menu, Tooltip, Toast
  - Skeleton, EmptyState, ErrorState, PageHeader (title, subtitle, actions), Stat, ProgressBar/Ring,
    Kbd, CodeBlock

  Every component is accessible: focus-visible rings, ARIA, keyboard support, and 44 px touch
  targets.
- App shell (LeetCode-like layout, DSA V2 look):
  - a slim top bar with logo, primary nav (Problems, Roadmap, Contests, Exams, Study, and Admin by
    role), search (Ctrl+K command palette that jumps to problems and pages), notifications bell,
    theme toggle and avatar menu (profile, settings, sign out);
  - a role-aware secondary nav where needed;
  - a responsive mobile drawer.

### R1: Problems and the solver (the core experience)
- **Problem list:** LeetCode-style table with status icon (solved, attempted), title, difficulty
  badge, topic tags, and acceptance or solved count where the API provides it. It has search,
  filters (difficulty, topic, status, language), sort and pagination or virtual scroll, plus a
  progress summary card (solved by difficulty ring) and a "pick one" button.
- **Solver**, with resizable split panes (react-resizable-panels):
  - Left tabs: Description (examples in styled blocks, constraints, hints as collapsible items),
    Editorial, Submissions (history list → code view).
  - Right: editor toolbar (language select, reset, settings for font size and tab size),
    Monaco themed with DSA V2 syntax colours, and a bottom console with Testcase and Result tabs.
  - Run and Submit buttons, with Ctrl+Enter for Run and Ctrl+Shift+Enter for Submit.
  - **Result panel:** a large verdict title in the verdict colour, "X / Y testcases passed",
    runtime and memory cards with the "beats P%" bar, a clear "Not enough submissions" state, and a
    diff view for Wrong Answer (input, output, expected).
  - Remember the layout and language per problem.
- **Compiler page:** same editor and console look.

### R2: Learner pages
- Dashboard/Study, Roadmap (chapter accordion, progress rings, "continue", a streak), profile
  (stats, heatmap-style activity if the data exists, certificates), leaderboards, notifications,
  community, daily quiz, mock interviews and practice plans. Consistent PageHeader, cards and
  empty states.

### R3: Contests, exams and classes
- **Contests and battles:** list (upcoming, live, past), detail with countdown, problem list and a
  live leaderboard, and the battle lobby.
- **Exams:**
  - builder as a stepper (details → problems and marks → schedule and grace → integrity →
    classes → review);
  - student lobby (instructions, countdown, Start);
  - an exam workspace that is the solver with an exam header (timer, problem tabs, autosave
    indicator, Finish button);
  - integrity warnings as calm banners;
  - teacher live dashboard (status chips, time left, progress, events) and a grading/results table
    (suggested vs final marks, PASS/FAIL, comment, release with an unreviewed warning, CSV).
- **Placement, cohorts and assignments** in the same style.

### R4: Admin and teacher tools
- Admin console:
  - users table with filters and bulk actions;
  - pending-teacher approvals;
  - classes;
  - bulk CSV import as a stepper (upload → preview with row errors → confirm → results with a
    download);
  - universities and admins;
  - audit log;
  - analytics with charts (simple SVG or CSS bars, no heavy chart library unless one is already
    present).
- Problem Bank: upload → validation report → verification status per language (chips), bulk
  publish and unpublish, scope badges, test editor.
- Roadmap editor and teacher problem import.

### R5: Polish, accessibility and the test pass
- A motion pass (review-animations and improve-animations rules) and an anti-slop review
  (frontend-design checklist): consistent spacing scale, typography scale, radius scale and icon
  sizes.
- Accessibility: WCAG AA contrast in both themes, keyboard paths, `prefers-reduced-motion`.
- Responsive checks at 375, 768, 1280 and 1536 px. Loading skeletons, empty states and error
  states everywhere.
- Screenshot every page in dark and light (Playwright, `.v3-qa/redesign-shots/`) and fix visual
  bugs found.
- Re-run the QA E2E suite (`.v3-qa/e2e/`) and update selectors only where the markup changed, never
  the asserted behaviour.

## Gates for every phase
- `npm run build` (root)
- `node --test frontend/tests/*.test.mjs`
- `npm run contracts:check`
- `cd backend && npx tsc --noEmit -p .`
- At the end of R5: the full DB suite `bash D:/cc-ai/local/run-db-tests.sh` and the E2E suite.
- No changes to backend, shared contracts, API calls or routes, except adding `data-testid`.

## Execution
Overnight, DeepSeek V4.1 Flash (max) runs through opencode, one phase per run, in a visible window.
A runner script audits each phase, runs the gates and commits locally if they pass. If a phase
fails its gates, DeepSeek gets one fix-up run; if that also fails, the chain stops and leaves the
changes uncommitted for review. Nothing is pushed.

## Status
- R0 Foundation: done (tokens, theme, UI kit, app shell; screenshots in `.v3-qa/redesign-shots/R0/`)
- R1 Problems and solver: done (catalogue, split-pane solver, compiler; screenshots in `.v3-qa/redesign-shots/R1/`)
- R2 Learner pages: done (dashboard, roadmap, profile, leaderboard, notifications, community, daily quiz, mock interviews, plans and certifications; screenshots in `.v3-qa/redesign-shots/R2/`)
- R3 Contests, exams, classes: done (contests and battle lobby, exam builder stepper, student lobby and workspace, teacher live dashboard and grading, placement and cohorts; screenshots in `.v3-qa/redesign-shots/R3/`)
- R4 Admin and teacher tools: done (2026-12-05)
- R5 Polish, a11y, test pass: done (2026-12-05)
