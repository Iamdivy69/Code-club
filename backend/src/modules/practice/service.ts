import { executionPolicy, type ExecutionPolicy } from './execution-policy.js';
import { bankExamples } from './bank-bundle.js';
import { importedDisplay } from './problem-spec.js';
import { createHash } from 'node:crypto';
import type { PracticeReflectionRating, Prisma, PrismaClient, ProgressStatus } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { openCompetitions } from '../competition/lifecycle.js';
import { editorialAccess } from '../billing/policy.js';
import type { PracticeLanguage, ProblemDetail, ProblemEvent, RunResult, SubmitResult } from './contracts.js';
import { evaluate, evaluateSource, publicDiagnostic, type CaseEvaluation, type TestCase } from './evaluation.js';
import { buildProgram } from './drivers.js';
import { isWeightedTest } from './weighted-sampling.js';
import type { Execute } from './judge.js';
import type { ExecutionPriority } from './execution-queue.js';
import { languageKey, languages, startersSchema } from './languages.js';
import { requireAssessmentProblem } from '../placement/assessment.js';
import { requireCompetitionAttempt } from '../competition/access.js';
import { existingSubmission, getProblem, listProblems, saveSubmission, submissionProblemScope, toSubmission, toSubmissionResult } from './repository.js';
import { roadmapProblemForUser } from '../roadmap/roadmap.js';
import { examContentPin } from '../exam/pin-window.js';

const sourceInput = z.object({ problemSlug: z.string().min(1).max(200), language: languageKey, code: z.string().max(50_000).refine((value) => value.trim().length > 0) });
const eventFields = { competitionId: z.uuid().optional(), assessmentId: z.uuid().optional(), assignmentId: z.uuid().optional() };
const oneEvent = (input: ProblemEvent) => [input.competitionId, input.assessmentId, input.assignmentId].filter(Boolean).length <= 1;
export const problemEventInput = z.object(eventFields).refine(oneEvent);
export const runInput = sourceInput.extend({
  ...eventFields,
  testcases: z.array(z.object({ input: z.record(z.string(), z.json()), expectedOutput: z.json() })).min(1).max(10).optional(),
}).refine(oneEvent);
export const submitInput = sourceInput.extend({ requestKey: z.uuid(), ...eventFields }).refine(oneEvent);
export const slugInput = z.object({ slug: z.string().min(1).max(200) });
const stringList = z.array(z.string());

function status(...progress: Array<ProgressStatus | undefined>) {
  if (progress.includes('SOLVED')) return 'SOLVED';
  return progress.some((value) => value && value !== 'NOT_STARTED') ? 'ATTEMPTED' : 'NOT_STARTED';
}

async function submissionStatus(db: Prisma.TransactionClient, userId: string, problemId: string): Promise<ProgressStatus | undefined> {
  // Accepted sorts first in PracticeVerdict. A later failed attempt cannot remove a solve.
  const best = await db.practiceSubmission.findFirst({
    where: { userId, problemId, examId: null }, orderBy: { verdict: 'asc' }, select: { verdict: true },
  });
  return best ? (best.verdict === 'ACCEPTED' ? 'SOLVED' : 'ATTEMPTED') : undefined;
}

export function publicCase(test: TestCase, design: unknown) {
  return {
    index: test.position, input: test.inputJson, expected: test.expectedOutputJson,
    ...(isWeightedTest(design, test.expectedOutputJson) && { comparison: 'weighted-indices' as const }),
  };
}

function available(value: unknown, language: PracticeLanguage) {
  if (!startersSchema.safeParse(value).data?.[language]) {
    throw new AppError(400, 'LANGUAGE_UNAVAILABLE', 'This problem does not support that language.');
  }
}

export async function practiceProblemDetail(db: Prisma.TransactionClient, userId: string, slug: string,
  scope: 'practice' | 'solver' = 'solver', billingEnabled = false, policy: ExecutionPolicy = executionPolicy(), event: ProblemEvent = {}): Promise<ProblemDetail> {
  const item = await getProblem(db, slug, userId, false, scope, event);
  const starter = startersSchema.parse(item.starterCode);
  const listedLanguages = new Set(policy.listed(item.contract.catalogue, Object.keys(starter)));
  const exclusiveStatus = item.contract.contestOnly ? await submissionStatus(db, userId, item.id) : undefined;
  const [activeContest, examContentLocked] = await Promise.all([
    item.contract.contestOnly ? db.practiceCompetitionProblem.findFirst({
      where: { problemId: item.id, competition: { ...openCompetitions(), hostId: { not: userId } } }, select: { problemId: true },
    }).then(Boolean) : false,
    db.practiceExamProblem.findFirst({ where: { problemId: item.id, ...examContentPin }, select: { problemId: true } }).then(Boolean),
  ]);
  const hintsLocked = activeContest || examContentLocked;
  const editorialLocked = Boolean(item.contract.editorial && (hintsLocked || (billingEnabled && !await editorialAccess(db, userId, item.id))));
  const examples = bankExamples.safeParse(item.contract.bankExamples).data;
  return {
    id: item.id, slug: item.slug, title: item.title, topic: item.topic, difficulty: item.difficulty,
    status: status(exclusiveStatus, item.practiceProgress[0]?.status, item.progress[0]?.status), starterCode: starter,
    ...(item.contract.contestOnly && { contestOnly: true as const }),
    ...(['DRAFT', 'UNIVERSITY'].some((scope) => scope === item.contract.publicationScope) && { publicReading: false as const }),
    ...(examples?.length && { examples }),
    languages: Object.values(languages).filter(({ key }) => listedLanguages.has(key)).map(({ key, label, editor, indentSize }) => ({ key, label, editor, indentSize })),
    ...((policy.pending(item.contract.catalogue) ||
      (item.contract.publicationScope === 'DRAFT' && !event.competitionId && !event.assessmentId && !event.assignmentId)) && { executionPending: true }),
    saved: item.practiceStudyItems[0]?.saved ?? false, note: item.practiceStudyItems[0]?.note ?? '', editorial: editorialLocked ? null : item.contract.editorial,
    ...(editorialLocked && { editorialLocked: true }),
    ...(item.contract.catalogue?.visualizerPath && { visualizerPath: item.contract.catalogue.visualizerPath }),
    description: item.description, constraints: item.constraints?.split('\n').filter(Boolean) ?? [],
    hints: hintsLocked ? [] : stringList.safeParse(item.hints).data ?? [],
    ...(hintsLocked && { hintsLocked: true }),
    cases: item.contract.cases.map((test) => publicCase(test, item.contract.designContract)),
  };
}

export async function runSamples(execute: Execute, contract: Parameters<typeof evaluate>[1] & { cases: TestCase[] },
  input: Pick<z.infer<typeof runInput>, 'language' | 'code' | 'testcases'>, priority?: ExecutionPriority): Promise<RunResult> {
  const cases = input.testcases?.map(({ input: args, expectedOutput }, position) => ({
    position, hidden: false, inputJson: JSON.stringify(args), expectedOutputJson: JSON.stringify(expectedOutput),
  })) ?? contract.cases;
  if (cases.length > 10) throw new AppError(503, 'SUITE_INVALID', 'This problem has more than ten visible tests and needs an authoring correction.');
  if (cases.length === 0) {
    throw new AppError(503, 'SUITE_UNAVAILABLE', 'Visible tests are temporarily unavailable for this problem.');
  }
  const prepared = cases.map((test) => {
    try { return { test, program: buildProgram(input.language, contract, test.inputJson, input.code, test.expectedOutputJson) }; }
    catch (error) {
      if (input.testcases && error instanceof AppError && error.code === 'SUITE_INVALID') {
        throw new AppError(400, 'INVALID_TEST_CASE', 'Custom test ' + (test.position + 1) + ' does not match this problem’s input format.');
      }
      throw error;
    }
  });
  const results: RunResult['results'] = [];
  for (const { test, program } of prepared) {
    const item = await evaluateSource(execute, contract, test, program.source, input.language, program.stdin, priority);
    if (item.verdict === 'COMPILATION_ERROR') return { results, compileFailed: true, error: publicDiagnostic(item) };
    results.push({
      ...publicCase(test, contract.designContract), actual: (item.publicOutput ?? item.execution.stdout).trim().slice(0, 2000), passed: item.verdict === 'ACCEPTED',
      error: publicDiagnostic(item), time: item.execution.time, memory: item.execution.memory,
    });
    if (item.verdict === 'RUNTIME_ERROR' || item.verdict === 'TIME_LIMIT_EXCEEDED' || item.verdict === 'MEMORY_LIMIT_EXCEEDED') break;
  }
  return { results, compileFailed: false, error: null };
}

export function practiceService(db: PrismaClient, execute: Execute, billingEnabled = false, policy: ExecutionPolicy = executionPolicy()) {
  return {
    async list(userId: string) {
      return (await listProblems(db, userId)).map(({ practiceProgress, practiceStudyItems, progress, starterCode, practiceContract, ...problem }) => {
        const available = Object.keys(startersSchema.parse(importedDisplay.safeParse(practiceContract?.catalogue?.display).data?.starters ?? starterCode));
        return {
          ...problem, ...(policy.pending(practiceContract?.catalogue) && { executionPending: true }),
          languages: policy.listed(practiceContract?.catalogue, available),
          status: status(practiceProgress[0]?.status, progress[0]?.status), saved: practiceStudyItems[0]?.saved ?? false,
        };
      });
    },
    async detail(userId: string, slug: string, event: ProblemEvent): Promise<ProblemDetail> {
      const problem = await practiceProblemDetail(db, userId, slug, 'solver', billingEnabled, policy, event);
      if (problem.executionPending || problem.contestOnly) return problem;
      const items = await db.roadmapProblem.findMany({
        where: { problemId: problem.id, problem: roadmapProblemForUser(userId, policy) }, select: { id: true },
      });
      return items.length ? { ...problem, roadmapProblemIds: items.map(({ id }) => id) } : problem;
    },
    async run(userId: string, input: z.infer<typeof runInput>): Promise<RunResult> {
      const { contract, starterCode } = await getProblem(db, input.problemSlug, userId, false, 'judge', input);
      policy.require(contract.catalogue, input.language);
      available(starterCode, input.language);
      return runSamples(execute, contract, input);
    },
    async submit(userId: string, input: z.infer<typeof submitInput>): Promise<SubmitResult> {
      const resetGeneration = (await db.practiceProgressEpoch.findUnique({ where: { userId }, select: { resetId: true } }))?.resetId ?? null;
      const digest = createHash('sha256').update(JSON.stringify([input.problemSlug, input.language, input.code, input.competitionId ?? null, input.assessmentId ?? null, ...(input.assignmentId ? [input.assignmentId] : [])])).digest('hex');
      const replay = await existingSubmission(db, userId, input.requestKey, digest);
      if (replay) {
        if (!await db.problem.findFirst({ where: { id: replay.problemId, ...await submissionProblemScope(db, userId, input) }, select: { id: true } })) {
          throw new AppError(404, 'NOT_FOUND', 'Submission not found.');
        }
        const [progress, previous] = await Promise.all([
          db.practiceProgress.findUnique({ where: { userId_problemId: { userId, problemId: replay.problemId } }, select: { status: true } }),
          db.studentProgress.findUnique({ where: { studentId_problemId: { studentId: userId, problemId: replay.problemId } }, select: { status: true } }),
        ]);
        const saved = progress || previous ? undefined : await submissionStatus(db, userId, replay.problemId);
        return { submission: await toSubmissionResult(db, replay), solved: status(progress?.status, previous?.status, saved) === 'SOLVED' };
      }

      const { id, contract, starterCode, progress: previous } = await getProblem(db, input.problemSlug, userId, true, 'judge', input);
      policy.require(contract.catalogue, input.language);
      available(starterCode, input.language);
      if (input.competitionId) await requireCompetitionAttempt(db, input.competitionId, userId, id, contract.contentVersion);
      if (input.assessmentId && contract.contestOnly) throw new AppError(404, 'NOT_FOUND', 'Assessment problem not found.');
      if (input.assessmentId) await requireAssessmentProblem(db, input.assessmentId, userId, id, contract.contentVersion);
      const [first, ...rest] = contract.cases;
      if (!first || !contract.hiddenSetEnabled || !contract.cases.some((item) => item.hidden)) {
        throw new AppError(503, 'SUITE_UNAVAILABLE', 'Official grading is temporarily unavailable for this problem.');
      }
      if (contract.cases.length > 25) throw new AppError(503, 'SUITE_INVALID', 'This problem is temporarily unavailable.');
      const firstResult = await evaluate(execute, contract, first, input.code, input.language);
      const graded = [firstResult];
      if (firstResult.verdict === 'ACCEPTED') {
        graded.push(...await Promise.all(rest.map((test) => evaluate(execute, contract, test, input.code, input.language))));
      }

      let visiblePassed = 0;
      let hiddenPassed = 0;
      let failure: CaseEvaluation | undefined;
      let failedOnHidden = false;
      let runtimeMs: number | null = null;
      let memoryKb: number | null = null;
      for (const [index, item] of graded.entries()) {
        const hidden = contract.cases[index]?.hidden ?? true;
        const { time, memory } = item.execution;
        if (time !== null) runtimeMs = Math.max(runtimeMs ?? 0, Math.round(time * 1000));
        if (memory !== null) memoryKb = Math.max(memoryKb ?? 0, memory);
        if (item.verdict !== 'ACCEPTED') {
          failure = item;
          failedOnHidden = hidden;
          break;
        }
        if (hidden) hiddenPassed++;
        else visiblePassed++;
      }
      if (failure) { runtimeMs = null; memoryKb = null; }
      const contestOnly = contract.contestOnly || (contract.publicationScope === 'DRAFT' && !input.assignmentId);
      const submission = await saveSubmission(db, {
        userId, problemId: id, language: input.language, code: input.code,
        requestKey: input.requestKey, requestDigest: digest, problemVersion: contract.contentVersion,
        verdict: failure?.verdict ?? 'ACCEPTED', passed: visiblePassed + hiddenPassed, total: contract.cases.length,
        visiblePassed, hiddenPassed, hiddenTotal: contract.cases.filter((test) => test.hidden).length, runtimeMs, memoryKb,
        diagnostic: failure && !failedOnHidden ? publicDiagnostic(failure) : null,
      }, { competitionId: input.competitionId, assessmentId: input.assessmentId, contestOnly, resetGeneration });
      const progress = contestOnly
        ? await submissionStatus(db, userId, id)
        : (await db.practiceProgress.findUnique({ where: { userId_problemId: { userId, problemId: id } } }))?.status;
      return { submission: await toSubmissionResult(db, submission), solved: status(progress, previous[0]?.status) === 'SOLVED' };
    },
    async history(userId: string, slug: string, event: ProblemEvent) {
      const { id } = await getProblem(db, slug, userId, false, 'solver', event);
      const records = await db.practiceSubmission.findMany({
        where: { userId, problemId: id, examId: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30,
      });
      return records.map(toSubmission);
    },
    async saveReflection(userId: string, id: string, rating: PracticeReflectionRating, event: ProblemEvent) {
      return db.$transaction(async (tx) => {
        const owner = { id, userId, examId: null, problem: await submissionProblemScope(tx, userId, event) };
        const updated = await tx.practiceSubmission.updateMany({
          where: { ...owner, verdict: 'ACCEPTED', reflectionRating: null },
          data: { reflectionRating: rating, reflectedAt: new Date() },
        });
        if (updated.count === 1) return rating;
        const record = await tx.practiceSubmission.findFirst({
          where: owner, select: { reflectionRating: true },
        });
        if (!record) throw new AppError(404, 'NOT_FOUND', 'Submission not found.');
        if (record.reflectionRating === null) {
          throw new AppError(400, 'REFLECTION_REQUIRES_ACCEPTED', 'Only Accepted submissions can be rated.');
        }
        return record.reflectionRating;
      });
    },
    async submission(userId: string, id: string, event: ProblemEvent) {
      const record = await db.practiceSubmission.findFirst({ where: { id, userId, examId: null, problem: await submissionProblemScope(db, userId, event) } });
      if (!record) throw new AppError(404, 'NOT_FOUND', 'Submission not found.');
      return { ...await toSubmissionResult(db, record), code: record.code };
    },
  };
}
