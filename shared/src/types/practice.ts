// Shared wire DTOs. Sync this file to the Fastify module with npm run contracts:sync.
export type PracticeLanguage = 'python' | 'javascript' | 'java' | 'cpp' | 'c' | 'typescript';
export type LanguageChoice = { key: PracticeLanguage; label: string; editor: string; indentSize: number };
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type PracticeVerdict = 'Accepted' | 'Wrong Answer' | 'Compilation Error' | 'Runtime Error' | 'Time Limit Exceeded' | 'Memory Limit Exceeded';
export type SessionUser = { id: string; name: string; email: string; role: 'STUDENT' | 'TEACHER' | 'ADMIN' | 'SUPER_ADMIN' };
export type LeaderboardRow = {
  rank: number; handle: string; college: string | null; xp: number; level: number;
  solved: number; streak: number; easy: number; medium: number; hard: number;
};
export type LeaderboardPage = {
  rows: LeaderboardRow[]; total: number; page: number; limit: number;
  capped: boolean; hasNext: boolean; college?: string;
};
export type CohortImportStatus = 'enrolled' | 'invited' | 'already-member' | 'already-invited' | 'duplicate' | 'invalid-email' | 'unavailable' | 'capacity';
export type CohortImportResult = {
  rows: Array<{ row: number; email: string; status: CohortImportStatus }>;
  summary: Record<CohortImportStatus, number>;
};
export const recruiterRoles = ['Backend', 'Frontend', 'Full Stack', 'Mobile', 'Data / ML', 'DevOps', 'QA', 'Other'] as const;
export type RecruiterRole = typeof recruiterRoles[number];
export type HiringPreferences = { availableForWork: boolean; preferredRole: RecruiterRole | null; expectedGraduation: number | null };
export type LeetCodeStats = {
  username: string; source: 'manual' | 'fetched'; easy: number; medium: number; hard: number;
  total: number; recordedAt: string; stale: boolean;
};
export type CandidateDirectoryRow = HiringPreferences & {
  handle: string; bio: string; college: string | null;
  solved: number; easy: number; medium: number; hard: number; xp: number; level: number; streak: number; topTopics: string[];
  leetcode: LeetCodeStats | null;
};
export type CandidateDirectoryPage = { candidates: CandidateDirectoryRow[]; next: string | null };

export type AssignmentCompletion = {
  id: string; title: string; startsAt: string; dueAt: string; scoringEndsAt: string; archived: boolean; archivedAt: string | null;
  completed: number;
  problems: { id: string; title: string; slug: string | null }[];
  students: { id: string; name: string; email: string; solved: number; missing: string[] }[];
};

export type PracticeNotification = {
  id: string; title: string; message: string; link: string; createdAt: string; readAt: string | null;
};
export type NotificationPage = { notifications: PracticeNotification[]; next: string | null };

export type OfficerStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type InstitutionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
export type InstitutionApplication = {
  id: string; domain: string; name: string; evidence: string; status: InstitutionStatus; version: number;
  submittedAt: string; reviewedAt: string | null; reason: string | null; university: { id: string; name: string } | null;
};
export type InstitutionOnboardingStatus = {
  domain: string | null; emailVerified: boolean; canJoin: boolean; canRequestOfficer: boolean;
  currentUniversity: { id: string; name: string } | null; recognized: { id: string; name: string } | null;
  history: InstitutionApplication[];
};
export type InstitutionReviewQueue = {
  page: number; hasNext: boolean;
  applications: Array<InstitutionApplication & { submittedEmail: string; applicant: { name: string } | null }>;
};
export type OfficerEvidenceInput = {
  kind: 'invitation' | 'staff_id' | 'document' | 'manual_note';
  label: string;
  reference?: string;
  note?: string;
};
export type OfficerEvidence = OfficerEvidenceInput & { addedAt: string };
export type OfficerApplication = {
  id: string; status: OfficerStatus; submittedEmail: string; submittedAt: string;
  reviewedAt: string | null; reason: string | null; evidence: OfficerEvidence[]; version: number;
};
export type OfficerApplicationStatus = {
  university: { id: string; name: string }; email: string; member: boolean; institutionalEmail: boolean; provisionsTeacher: boolean;
  history: OfficerApplication[];
};
export type OfficerReviewQueue = {
  page: number; hasNext: boolean;
  applications: (OfficerApplication & { applicant: { name: string; role: SessionUser['role'] }; university: { id: string; name: string } })[];
};

export type ReadinessCounts = {
  students: number; active: number; easy: number; medium: number; hard: number;
  totalSolved: number; averageSolved: number; activePercent: number; score: number;
};
export type InstitutionReadinessReport = {
  university: { id: string; name: string };
  range: { from: string; to: string };
  totals: ReadinessCounts;
  optedOut: number;
  unassigned: number;
  cohorts: (ReadinessCounts & { id: string; name: string; archived: boolean; topTopics: { topic: string; solves: number }[] })[];
  assignments: { total: number; opportunities: number; completed: number; percent: number };
  rankings: { name: string; solved: number; xp: number; streak: number }[];
};

export const opportunityCategories = ['Internship', 'Job', 'Hackathon', 'Program', 'Research internship', 'Open source program', 'Fellowship', 'Coding competition', 'Student program', 'Scholarship', 'Developer program', 'Other'] as const;

export type OpportunityImportCandidate = {
  title: string; company: string; category: '' | typeof opportunityCategories[number]; summary: string;
  applyUrl: string; sourceUrl: string; closingDate: string; remote: boolean; flags: string[]; invalidFields: string[];
};
export type OpportunityImportReport = {
  imported: Array<{ index: number; id: string; title: string }>;
  duplicates: Array<{ index: number; title: string }>;
  failed: Array<{ index: number; title: string; errors: string[] }>;
};

export type MockInterviewProblem = Pick<ProblemDetail, 'slug' | 'title' | 'topic' | 'difficulty' | 'description' | 'constraints' | 'starterCode' | 'languages' | 'cases'>;
export type MockInterviewTurn = { position: number; answer: string; question: string; createdAt: string };
export type MockInterviewSummary = {
  id: string; slug: string; title: string; difficulty: Difficulty; status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
  startedAt: string; expiresAt: string; serverNow: string; usedMs: number; questions: number;
};
export type MockInterview = MockInterviewSummary & { problem: MockInterviewProblem; turns: MockInterviewTurn[] };
export type MockInterviewList = { enabled: boolean; eligible: boolean; sessions: MockInterviewSummary[] };

export type SolverHintStatus = { enabled: boolean; remaining: number | null; resetAt: string | null };
export type SolverHint = SolverHintStatus & { level: 1 | 2 | 3; hint: string; cached: boolean };

export type CoachingInsights = { strongestArea: string; weakestArea: string; nextStep: string; encouragement: string };
export type CoachingStatus = {
  enabled: boolean; hasActivity: boolean; insights: CoachingInsights | null; generatedAt: string | null; retryAt: string | null;
};

export type ExamDecision = 'PASS' | 'FAIL';
export type ExamProgressEntry = {
  id: string; title: string; score: number; suggestedScore: number; maxScore: number; percentage: number;
  decision: ExamDecision | null; releasedAt: string | null;
};
export type ExamProgress = { taken: number; released: ExamProgressEntry[] };
export type AnalyticsScope = {
  platform: boolean;
  universityId: string | null;
  universityName: string | null;
  universities: Array<{ id: string; name: string }>;
};
export type ExamAnalytics = {
  held: number;
  participants: number;
  taken: number;
  released: number;
  averagePercent: number | null;
  passed: number;
  failed: number;
  results: Array<{ id: string; title: string; startsAt: string; resultsReleasedAt: string | null; candidates: number;
    averagePercent: number; passed: number; failed: number }>;
};
export type RoadmapAnalytics = {
  items: number;
  students: number;
  solved: number;
  attempted: number;
  inProgress: number;
  completionPercent: number | null;
  chapters: Array<{ id: string; title: string; order: number; items: number; solved: number }>;
};

export type LearnerAnalytics = {
  progress: { level: number; xp: number; xpCurrent: number; xpNeeded: number; rank: string; solved: number; streak: { current: number; best: number } };
  submissions: { total: number; accepted: number; rate: number | null; averageRuntimeMs: number | null };
  topics: Array<{ topic: string; solved: number; covered: number; available: number }>;
  weeks: Array<{ start: string; end: string; solved: number }>;
  languages: Array<{ key: string; label: string; submissions: number }>;
  recent: Array<{ id: string; title: string; slug: string | null; language: string; verdict: PracticeVerdict; createdAt: string }>;
  exams: ExamProgress;
};

export type PracticeAnalytics = {
  scope: AnalyticsScope;
  generatedAt: string;
  accounts: { students: number; activeStudents: number; teachers: number; activeTeachers: number;
    recruiters: number; activeRecruiters: number; members: number; activeMembers: number; registrationsToday: number };
  classes: { total: number; active: number };
  approvals: { recruiters: number; officers: number; teachers: number };
  practice: { published: number; submissions: number; accepted: number; acceptanceRate: number | null };
  engagement: { active7Days: number; active30Days: number; previous7Days: number; retained: number; retentionPercent: number | null };
  problems: { published: number; neverSolved: number; mostSolved: AnalyticsProblem[]; leastSolved: AnalyticsProblem[] };
  roadmap: RoadmapAnalytics;
  languages: Array<{ language: string; submissions: number; accepted: number }>;
  exams: ExamAnalytics;
};
export type AnalyticsProblem = { slug: string; title: string; difficulty: Difficulty; acceptedCount: number };
export type PracticeAnalyticsTrend = {
  bucket: 'daily' | 'weekly' | 'monthly';
  periods: Array<{ start: string; end: string; label: string; registrations: number; submissions: number; accepted: number }>;
};

export type PracticeAccount = {
  id: string; name: string; email: string; role: SessionUser['role'];
  isActive: boolean; approvalStatus: 'APPROVED' | 'PENDING' | 'REJECTED';
  createdAt: string; suspendedAt: string | null;
};

export type PracticeAccountPage = { accounts: PracticeAccount[]; next: string | null };

export type PracticeAuditPage = {
  entries: Array<{
    id: string; area: 'catalogue' | 'community' | 'placement' | 'membership' | 'accounts'; action: string; createdAt: string;
    actor: { name: string; email: string } | null;
    target: { id: string | null; type: string | null; label: string | null; state: string | null; reason: string | null };
  }>;
  next: string | null;
};

export type AmbassadorStatus = {
  application: {
    id: string; state: 'PENDING' | 'APPROVED' | 'REJECTED'; collegeName: string; collegeDomain: string | null;
    appliedAt: string; rejectionReason: string | null;
  } | null;
  dashboard: {
    referral: string | null; referred: number; earnedDays: number; bankedDays: number; billingEnabled: boolean;
    milestones: Array<{ id: string; threshold: number; rewardDays: number; achieved: boolean; claimed: boolean }>;
  } | null;
};

export type PracticePlanId = 'pro_monthly' | 'pro_yearly' | 'founding_lifetime' | 'lifetime';
export type PracticeGrantPlanId = PracticePlanId | 'ambassador_reward';
export type PracticePlanCatalogue = {
  enabled: boolean; checkoutAvailable: boolean;
  plans: Array<{ id: PracticePlanId; label: string; amountPaise: number; currency: 'INR'; durationDays: number | null }>;
};
export type PracticeMembership = {
  enabled: boolean; plan: PracticeGrantPlanId | 'free'; expiresAt: string | null;
  profilePdf: { remaining: number | null; month: string };
};

export type ProfileActivityReport = {
  name: string; handle: string | null; generatedAt: string;
  solved: number; xp: number; level: number; streak: { current: number; best: number };
  difficulty: Record<Difficulty, number>;
  strongestTopics: Array<{ topic: string; solved: number }>;
  recentSolves: Array<{ title: string; difficulty: Difficulty; solvedAt: string }>;
};

export type ProfileSnapshot = {
  id: string; handle: string; signedAt: string; solved: number;
  easy: number; medium: number; hard: number; xp: number; level: number;
};
export type ProfileVerification = { status: 'verified' | 'changed'; snapshot: ProfileSnapshot } | { status: 'invalid' };

export type CertificateSummary = { id: string; track: string; title: string; createdAt: string };
export type CertificateDocument = CertificateSummary & { issuerName: string; kind: 'certification' | 'practice-path' };
export type CertificationTrack = {
  id: string; title: string; topic: string; required: number; solved: number; certificateId: string | null;
};
export const weightedExpectation = { distribution: 'weighted-indices' } as const;
export type PracticeCase = { index: number; input: string; expected: string; comparison?: typeof weightedExpectation.distribution };
export type PracticeCaseResult = PracticeCase & { actual: string; passed: boolean; error: string | null; time: number | null; memory: number | null };
export type ProblemSummary = { id: string; slug: string; title: string; topic: string; difficulty: Difficulty; saved: boolean; languages?: PracticeLanguage[]; executionPending?: boolean; status: 'NOT_STARTED' | 'ATTEMPTED' | 'SOLVED' };
export type ProblemEvent = { competitionId?: string; assessmentId?: string; assignmentId?: string };

export type ProblemBankScope = 'DRAFT' | 'UNIVERSITY' | 'PLATFORM';
export type ProblemBankStatus = 'NOT_RUN' | 'PENDING' | 'VERIFIED' | 'UNVERIFIED' | 'FAILED';
export type ProblemBankVerification = {
  contentVersion: number;
  checkedAt: string;
  languages: Array<{ language: PracticeLanguage; status: 'passed' | 'failed'; method: 'reference' | 'starter'; durationMs: number; reason?: string }>;
};
export type ProblemBankPage = {
  page: number;
  hasNext: boolean;
  canPublishPlatform: boolean;
  problems: Array<{
    slug: string; title: string; topic: string; difficulty: ProblemSummary['difficulty']; owner: string | null;
    scope: ProblemBankScope; status: ProblemBankStatus; languages: PracticeLanguage[];
    verification: ProblemBankVerification | null; canManage: boolean;
  }>;
};
export type ProblemBankImportReport = {
  problems: Array<{ index: number; slug: string; ok: boolean; error?: string; imported?: boolean;
    visibleCases?: number; hiddenCases?: number; languages?: PracticeLanguage[] }>;
};
export type ProblemBankActionReport = { problems: Array<{ slug: string; ok: boolean; error?: string }> };
export type ProblemBankTests = {
  contentVersion: number;
  examples: Array<{ input: string; output: string; explanation?: string }>;
  testcases: Array<{ input: Record<string, unknown>; expectedOutput: unknown }>;
  hiddenTestcases: Array<{ input: Record<string, unknown>; expectedOutput: unknown }>;
};

export type ProblemDetail = Omit<ProblemSummary, 'languages'> & {
  publicReading?: false;
  roadmapProblemIds?: string[];
  examples?: Array<{ input: string; output: string; explanation?: string }>;
  description: string;
  contestOnly?: true;
  constraints: string[];
  hints: string[];
  starterCode: Partial<Record<PracticeLanguage, string>>;
  languages: LanguageChoice[];
  note: string;
  editorial: string | null;
  editorialLocked?: boolean;
  hintsLocked?: boolean;
  visualizerPath?: string;
  cases: PracticeCase[];
};

export type RoadmapStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'ATTEMPTED' | 'SOLVED';
export type RoadmapItem = {
  id: string; chapterId: string; order: number; title: string; topic: string; difficulty: ProblemSummary['difficulty'];
  problemId: string; problem: { slug: string }; myStatus: RoadmapStatus; solvedAt: string | null;
  leetcodeUrl: string | null; createdAt: string;
};
export type RoadmapChapter = {
  id: string; order: number; title: string; createdAt: string; totalProblems: number; solvedCount: number; problems: RoadmapItem[];
};
export type Roadmap = {
  chapters: RoadmapChapter[]; next: { id: string; chapterId: string; slug: string; title: string } | null;
};
export type RoadmapChapterSummary = { id: string; order: number; title: string; total: number; solved: number };
export type RoadmapStats = {
  chapters: RoadmapChapterSummary[]; total: number; solved: number; percentage: number;
  streak: { current: number; best: number }; solvedByDifficulty: Record<ProblemSummary['difficulty'], number>; next: Roadmap['next'];
};
export type RoadmapStudent = { id: string; name: string; registerNumber: string };
export type RoadmapClassProgress = {
  cohort: { id: string; name: string }; chapters: Array<Omit<RoadmapChapterSummary, 'solved'>>;
  students: Array<RoadmapStudent & { chapters: Array<Pick<RoadmapChapterSummary, 'id' | 'total' | 'solved'>> }>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
};
export type RoadmapStudentProgress = {
  cohort: RoadmapClassProgress['cohort']; student: RoadmapStudent; roadmap: Roadmap; stats: RoadmapStats; exams: ExamProgress;
};
export type RoadmapProblemOption = Pick<ProblemSummary, 'id' | 'slug' | 'title' | 'topic' | 'difficulty'>;
export type RoadmapAdminView = {
  canReorderChapters: boolean; chapters: Array<Pick<RoadmapChapter, 'id' | 'order' | 'title'> & {
    problems: Array<{ id: string; order: number; chapterId: string; problem: RoadmapProblemOption }>;
  }>;
};
export type RunResult = { results: PracticeCaseResult[]; compileFailed: boolean; error: string | null };
export type PracticeReflectionRating = 'easy' | 'manageable' | 'challenging' | 'reallyDifficult';

export type Submission = {
  id: string;
  verdict: PracticeVerdict;
  language: PracticeLanguage;
  passed: number;
  total: number;
  visiblePassed: number;
  hiddenPassed: number;
  createdAt: string;
  runtimeMs: number | null;
  memoryKb: number | null;
  diagnostic: string | null;
  reflectionRating: PracticeReflectionRating | null;
};
export type SubmissionResult = Submission & {
  percentiles: { runtime: number | null; memory: number | null } | null;
};
export type SubmissionDetail = SubmissionResult & { code: string };
export type SubmitResult = { submission: SubmissionResult; solved: boolean };
export type CompilerResult = {
  status: 'Finished' | Exclude<PracticeVerdict, 'Accepted'>;
  stdout: string;
  stderr: string;
  compileOutput: string;
  time: number | null;
  memory: number | null;
  truncated: boolean;
};

export interface WeeklyReviewPreference {
  eligible: boolean;
  emailVerified: boolean;
  deliveryEnabled: boolean;
  enabled: boolean;
  lastSentAt: string | null;
}

export type AuthSession = { user: SessionUser; accessToken: string };
export type FirstLoginChallenge = { mustResetPassword: true; resetToken: string; expiresIn: number };
export type LoginResult = AuthSession | FirstLoginChallenge;

export type AdminPagination = { page: number; limit: number; total: number; totalPages: number };
type UniversityReference = { id: string; name: string };
export type AdminUniversity = UniversityReference & {
  shortName: string | null; emailDomains: string[]; maxStudents: number | null; maxTeachers: number | null; isActive: boolean;
};
export type UniversityAdmin = Pick<SessionUser, 'id' | 'name' | 'email' | 'role'> & {
  isActive: boolean; adminProfile: { university: UniversityReference } | null;
};
export type AdminStudentFields = { registerNumber: string; degree: string; batch: string };
export type AdminUserSummary = {
  userId: string; name: string; email: string; role: SessionUser['role']; isActive: boolean;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED'; approvedAt: string | null;
  rejectionReason: string | null; emailVerified: boolean; loginCount: number; lastLoginAt: string | null; createdAt: string;
};
export type AdminUser = AdminUserSummary & {
  approvedBy: string | null; updatedAt: string; emailVerifiedAt: string | null;
  student: (AdminStudentFields & { university: UniversityReference; universityName: string }) | null;
  teacher: { department: string | null; university: UniversityReference; universityName: string } | null;
  adminProfile: UniversityAdmin['adminProfile'];
};
export type AdminUsers = { users: AdminUserSummary[]; pagination: AdminPagination };
export type AdminStats = {
  total: number; active: number; inactive: number; pendingApprovals: number; byRole: Record<SessionUser['role'], number>;
};
export type AdminClassSummary = {
  id: string; name: string; code: string; degree: string; batch: string; university: UniversityReference;
  primaryTeacher: { userId: string; name: string; email: string } | null;
  enrollmentCount: number; isActive: boolean; archivedAt: string | null;
  startDate: string | null; endDate: string | null; createdAt: string;
};
export type AdminClass = AdminClassSummary & {
  semester: string | null; academicYear: string | null; maxStudents: number; updatedAt: string;
  enrollments: { studentId: string; studentName: string; studentEmail: string; enrolledAt: string }[];
};
export type AdminClasses = { classes: AdminClassSummary[]; pagination: AdminPagination & { hasNext: boolean; hasPrev: boolean } };
export type AdminClassStats = { total: number; active: number; inactive: number; byDegree: Record<string, number>; lastComputedAt: string };

export type AdminBulkKind = 'students' | 'teachers';
export type AdminBulkFailure = { row: number; email: string; error: string };
export type AdminBulkPreview = {
  valid: ({ row: number; name: string; email: string } & (AdminStudentFields | { department: string }))[];
  invalid: AdminBulkFailure[]; summary: { total: number; valid: number; invalid: number };
};
export type AdminBulkImport = {
  importId: string; success: { row: number; userId: string; name: string; email: string; temporaryPassword?: string }[];
  failed: AdminBulkFailure[]; summary: { total: number; successful: number; failed: number }; mustResetPassword: true;
};
export type ExamStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ENDED' | 'RESULTS_RELEASED';
export type ExamCandidateStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'DISQUALIFIED';
export type ExamEventType = 'FULLSCREEN_EXIT' | 'TAB_HIDDEN' | 'FOCUS_LOST' | 'PASTE' | 'COPY' | 'RECONNECT' | 'DEVTOOLS_SUSPECT';

export type ExamSettings = {
  title: string;
  instructions: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  lateJoinMinutes: number;
  submitGraceSeconds: number;
  requireFullscreen: boolean;
  blockPaste: boolean;
  maxFocusLosses: number;
  autoDisqualify: boolean;
  autoSubmitDrafts: boolean;
  allowedLanguages: PracticeLanguage[];
};

export type ExamSummary = ExamSettings & { id: string; status: ExamStatus };
export type ExamProblemTab = { id: string; title: string; slug: string; marks: number };
export type ExamBuilderOptions = {
  universities: { id: string; name: string }[];
  universityId: string | null;
  classes: { id: string; name: string; code: string }[];
  problems: { slug: string; title: string; topic: string; difficulty: string; languages: PracticeLanguage[]; unverified: boolean }[];
};
export type ExamBuilderInput = ExamSettings & {
  universityId?: string;
  classIds: string[];
  problems: { slug: string; marks: number }[];
};
export type ExamLobby = {
  exam: ExamSummary;
  serverNow: string;
  status: ExamCandidateStatus;
  canStart: boolean;
  canWork: boolean;
  deadline: string | null;
  submittedAt: string | null;
  focusLosses: number;
  flagged: boolean;
  problems: ExamProblemTab[];
  latestReceipt: ExamReceipt | null;
};
export type ExamDraft = { language: PracticeLanguage; code: string; updatedAt: string };
export type ExamProblem = ExamProblemTab & Pick<ProblemDetail, 'description' | 'constraints' | 'examples' | 'cases' | 'starterCode' | 'languages'> & {
  drafts: ExamDraft[];
};
export type ExamReceipt = { id: string; status: 'QUEUED' | 'GRADED' | 'FAILED'; problemId: string };
export type ExamProblemResult = {
  problemId: string;
  awarded: number;
  finalMarks: number | null;
  finalAwarded: number;
  verdict: Submission['verdict'] | null;
  hiddenPassed: number | null;
  hiddenTotal: number | null;
};
export type ExamStudentResult = {
  exam: ExamSummary;
  status: ExamCandidateStatus;
  score: number;
  suggestedScore: number;
  maxScore: number;
  decision: ExamDecision | null;
  comment: string | null;
  problems: (ExamProblemResult & ExamProblemTab)[];
};
export type ExamStaffCandidate = {
  id: string;
  name: string;
  registerNumber: string | null;
  classNames: string[];
  status: ExamCandidateStatus;
  startedAt: string | null;
  deadline: string | null;
  submittedAt: string | null;
  score: number;
  finalScore: number;
  bestScoreAt: string | null;
  problemsSolved: number;
  eventCount: number;
  focusLosses: number;
  flagged: boolean;
  decision: ExamDecision | null;
  comment: string | null;
  reviewedAt: string | null;
  reviewed: boolean;
};
export type ExamFailedAttempt = { id: string; userId: string; problemId: string };
export type ExamDashboard = {
  exam: ExamSummary;
  serverNow: string;
  classIds: string[];
  universityId: string;
  canManage: boolean;
  problems: ExamProblemTab[];
  counts: { enrolled: number; joined: number; started: number; submitted: number; pendingGrading: number; failedGrading: number; unreviewed: number };
  failedAttempts: ExamFailedAttempt[];
  candidates: ExamStaffCandidate[];
};
export type ExamStaffResults = ExamDashboard & { marks: Record<string, ExamProblemResult[]> };
export type ExamStaffDetail = {
  candidate: ExamStaffCandidate;
  problems: ExamProblemTab[];
  marks: Array<{ problemId: string; suggested: number; finalMarks: number | null; verdict: Submission['verdict'] | null;
    hiddenPassed: number | null; hiddenTotal: number | null }>;
  hasMore: boolean;
  submissions: (Submission & { problemId: string; code: string; hiddenTotal: number | null })[];
  events: { id: string; type: ExamEventType; at: string; detail: string | null }[];
};
export type ExamRosterStudent = {
  id: string; name: string; registerNumber: string | null; classNames: string[]; enrolled: boolean;
};
export type ExamRoster = { students: ExamRosterStudent[] };
