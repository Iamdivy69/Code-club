import { Prisma, type PracticeExam, type PrismaClient } from '@prisma/client';
import Papa from 'papaparse';
import { missing } from '../admin/scope.js';
import type { ExamDashboard, ExamProblemResult, ExamStaffCandidate, ExamStaffDetail, ExamStaffResults, ExamStudentResult } from '../practice/contracts.js';
import { verdictLabel } from '../practice/evaluation.js';
import { toSubmission } from '../practice/repository.js';
import { bestExamAttempts } from './grading.js';
import { candidateFor, examTab, lockExam, summary, tabSelect } from './model.js';

const candidateSelect = {
  userId: true, classNames: true, joinedAt: true, startedAt: true, deadline: true, submittedAt: true,
  status: true, score: true, bestScoreAt: true, problemsSolved: true, eventCount: true, focusLosses: true,
  decision: true, comment: true, reviewedAt: true,
  user: { select: { name: true, student: { select: { registerNumber: true } } } },
} satisfies Prisma.PracticeExamCandidateSelect;

type CandidateRow = Prisma.PracticeExamCandidateGetPayload<{ select: typeof candidateSelect }>;
type Best = Awaited<ReturnType<typeof bestExamAttempts>>[number];

function candidateRow(row: CandidateRow, exam: PracticeExam, finalScore: number): ExamStaffCandidate {
  return {
    id: row.userId, name: row.user.name, registerNumber: row.user.student?.registerNumber ?? null,
    classNames: row.classNames, status: row.status, startedAt: row.startedAt?.toISOString() ?? null, deadline: row.deadline?.toISOString() ?? null,
    submittedAt: row.submittedAt?.toISOString() ?? null, score: row.score.toNumber(), finalScore,
    bestScoreAt: row.bestScoreAt?.toISOString() ?? null, problemsSolved: row.problemsSolved, eventCount: row.eventCount,
    focusLosses: row.focusLosses, flagged: row.focusLosses > exam.maxFocusLosses,
    decision: row.decision, comment: row.comment, reviewedAt: row.reviewedAt?.toISOString() ?? null, reviewed: row.reviewedAt !== null,
  };
}

async function problemsFor(db: Prisma.TransactionClient, examId: string) {
  return (await db.practiceExamProblem.findMany({ where: { examId }, select: tabSelect, orderBy: { position: 'asc' } })).map(examTab);
}

function candidateScope(ownedClassIds: string[] | null) {
  return ownedClassIds === null ? {} : {
    user: { student: { enrollments: { some: { classId: { in: ownedClassIds } } } } },
  } satisfies Prisma.PracticeExamCandidateWhereInput;
}

function attemptScope(ownedClassIds: string[] | null) {
  return ownedClassIds === null ? {} : {
    candidate: { user: { student: { enrollments: { some: { classId: { in: ownedClassIds } } } } } },
  } satisfies Prisma.PracticeExamAttemptWhereInput;
}

async function scoring(db: Prisma.TransactionClient, examId: string) {
  const [best, finalMarks] = await Promise.all([
    bestExamAttempts(db, examId),
    db.practiceExamMark.findMany({ where: { examId }, select: { userId: true, problemId: true, marks: true } }),
  ]);
  const suggested = new Map<string, number>();
  for (const row of best) suggested.set(row.userId + ':' + row.problemId, row.awarded);
  const manual = new Map<string, number>();
  for (const row of finalMarks) manual.set(row.userId + ':' + row.problemId, row.marks.toNumber());
  return { best, suggested, manual };
}

function finalTotal(problems: Array<{ id: string }>, userId: string, suggested: Map<string, number>, manual: Map<string, number>) {
  return problems.reduce((sum, problem) => {
    const key = userId + ':' + problem.id;
    return sum + (manual.get(key) ?? suggested.get(key) ?? 0);
  }, 0);
}

export async function dashboard(db: Prisma.TransactionClient, exam: PracticeExam, ownedClassIds: string[] | null,
  canManage: boolean, scores?: Awaited<ReturnType<typeof scoring>>): Promise<ExamDashboard> {
  const examId = exam.id;
  const [problems, rows, pendingGrading, failedRows, failedGrading, marks] = await Promise.all([
    problemsFor(db, examId),
    db.practiceExamCandidate.findMany({ where: { examId, ...candidateScope(ownedClassIds) }, select: candidateSelect,
      orderBy: [{ score: 'desc' }, { bestScoreAt: { sort: 'asc', nulls: 'last' } }, { userId: 'asc' }] }),
    db.practiceExamAttempt.count({ where: { examId, completedAt: null, failed: false, ...attemptScope(ownedClassIds) } }),
    db.practiceExamAttempt.findMany({ where: { examId, failed: true, ...attemptScope(ownedClassIds) },
      select: { id: true, userId: true, problemId: true }, orderBy: [{ userId: 'asc' }, { id: 'asc' }], take: 500 }),
    db.practiceExamAttempt.count({ where: { examId, failed: true, ...attemptScope(ownedClassIds) } }),
    scores ?? scoring(db, examId),
  ]);
  const now = new Date();
  const started = rows.filter((row) => row.startedAt !== null).length;
  const submitted = rows.filter((row) => row.submittedAt !== null).length;
  return {
    exam: summary(exam, now), serverNow: now.toISOString(), classIds: exam.classIds, universityId: exam.universityId, canManage, problems,
    counts: {
      enrolled: rows.length, joined: rows.filter((row) => row.joinedAt !== null).length, started, submitted,
      pendingGrading, failedGrading,
      unreviewed: rows.filter((row) => row.reviewedAt === null && (row.status === 'SUBMITTED' || row.status === 'AUTO_SUBMITTED')).length,
    },
    failedAttempts: failedRows,
    // The live header shows the final total (manual marks over suggested), not the auto score.
    candidates: rows.map((row) => candidateRow(row, exam, finalTotal(problems, row.userId, marks.suggested, marks.manual))),
  };
}

function problemResult(problemId: string, best?: Best, finalMarks?: number): ExamProblemResult {
  const awarded = best?.awarded ?? 0;
  return {
    problemId, awarded, finalMarks: finalMarks ?? null, finalAwarded: finalMarks ?? awarded,
    verdict: best ? verdictLabel[best.verdict] : null, hiddenPassed: best?.hiddenPassed ?? null, hiddenTotal: best?.hiddenTotal ?? null,
  };
}

export async function staffResults(db: Prisma.TransactionClient, exam: PracticeExam, ownedClassIds: string[] | null,
  canManage: boolean): Promise<ExamStaffResults> {
  const scores = await scoring(db, exam.id);
  const live = await dashboard(db, exam, ownedClassIds, canManage, scores);
  const { best, suggested, manual } = scores;
  const marksByUser = new Map<string, Map<string, Best>>();
  for (const row of best) {
    const item = marksByUser.get(row.userId) ?? new Map();
    item.set(row.problemId, row);
    marksByUser.set(row.userId, item);
  }
  const manualByUser = new Map<string, Map<string, number>>();
  for (const row of manual.entries()) {
    const split = row[0].indexOf(':');
    const userId = row[0].slice(0, split), problemId = row[0].slice(split + 1);
    const item = manualByUser.get(userId) ?? new Map();
    item.set(problemId, row[1]);
    manualByUser.set(userId, item);
  }
  const sorted = live.candidates.map((row) => ({ ...row, finalScore: finalTotal(live.problems, row.id, suggested, manual) }))
    .sort((left, right) => Number(left.status === 'DISQUALIFIED') - Number(right.status === 'DISQUALIFIED'));
  return {
    ...live, candidates: sorted,
    marks: Object.fromEntries(sorted.map(({ id }) => [id, live.problems.map((problem) =>
      problemResult(problem.id, marksByUser.get(id)?.get(problem.id), manualByUser.get(id)?.get(problem.id)))])),
  };
}

export async function staffDetail(db: Prisma.TransactionClient, exam: PracticeExam, userId: string, offset: number,
  ownedClassIds: string[] | null): Promise<ExamStaffDetail> {
  const examId = exam.id;
  const candidate = await db.practiceExamCandidate.findFirst({
    where: { examId, userId, ...candidateScope(ownedClassIds) }, select: candidateSelect,
  });
  if (!candidate) return missing('Candidate');
  const [problems, submissions, events, best, finalMarks] = await Promise.all([
    problemsFor(db, examId),
    db.practiceSubmission.findMany({ where: { examId, userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: offset, take: 51 }),
    db.practiceExamEvent.findMany({ where: { examId, userId }, orderBy: { at: 'asc' }, take: 200,
      select: { id: true, type: true, at: true, detail: true } }),
    bestExamAttempts(db, examId, userId),
    db.practiceExamMark.findMany({ where: { examId, userId }, select: { problemId: true, marks: true } }),
  ]);
  const bestByProblem = new Map(best.map((row) => [row.problemId, row]));
  const suggestedByProblem = new Map(best.map((row) => [row.problemId, row.awarded]));
  const manualByProblem = new Map(finalMarks.map((row) => [row.problemId, row.marks.toNumber()]));
  // Per-problem maps are keyed by problem id here; summing through finalTotal's user-prefixed
  // lookup would always miss and report a zero total.
  const finalScore = problems.reduce((sum, problem) =>
    sum + (manualByProblem.get(problem.id) ?? suggestedByProblem.get(problem.id) ?? 0), 0);
  return {
    candidate: candidateRow(candidate, exam, finalScore), problems, hasMore: submissions.length > 50,
    marks: problems.map((problem) => {
      const row = bestByProblem.get(problem.id);
      return { problemId: problem.id, suggested: suggestedByProblem.get(problem.id) ?? 0,
        finalMarks: manualByProblem.get(problem.id) ?? null, verdict: row ? verdictLabel[row.verdict] : null,
        hiddenPassed: row?.hiddenPassed ?? null, hiddenTotal: row?.hiddenTotal ?? null };
    }),
    submissions: submissions.slice(0, 50).map((row) => ({ ...toSubmission(row), problemId: row.problemId,
      code: row.code, hiddenTotal: row.hiddenTotal })),
    events: events.map((row) => ({ ...row, at: row.at.toISOString() })),
  };
}

export async function studentResult(db: PrismaClient, examId: string, userId: string): Promise<ExamStudentResult> {
  return db.$transaction(async (tx) => {
    await lockExam(tx, examId);
    const { exam, candidate } = await candidateFor(tx, examId, userId);
    if (exam.status !== 'RESULTS_RELEASED' || !exam.showResults) missing('Exam results');
    const [problems, best, finalMarks] = await Promise.all([
      problemsFor(tx, examId), bestExamAttempts(tx, examId, userId),
      tx.practiceExamMark.findMany({ where: { examId, userId }, select: { problemId: true, marks: true } }),
    ]);
    const byProblem = new Map(best.map((row) => [row.problemId, row]));
    const manualByProblem = new Map(finalMarks.map((row) => [row.problemId, row.marks.toNumber()]));
    let suggestedScore = 0;
    let score = 0;
    const result = problems.map((problem) => {
      const bestRow = byProblem.get(problem.id);
      const item = problemResult(problem.id, bestRow, manualByProblem.get(problem.id));
      suggestedScore += item.awarded;
      score += item.finalAwarded;
      return { ...problem, ...item, awarded: item.finalAwarded };
    });
    return {
      exam: summary(exam, new Date()), status: candidate.status, score, suggestedScore,
      maxScore: problems.reduce((sum, problem) => sum + problem.marks, 0),
      decision: candidate.decision, comment: candidate.comment, problems: result,
    };
  });
}

export function resultsCsv({ problems, candidates, marks }: Omit<ExamStaffResults, 'canManage'>) {
  return Papa.unparse({
    fields: ['Name', 'Register number', 'Class',
      ...problems.flatMap((problem) => [problem.title + ' suggested', problem.title + ' final']),
      'Suggested total', 'Final total', 'Decision', 'Integrity events', 'Submitted time', 'Status'],
    data: candidates.map((row) => [row.name, row.registerNumber ?? '', row.classNames.join(', '),
      ...marks[row.id]!.flatMap((mark) => [mark.awarded, mark.finalAwarded]),
      row.score, row.finalScore, row.decision ?? '', row.eventCount, row.submittedAt ?? '', row.status]),
  }, { escapeFormulae: /^[\s]*[=+@-]|^[\t\r\n]/ });
}
