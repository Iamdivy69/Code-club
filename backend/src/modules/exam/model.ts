import { Prisma, type PracticeExam, type PracticeExamCandidate } from '@prisma/client';
import { z } from 'zod';
import { enabledAccount } from '../../auth/account-state.js';
import { requireTeacherOrAdminActor } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { recordPracticeAudit } from '../admin/audit.js';
import { missing, selectedUniversity } from '../admin/scope.js';
import { openPracticeClass } from '../placement/cohort-roster.js';
import { bankExamples } from '../practice/bank-bundle.js';
import type { ExamLobby, ExamProblemTab, ExamReceipt, ExamSummary, PracticeLanguage } from '../practice/contracts.js';
import type { ExecutionPolicy } from '../practice/execution-policy.js';
import { languageKey, languages, startersSchema } from '../practice/languages.js';
import { importedDisplay } from '../practice/problem-spec.js';
import { readPracticeProblem } from '../practice/repository.js';
import { publicCase } from '../practice/service.js';
import { bankDraftOwner, bankInstitution, lockProblemPins, publishedPracticeFor } from '../practice/visibility.js';

export const minute = 60_000;
export const submissionGraceMs = 5_000;
export const maxSubmitGraceSeconds = 300;
export const eventCap = 200;
export const examTransaction = { maxWait: 15_000, timeout: 10_000 };
const distinct = (values: string[]) => new Set(values).size === values.length;
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
export const uuid = z.uuid().transform((value) => value.toLowerCase());
export const examIdInput = z.object({ examId: uuid });
export const examProblemInput = examIdInput.extend({ problemId: uuid });
export const candidateInput = examIdInput.extend({ candidateId: uuid });
export const examSource = z.strictObject({ language: languageKey, code: z.string().max(50_000) });
export const examCode = examSource.extend({ code: examSource.shape.code.refine((code) => code.trim().length > 0) });
const selection = z.object({ slug: z.string().min(1).max(200), marks: z.number().int().min(1).max(1000) });
export const examInput = z.strictObject({
  universityId: uuid.optional(),
  classIds: z.array(uuid).min(1).max(50).refine(distinct),
  problems: z.array(selection).min(1).max(20).refine((rows) => distinct(rows.map(({ slug }) => slug))),
  title: z.string().trim().min(1).max(150),
  instructions: z.string().trim().max(12_000).default(''),
  startsAt: timestamp,
  endsAt: timestamp,
  durationMinutes: z.number().int().min(1).max(720),
  lateJoinMinutes: z.number().int().min(0).max(720),
  submitGraceSeconds: z.number().int().min(0).max(maxSubmitGraceSeconds).default(5),
  requireFullscreen: z.boolean().default(false),
  blockPaste: z.boolean().default(false),
  maxFocusLosses: z.number().int().min(0).max(eventCap).default(3),
  autoDisqualify: z.boolean().default(false),
  autoSubmitDrafts: z.boolean().default(true),
  allowedLanguages: z.array(languageKey).min(1).max(Object.keys(languages).length).refine(distinct),
}).refine(({ startsAt, endsAt, lateJoinMinutes }) => +endsAt > +startsAt && +startsAt + lateJoinMinutes * minute <= +endsAt);

export const tabSelect = {
  marks: true,
  problem: { select: { id: true, title: true, slug: true } },
} satisfies Prisma.PracticeExamProblemSelect;

export function examTab(row: Prisma.PracticeExamProblemGetPayload<{ select: typeof tabSelect }>): ExamProblemTab {
  return { ...row.problem, marks: row.marks };
}

export function summary(exam: PracticeExam, now: Date): ExamSummary {
  const { id, title, instructions, startsAt, endsAt, endedEarlyAt, durationMinutes, lateJoinMinutes, submitGraceSeconds, status,
    requireFullscreen, blockPaste, maxFocusLosses, autoDisqualify, autoSubmitDrafts, allowedLanguages } = exam;
  return {
    id, title, instructions, startsAt: startsAt.toISOString(), endsAt: (endedEarlyAt ?? endsAt).toISOString(),
    durationMinutes, lateJoinMinutes, submitGraceSeconds, status: status === 'SCHEDULED' && startsAt <= now ? 'LIVE' : status,
    requireFullscreen, blockPaste, maxFocusLosses, autoDisqualify, autoSubmitDrafts, allowedLanguages: allowedLanguages.map((value) => languageKey.parse(value)),
  };
}

export function graceMs(exam: Pick<PracticeExam, 'submitGraceSeconds'>) {
  return exam.submitGraceSeconds * 1_000;
}

export function deadlineFor(exam: PracticeExam, startedAt: Date, extension: number) {
  return new Date(Math.min(+startedAt + (exam.durationMinutes + extension) * minute, +exam.endsAt + extension * minute,
    exam.endedEarlyAt ? +exam.endedEarlyAt : Infinity));
}

export function canStart(exam: PracticeExam, now: Date, candidate?: PracticeExamCandidate) {
  return scheduled(exam) && !exam.endedEarlyAt && now >= exam.startsAt && now < exam.endsAt &&
    (Boolean(candidate?.lateAddedAt) || +now <= +exam.startsAt + exam.lateJoinMinutes * minute);
}

export function scheduled(exam: PracticeExam) {
  return exam.status === 'SCHEDULED' || exam.status === 'LIVE';
}

export function canWork(exam: PracticeExam, candidate: PracticeExamCandidate, now: Date) {
  return scheduled(exam) && !exam.endedEarlyAt && candidate.status === 'IN_PROGRESS' &&
    candidate.deadline !== null && candidate.deadline > now;
}

export function requireWork(exam: PracticeExam, candidate: PracticeExamCandidate, now: Date) {
  if (!canWork(exam, candidate, now)) missing('Exam problem');
}

/** A submission may use the grace window only when its request arrived before the deadline. */
export function touchesDeadline(deadline: Date | null, receivedAt: Date, now: Date, grace = submissionGraceMs) {
  return deadline !== null && receivedAt < deadline && +now < +deadline + grace;
}

export async function lockExam(db: Prisma.TransactionClient, examId: string, exclusive = false) {
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM practice_exams WHERE id = ${examId}::uuid FOR ${exclusive ? Prisma.sql`UPDATE` : Prisma.sql`SHARE`}
  `);
  if (!rows.length) missing('Exam');
}

export async function lockCandidate(db: Prisma.TransactionClient, examId: string, userId: string) {
  await db.$queryRaw`SELECT user_id FROM practice_exam_candidates
    WHERE exam_id = ${examId}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
}

export const eligibleStudent = { ...enabledAccount, role: 'STUDENT', mustResetPassword: false, mfaEnabled: false,
  practiceAccountRestriction: { is: null } } satisfies Prisma.UserWhereInput;
const examMembership = (exam: PracticeExam) => ({
  universityId: exam.universityId,
  enrollments: { some: { classId: { in: exam.classIds }, class: { ...openPracticeClass, universityId: exam.universityId } } },
} satisfies Prisma.StudentWhereInput);

export async function autoEnrollCandidate(db: Prisma.TransactionClient, exam: PracticeExam, userId: string, now = new Date()) {
  if (!scheduled(exam) || exam.endedEarlyAt || now >= exam.endsAt || +now > +exam.startsAt + exam.lateJoinMinutes * minute) return;
  const rows = await db.classStudent.findMany({
    where: { studentId: userId, classId: { in: exam.classIds },
      student: { universityId: exam.universityId, user: eligibleStudent },
      class: { ...openPracticeClass, universityId: exam.universityId } },
    select: { class: { select: { name: true } } },
  });
  if (!rows.length) return;
  await db.practiceExamCandidate.createMany({
    data: [{ examId: exam.id, userId, classNames: [...new Set(rows.map((row) => row.class.name))].sort() }],
    skipDuplicates: true,
  });
}

/** Catches students added to a selected class after scheduling, until each exam's late-join cut-off. */
export async function syncExamEnrollments(db: Prisma.TransactionClient, userId: string, now = new Date()) {
  const memberships = await db.classStudent.findMany({
    where: { studentId: userId, class: { ...openPracticeClass, university: { isActive: true } } },
    select: { classId: true, class: { select: { id: true, name: true, universityId: true } } },
  });
  if (!memberships.length) return;
  const classIds = memberships.map(({ classId }) => classId);
  const exams = await db.practiceExam.findMany({
    where: { status: { in: ['SCHEDULED', 'LIVE'] }, endedEarlyAt: null, endsAt: { gt: now },
      university: { isActive: true }, classIds: { hasSome: classIds } },
    select: { id: true, startsAt: true, lateJoinMinutes: true, classIds: true, universityId: true },
  });
  const data = exams.flatMap((exam) => {
    if (+now > +exam.startsAt + exam.lateJoinMinutes * minute) return [];
    const names = memberships.filter(({ class: row }) => exam.classIds.includes(row.id) &&
      row.universityId === exam.universityId).map(({ class: row }) => row.name);
    if (!names.length) return [];
    return [{ examId: exam.id, userId, classNames: [...new Set(names)].sort() }];
  });
  if (data.length) await db.practiceExamCandidate.createMany({ data, skipDuplicates: true });
}

export async function candidateFor(db: Prisma.TransactionClient, examId: string, userId: string, lock = false) {
  if (lock) {
    await lockExam(db, examId);
    await lockCandidate(db, examId, userId);
  }
  const exam = await db.practiceExam.findFirst({
    where: { id: examId, status: { not: 'DRAFT' }, university: { isActive: true } },
  });
  if (!exam) return missing('Exam');
  const where = { examId, userId, user: { ...eligibleStudent, student: examMembership(exam) } };
  let candidate = await db.practiceExamCandidate.findFirst({ where });
  if (!candidate) {
    await autoEnrollCandidate(db, exam, userId);
    if (lock) await lockCandidate(db, examId, userId);
    candidate = await db.practiceExamCandidate.findFirst({ where });
  }
  if (!candidate) return missing('Exam');
  return { exam, candidate };
}

export async function lobby(db: Prisma.TransactionClient, exam: PracticeExam, candidate: PracticeExamCandidate): Promise<ExamLobby> {
  const now = new Date();
  const working = canWork(exam, candidate, now);
  const [problems, latest] = working ? await Promise.all([
    db.practiceExamProblem.findMany({ where: { examId: exam.id }, orderBy: { position: 'asc' }, select: tabSelect }),
    db.practiceExamAttempt.findFirst({ where: { examId: exam.id, userId: candidate.userId, automatic: false },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: receiptSelect }),
  ]) : [[], null];
  return {
    exam: summary(exam, now), serverNow: now.toISOString(), status: candidate.status,
    canStart: candidate.status === 'NOT_STARTED' && canStart(exam, now, candidate), canWork: working,
    deadline: candidate.deadline?.toISOString() ?? null,
    submittedAt: candidate.submittedAt?.toISOString() ?? null,
    focusLosses: candidate.focusLosses, flagged: candidate.focusLosses > exam.maxFocusLosses,
    problems: problems.map(examTab), latestReceipt: latest ? receipt(latest) : null,
  };
}

export const receiptSelect = { id: true, problemId: true, completedAt: true, failed: true } as const;
export function receipt(row: { id: string; problemId: string; completedAt: Date | null; failed: boolean }): ExamReceipt {
  return { id: row.id, problemId: row.problemId, status: row.failed ? 'FAILED' : row.completedAt ? 'GRADED' : 'QUEUED' };
}

type Staff = Awaited<ReturnType<typeof requireTeacherOrAdminActor>>;
const classScope = (staff: Staff, userId: string, universityId: string) => ({
  ...openPracticeClass, universityId, ...(staff.role === 'TEACHER' && { primaryTeacherId: userId }),
} satisfies Prisma.ClassWhereInput);

/**
 * Admins and SUPER_ADMINs run every exam in their scope. A teacher runs exams they own and exams an
 * admin created for a class they lead; for the latter only their own classes' candidates are visible.
 * Editing the content and schedule stays with the owner (or an admin).
 */
export async function staffExam(db: Prisma.TransactionClient, examId: string, userId: string, options: { manage?: boolean } = {}) {
  const staff = await requireTeacherOrAdminActor(db, userId);
  const exam = await db.practiceExam.findFirst({
    where: { id: examId, university: { isActive: true }, ...(staff.universityId !== '*' && { universityId: staff.universityId }) },
  });
  if (!exam) return missing('Exam');
  if (staff.role !== 'TEACHER') return { exam, staff, ownedClassIds: null as string[] | null, canManage: true };
  const owned = await db.class.findMany({
    where: { id: { in: exam.classIds }, universityId: exam.universityId, primaryTeacherId: userId }, select: { id: true },
  });
  const owner = exam.ownerId === userId;
  if (!owner && (!owned.length || exam.status === 'DRAFT')) return missing('Exam');
  const canManage = owner;
  if (options.manage && !canManage) return missing('Exam');
  return { exam, staff, ownedClassIds: owner ? null : owned.map(({ id }) => id), canManage };
}

export async function candidateInScope(db: Prisma.TransactionClient, examId: string, userId: string, ownedClassIds: string[] | null) {
  if (!ownedClassIds) {
    return Boolean(await db.practiceExamCandidate.findUnique({ where: { examId_userId: { examId, userId } }, select: { userId: true } }));
  }
  return Boolean(await db.practiceExamCandidate.findFirst({
    where: { examId, userId, user: { student: { enrollments: { some: { classId: { in: ownedClassIds } } } } } },
    select: { userId: true },
  }));
}

const pickerSelect = {
  id: true, slug: true, title: true, topic: true, difficulty: true, starterCode: true,
  practiceContract: { select: { contentVersion: true, verificationState: true,
    catalogue: { select: { sourceSlug: true, contentDigest: true, display: true } },
    cases: { where: { hidden: true }, select: { position: true }, take: 1 } } },
} satisfies Prisma.ProblemSelect;

function pickerScope(policy: ExecutionPolicy, universityId: string, userId: string, requireHidden = true): Prisma.ProblemWhereInput {
  return {
    AND: [
      // Official grading needs at least one hidden case; the picker hides ungradable problems and
      // examPins rechecks the suite so a stale draft is refused with a clear 400.
      { practiceContract: { hiddenSetEnabled: true, enabled: true, contestOnly: false,
        ...(requireHidden && { cases: { some: { hidden: true } } }) } },
      { OR: [
        { practiceContract: { OR: [{ verificationState: null }, { verificationState: 'VERIFIED' }] } },
        // A teacher may use their own unverified bank draft in their own exam. The draft-owner
        // branch below keeps it out of every other teacher's picker.
        { AND: [bankDraftOwner(userId), { practiceContract: { verificationState: 'UNVERIFIED' } }] },
      ] },
      { OR: [publishedPracticeFor(universityId), { AND: [bankDraftOwner(userId), { practiceContract: bankInstitution(universityId) }] }] },
      { practiceContract: policy.releasedOrOriginal() },
    ],
  };
}

function pickerLanguages(problem: Prisma.ProblemGetPayload<{ select: typeof pickerSelect }>, policy: ExecutionPolicy) {
  const catalogue = problem.practiceContract?.catalogue;
  const starters = importedDisplay.safeParse(catalogue?.display).data?.starters ?? startersSchema.parse(problem.starterCode);
  return Object.keys(starters).filter((language): language is PracticeLanguage =>
    languageKey.safeParse(language).success && (!catalogue || (policy.languages(catalogue) ?? []).includes(language)));
}

export async function builderOptions(db: Prisma.TransactionClient, policy: ExecutionPolicy, userId: string, requested?: string) {
  const staff = await requireTeacherOrAdminActor(db, userId);
  const universities = staff.universityId === '*' ? await db.university.findMany({
    where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true },
  }) : [];
  if (staff.universityId === '*' && !requested) return { universities, universityId: null, classes: [], problems: [] };
  const universityId = selectedUniversity(staff, requested);
  if (staff.universityId === '*' && !universities.some(({ id }) => id === universityId)) missing('University');
  const [classes, problems] = await Promise.all([
    db.class.findMany({ where: classScope(staff, userId, universityId), orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } }),
    db.problem.findMany({ where: pickerScope(policy, universityId, userId), select: pickerSelect, orderBy: { title: 'asc' }, take: 500 }),
  ]);
  return { universities, universityId, classes, problems: problems.map((row) => ({
    slug: row.slug, title: row.title, topic: row.topic, difficulty: row.difficulty, languages: pickerLanguages(row, policy),
    unverified: row.practiceContract?.verificationState === 'UNVERIFIED',
  })) };
}

export async function examPins(db: Prisma.TransactionClient, policy: ExecutionPolicy, universityId: string, owner: string,
  rows: z.infer<typeof selection>[], allowedLanguages: string[]) {
  const slugs = rows.map(({ slug }) => slug);
  await lockProblemPins(db, slugs);
  const options = await db.problem.findMany({ where: { slug: { in: slugs }, ...pickerScope(policy, universityId, owner, false) }, select: pickerSelect });
  const bySlug = new Map(options.map((row) => [row.slug, row]));
  return rows.map(({ slug, marks }, position) => {
    const row = bySlug.get(slug);
    if (!row?.practiceContract) return missing('Exam problem');
    if (!row.practiceContract.cases.length) {
      throw new AppError(400, 'EXAM_SUITE_INVALID', row.title + ' has no hidden test case for official grading.');
    }
    if (!pickerLanguages(row, policy).some((language) => allowedLanguages.includes(language))) {
      throw new AppError(400, 'EXAM_LANGUAGE_UNAVAILABLE', 'Select a supported language for ' + row.title + '.');
    }
    return { problemId: row.id, position, marks, contentVersion: row.practiceContract.contentVersion };
  });
}

export async function saveDraft(db: Prisma.TransactionClient, policy: ExecutionPolicy, userId: string, input: z.infer<typeof examInput>, examId?: string) {
  const staff = await requireTeacherOrAdminActor(db, userId);
  if (examId) await lockExam(db, examId, true);
  const previous = examId ? (await staffExam(db, examId, userId, { manage: true })).exam : undefined;
  if (previous && previous.status !== 'DRAFT') throw new AppError(409, 'EXAM_ALREADY_SCHEDULED', 'Only exam drafts can be edited.');
  const { classIds, problems, universityId: requested, ...settings } = input;
  const universityId = selectedUniversity(staff, requested ?? previous?.universityId);
  if (previous && previous.universityId !== universityId) missing('Exam');
  if (await db.class.count({ where: { id: { in: classIds }, ...classScope(staff, userId, universityId) } }) !== classIds.length) missing('Class');
  const pins = await examPins(db, policy, universityId, previous?.ownerId ?? userId, problems, settings.allowedLanguages);
  const data = { ...settings, classIds, problems: { ...(previous && { deleteMany: {} }), createMany: { data: pins } } };
  const exam = previous ? await db.practiceExam.update({ where: { id: previous.id }, data })
    : await db.practiceExam.create({ data: { ...data, universityId, ownerId: userId } });
  await auditExam(db, userId, 'practice_exam_saved', exam);
  return summary(exam, new Date());
}

export async function scheduleExam(db: Prisma.TransactionClient, policy: ExecutionPolicy, userId: string, examId: string) {
  await lockExam(db, examId, true);
  const { exam, staff } = await staffExam(db, examId, userId, { manage: true });
  if (exam.status !== 'DRAFT') throw new AppError(409, 'EXAM_ALREADY_SCHEDULED', 'This exam is already scheduled.');
  const now = new Date();
  if (exam.endsAt <= now || +exam.startsAt + exam.lateJoinMinutes * minute < +now) {
    throw new AppError(409, 'EXAM_WINDOW_CLOSED', 'Update the exam window before scheduling.');
  }
  const classes = await db.class.findMany({ where: { id: { in: exam.classIds }, ...classScope(staff, userId, exam.universityId) },
    select: { id: true, name: true } });
  if (classes.length !== exam.classIds.length) missing('Class');
  const rows = await db.practiceExamProblem.findMany({ where: { examId }, orderBy: { position: 'asc' },
    select: { contentVersion: true, marks: true, problem: { select: { slug: true } } } });
  const pins = await examPins(db, policy, exam.universityId, exam.ownerId, rows.map(({ problem, marks }) => ({ slug: problem.slug, marks })), exam.allowedLanguages);
  if (pins.some((pin, index) => pin.contentVersion !== rows[index]?.contentVersion)) {
    throw new AppError(409, 'EXAM_PROBLEM_CHANGED', 'Save the draft again to confirm the latest problem versions.');
  }
  const roster = await db.classStudent.findMany({ where: {
    classId: { in: exam.classIds }, student: { universityId: exam.universityId, user: eligibleStudent },
  }, select: { studentId: true, classId: true } });
  const names = new Map(classes.map(({ id, name }) => [id, name]));
  const candidates = new Map<string, string[]>();
  for (const { studentId, classId } of roster) {
    const labels = candidates.get(studentId) ?? [];
    labels.push(names.get(classId)!);
    candidates.set(studentId, labels);
  }
  const rosterRows = [...candidates].map(([userId, classNames]) => ({ examId, userId, classNames }));
  if (rosterRows.length) await db.practiceExamCandidate.createMany({ data: rosterRows });
  const updated = await db.practiceExam.update({ where: { id: examId }, data: { status: exam.startsAt <= now ? 'LIVE' : 'SCHEDULED' } });
  await auditExam(db, userId, 'practice_exam_scheduled', updated);
  return summary(updated, now);
}

type ExamAudit = Extract<Parameters<typeof recordPracticeAudit>[2], `practice_exam_${string}`>;
export function auditExam(db: Prisma.TransactionClient, actor: string, action: ExamAudit, exam: PracticeExam, state?: string, reason?: string) {
  return recordPracticeAudit(db, actor, action, { id: exam.id, type: 'exam', label: exam.title, universityId: exam.universityId, state, reason });
}

export async function examProblem(db: Prisma.TransactionClient, examId: string, userId: string, problemId: string, hidden = false) {
  const pin = await db.practiceExamProblem.findUnique({ where: { examId_problemId: { examId, problemId } }, select: { contentVersion: true, marks: true } });
  if (!pin) return missing('Exam problem');
  const item = await readPracticeProblem(db, {
    id: problemId, practiceContract: { hiddenSetEnabled: true, contentVersion: pin.contentVersion },
  }, userId, hidden);
  return { ...item, marks: pin.marks };
}

export async function examLanguageFor(db: Prisma.TransactionClient, policy: ExecutionPolicy, exam: PracticeExam, problemId: string, language: PracticeLanguage) {
  const pin = await db.practiceExamProblem.findUnique({
    where: { examId_problemId: { examId: exam.id, problemId } },
    select: { contentVersion: true, problem: { select: pickerSelect } },
  });
  if (!pin?.problem.practiceContract || pin.contentVersion !== pin.problem.practiceContract.contentVersion) return missing('Exam problem');
  if (!exam.allowedLanguages.includes(language) || !pickerLanguages(pin.problem, policy).includes(language)) {
    throw new AppError(400, 'EXAM_LANGUAGE_UNAVAILABLE', 'This exam problem does not support that language.');
  }
}

export async function problemCard(db: Prisma.TransactionClient, policy: ExecutionPolicy, exam: PracticeExam, userId: string, problemId: string) {
  const problem = await examProblem(db, exam.id, userId, problemId);
  const starters = startersSchema.parse(problem.starterCode);
  const allowed = Object.values(languages).filter(({ key }) => starters[key] && exam.allowedLanguages.includes(key) &&
    (!problem.contract.catalogue || (policy.languages(problem.contract.catalogue) ?? []).includes(key)));
  if (!allowed.length) return missing('Exam problem');
  const drafts = await db.practiceExamDraft.findMany({ where: { examId: exam.id, userId, problemId, language: { in: allowed.map(({ key }) => key) } },
    select: { language: true, code: true, updatedAt: true } });
  const examples = bankExamples.safeParse(problem.contract.bankExamples).data;
  return {
    id: problemId, slug: problem.slug, title: problem.title, marks: problem.marks, description: problem.description,
    constraints: problem.constraints?.split('\n').filter(Boolean) ?? [],
    ...(examples?.length && { examples }),
    cases: problem.contract.cases.map((test) => publicCase(test, problem.contract.designContract)),
    languages: allowed.map(({ key, label, editor, indentSize }) => ({ key, label, editor, indentSize })),
    starterCode: Object.fromEntries(allowed.map(({ key }) => [key, starters[key]])),
    drafts: drafts.map((draft) => ({ ...draft, language: languageKey.parse(draft.language), updatedAt: draft.updatedAt.toISOString() })),
  };
}

export function examLanguage(policy: ExecutionPolicy, exam: PracticeExam, problem: Awaited<ReturnType<typeof examProblem>>, language: PracticeLanguage) {
  if (!exam.allowedLanguages.includes(language) || !startersSchema.parse(problem.starterCode)[language]) {
    throw new AppError(400, 'EXAM_LANGUAGE_UNAVAILABLE', 'This exam problem does not support that language.');
  }
  policy.require(problem.contract.catalogue, language);
}
