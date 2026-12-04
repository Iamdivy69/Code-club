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
  user: { select: { name: true, student: { select: { registerNumber: true } } } },
} satisfies Prisma.PracticeExamCandidateSelect;

function candidateRow(row: Prisma.PracticeExamCandidateGetPayload<{ select: typeof candidateSelect }>, exam: PracticeExam): ExamStaffCandidate {
  return {
    id: row.userId, name: row.user.name, registerNumber: row.user.student?.registerNumber ?? null,
    classNames: row.classNames, status: row.status, startedAt: row.startedAt?.toISOString() ?? null, deadline: row.deadline?.toISOString() ?? null,
    submittedAt: row.submittedAt?.toISOString() ?? null, score: row.score.toNumber(), bestScoreAt: row.bestScoreAt?.toISOString() ?? null,
    problemsSolved: row.problemsSolved, eventCount: row.eventCount, focusLosses: row.focusLosses, flagged: row.focusLosses > exam.maxFocusLosses,
  };
}

async function problemsFor(db: Prisma.TransactionClient, examId: string) {
  return (await db.practiceExamProblem.findMany({ where: { examId }, select: tabSelect, orderBy: { position: 'asc' } })).map(examTab);
}

export async function dashboard(db: Prisma.TransactionClient, exam: PracticeExam): Promise<ExamDashboard> {
  const examId = exam.id;
  const [problems, rows, pendingGrading, failedGrading] = await Promise.all([
    problemsFor(db, examId),
    db.practiceExamCandidate.findMany({ where: { examId }, select: candidateSelect,
      orderBy: [{ score: 'desc' }, { bestScoreAt: { sort: 'asc', nulls: 'last' } }, { userId: 'asc' }] }),
    db.practiceExamAttempt.count({ where: { examId, completedAt: null } }),
    db.practiceExamAttempt.count({ where: { examId, failed: true } }),
  ]);
  const now = new Date();
  const started = rows.filter((row) => row.startedAt !== null).length;
  const submitted = rows.filter((row) => row.submittedAt !== null).length;
  return {
    exam: summary(exam, now), serverNow: now.toISOString(), classIds: exam.classIds, universityId: exam.universityId, problems,
    counts: { enrolled: rows.length, joined: rows.filter((row) => row.joinedAt !== null).length, started, submitted, pendingGrading, failedGrading },
    candidates: rows.map((row) => candidateRow(row, exam)),
  };
}

type Best = Awaited<ReturnType<typeof bestExamAttempts>>[number];
function problemResult(problemId: string, best?: Best): ExamProblemResult {
  return {
    problemId, awarded: best?.awarded ?? 0,
    verdict: best ? verdictLabel[best.verdict] : null, hiddenPassed: best?.hiddenPassed ?? null, hiddenTotal: best?.hiddenTotal ?? null,
  };
}

export async function staffResults(db: Prisma.TransactionClient, exam: PracticeExam): Promise<ExamStaffResults> {
  const [live, rows] = await Promise.all([dashboard(db, exam), bestExamAttempts(db, exam.id)]);
  const marksByUser = new Map<string, Map<string, Best>>();
  for (const row of rows) {
    const best = marksByUser.get(row.userId) ?? new Map();
    best.set(row.problemId, row);
    marksByUser.set(row.userId, best);
  }
  const sorted = [...live.candidates].sort((left, right) => Number(left.status === 'DISQUALIFIED') - Number(right.status === 'DISQUALIFIED'));
  return {
    ...live, candidates: sorted,
    marks: Object.fromEntries(sorted.map(({ id }) => [id, live.problems.map((problem) => problemResult(problem.id, marksByUser.get(id)?.get(problem.id)))])),
  };
}

export async function staffDetail(db: Prisma.TransactionClient, exam: PracticeExam, userId: string, offset: number): Promise<ExamStaffDetail> {
  const examId = exam.id;
  const candidate = await db.practiceExamCandidate.findUnique({ where: { examId_userId: { examId, userId } }, select: candidateSelect });
  if (!candidate) return missing('Candidate');
  const [problems, submissions, events] = await Promise.all([
    problemsFor(db, examId),
    db.practiceSubmission.findMany({ where: { examId, userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: offset, take: 51 }),
    db.practiceExamEvent.findMany({ where: { examId, userId }, orderBy: { at: 'asc' }, take: 200,
      select: { id: true, type: true, at: true, detail: true } }),
  ]);
  return {
    candidate: candidateRow(candidate, exam), problems, hasMore: submissions.length > 50,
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
    const [problems, best] = await Promise.all([problemsFor(tx, examId), bestExamAttempts(tx, examId, userId)]);
    const byProblem = new Map(best.map((row) => [row.problemId, row]));
    return {
      exam: summary(exam, new Date()), status: candidate.status, score: candidate.score.toNumber(),
      maxScore: problems.reduce((sum, problem) => sum + problem.marks, 0),
      problems: problems.map((problem) => ({ ...problem, ...problemResult(problem.id, byProblem.get(problem.id)) })),
    };
  });
}

export function resultsCsv({ problems, candidates, marks }: ExamStaffResults) {
  return Papa.unparse({
    fields: ['Name', 'Register number', 'Class', ...problems.map((problem) => problem.title),
      'Total', 'Integrity events', 'Submitted time', 'Status'],
    data: candidates.map((row) => [row.name, row.registerNumber ?? '', row.classNames.join(', '),
      ...marks[row.id]!.map((mark) => mark.awarded), row.score, row.eventCount, row.submittedAt ?? '', row.status]),
  }, { escapeFormulae: /^[\s]*[=+@-]|^[\t\r\n]/ });
}
