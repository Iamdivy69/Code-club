import { requirePracticeAdmin } from '../admin/access.js';
import type { FastifyPluginAsync } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { recordPracticeAudit } from '../admin/audit.js';
import { openCompetitions } from '../competition/lifecycle.js';
import { hasExamPin } from '../exam/pins.js';
import { problemSlug, problemSpec, testCases, validateDrivers, type ProblemSpec } from './problem-spec.js';
import type { PracticeOptions } from './routes.js';
import { versionTransaction } from './version-transaction.js';

export async function createPracticeProblem(tx: Prisma.TransactionClient, userId: string, spec: ProblemSpec, teacherPrivate = false,
  bank?: { universityId: string | null; examples: Prisma.InputJsonValue; solutions: Prisma.InputJsonValue }) {
  const problem = await tx.problem.create({
    data: {
      slug: spec.slug, title: spec.title, topic: spec.topic, difficulty: spec.difficulty, description: spec.description,
      constraints: spec.constraints.join('\n'), hints: spec.hints, starterCode: spec.starters,
      createdByUserId: userId, isPublished: false,
      practiceContract: { create: { functionName: spec.functionName, parameterOrder: spec.parameterOrder,
        nativeSignature: spec.nativeSignature, designContract: spec.designContract,
        comparisonMode: spec.comparisonMode, checker: spec.checker ?? null, editorial: spec.editorial, contestOnly: teacherPrivate || (spec.contestOnly ?? false),
        enabled: teacherPrivate || Boolean(bank), teacherPrivate,
        ...(bank && { publicationScope: 'DRAFT', bankUniversityId: bank.universityId, bankExamples: bank.examples,
          referenceSolutions: bank.solutions, verificationState: 'NOT_RUN', contestOnly: false }),
        cases: { create: testCases(spec) },
      } },
    },
    select: { id: true, slug: true, isPublished: true },
  });
  await recordPracticeAudit(tx, userId, 'practice_problem_created', {
    type: 'problem', id: problem.id, label: problem.slug, ...(teacherPrivate && { state: 'private' }),
    ...(bank && { state: 'DRAFT', universityId: bank.universityId ?? undefined }),
  });
  return problem;
}

export async function requireNoActiveUse(tx: Prisma.TransactionClient, problemId: string, options: { unpublish?: boolean } = {}) {
  if (!options.unpublish && await hasExamPin(tx, problemId)) {
    throw new AppError(409, 'PROBLEM_IN_USE', 'This problem is pinned by an open exam.');
  }
  const contest = await tx.practiceCompetitionProblem.findFirst({ where: {
    problemId, competition: openCompetitions(),
  }, select: { problemId: true } });
  if (contest) throw new AppError(409, 'PROBLEM_IN_USE', 'This problem is used by an open competition.');
  const now = Date.now();
  const assessments = await tx.practiceAssessmentProblem.findMany({
    where: { problemId, assessment: { finishedAt: null } },
    select: { assessment: { select: { startedAt: true, durationMinutes: true } } },
  });
  if (assessments.some(({ assessment }) => !assessment.startedAt || +assessment.startedAt + assessment.durationMinutes * 60_000 > now)) {
    throw new AppError(409, 'PROBLEM_IN_USE', 'This problem is used by an unfinished assessment.');
  }
}

export const authoringRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  async function administrator(id: string) {
    await requirePracticeAdmin(db, id);
  }
  app.get('/', async (request) => {
    const { id } = await authenticate(request);
    await administrator(id);
    const problems = await db.problem.findMany({ where: { practiceContract: { is: { publicationScope: null } } },
      select: { title: true, slug: true, topic: true, difficulty: true, isPublished: true,
        createdBy: { select: { name: true, email: true } },
        practiceContract: { select: { contentVersion: true, enabled: true, contestOnly: true, teacherPrivate: true, catalogue: { select: { mappedLegacy: true } } } } },
      orderBy: [{ practiceContract: { teacherPrivate: 'desc' } }, { title: 'asc' }], take: 501,
    });
    return { capped: problems.length > 500, problems: problems.slice(0, 500).map(({ practiceContract, createdBy, ...problem }) => ({
      ...problem,
      isPublished: Boolean(practiceContract?.enabled && !practiceContract.teacherPrivate &&
        (problem.isPublished || practiceContract.contestOnly || practiceContract.catalogue?.mappedLegacy)),
      contestOnly: practiceContract?.contestOnly ?? false,
      teacherPrivate: practiceContract?.teacherPrivate ?? false,
      ...(practiceContract?.teacherPrivate && { owner: createdBy }),
      practiceContract: practiceContract && { contentVersion: practiceContract.contentVersion },
    })) };
  });
  app.post('/', { bodyLimit: 400_000 }, async (request, reply) => {
    const { id } = await authenticate(request);
    await administrator(id);
    const spec = problemSpec.parse(request.body);
    validateDrivers(spec);
    try {
      const problem = await db.$transaction((tx) => createPracticeProblem(tx, id, spec));
      return reply.code(201).send(problem);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AppError(409, 'SLUG_USED', 'That problem slug already exists.');
      throw error;
    }
  });
  app.put('/:slug/approve', async (request) => {
    const { id } = await authenticate(request);
    await administrator(id);
    const { slug } = z.object({ slug: problemSlug }).parse(request.params);
    return versionTransaction(db, async (tx) => {
      const problem = await tx.problem.findFirst({
        where: { slug, practiceContract: { teacherPrivate: true, publicationScope: null } }, select: { id: true },
      });
      if (!problem) throw new AppError(404, 'NOT_FOUND', 'Pending teacher problem not found.');
      await requireNoActiveUse(tx, problem.id);
      await tx.problem.update({ where: { id: problem.id }, data: {
        isPublished: true, practiceContract: { update: { enabled: true, contestOnly: false, teacherPrivate: false } },
      } });
      await recordPracticeAudit(tx, id, 'practice_problem_approved', { type: 'problem', id: problem.id, label: slug });
      return { slug, isPublished: true };
    });
  });
  app.put('/:slug/publish', async (request) => {
    const { id } = await authenticate(request);
    await administrator(id);
    const { slug } = z.object({ slug: problemSlug }).parse(request.params);
    const { published } = z.object({ published: z.boolean() }).parse(request.body);
    return versionTransaction(db, async (tx) => {
      const problem = await tx.problem.findFirst({ where: { slug, practiceContract: { is: { publicationScope: null } } },
        select: { id: true, isPublished: true, practiceContract: { select: { enabled: true, contestOnly: true, teacherPrivate: true, catalogue: { select: { mappedLegacy: true } } } } },
      });
      if (!problem) throw new AppError(404, 'NOT_FOUND', 'Practice problem not found.');
      const contract = problem.practiceContract!;
      if (contract.teacherPrivate) throw new AppError(409, 'APPROVAL_REQUIRED', 'Use Approve to publish this teacher problem.');
      if (!published) await requireNoActiveUse(tx, problem.id, { unpublish: true });
      const isLegacy = !contract.contestOnly && Boolean(contract.catalogue?.mappedLegacy);
      // Contest-only contracts stay hidden in the native DSA Problem table.
      const nativePublished = !contract.contestOnly && published;
      if (contract.enabled !== published || (!isLegacy && problem.isPublished !== nativePublished)) {
        if (isLegacy) {
          await tx.practiceProblemContract.update({ where: { problemId: problem.id }, data: { enabled: published } });
        } else {
          await tx.problem.update({ where: { id: problem.id }, data: {
            isPublished: nativePublished, practiceContract: { update: { enabled: published } },
          } });
        }
        await recordPracticeAudit(tx, id, published ? 'practice_problem_published' : 'practice_problem_unpublished',
          { id: problem.id, type: 'problem', label: slug });
      }
      return { slug, isPublished: published };
    });
  });
};
