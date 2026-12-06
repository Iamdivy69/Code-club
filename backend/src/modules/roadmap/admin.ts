import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireAdmin, type AdminScope } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { recordPracticeAudit } from '../admin/audit.js';
import { idParam, lockAdminScope, missing } from '../admin/scope.js';
import { executionPolicy, type ExecutionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { slugInput } from '../practice/service.js';
import { lockProblemPins, publishedPractice } from '../practice/visibility.js';
import { backfillRoadmapProgress, lockRoadmap } from './progress.js';
import { chapterFields, judged, roadmapProblemFields, roadmapProblemForUniversity, updateChapterTotal } from './roadmap.js';

const uuid = z.uuid().transform(id => id.toLowerCase());
const orderParams = z.object({ id: uuid });
const swapInput = z.strictObject({ swapWith: uuid, direction: z.enum(['up', 'down']) });
const itemFields = { id: true, order: true, chapterId: true, problem: { select: roadmapProblemFields } } as const;

function manageableProblem(scope: AdminScope, policy: ExecutionPolicy): Prisma.ProblemWhereInput {
  const { universityId } = scope;
  // A platform administrator curates platform and university bank problems, but never drafts or
  // unpublished material; learners still only see what is published for their own university.
  if (universityId === '*') return { AND: [judged(policy), { OR: [
    publishedPractice,
    { isPublished: true, practiceContract: { enabled: true, contestOnly: false, teacherPrivate: false, publicationScope: 'UNIVERSITY' } },
  ] }] };
  return { AND: [roadmapProblemForUniversity(universityId, policy), {
    practiceContract: { publicationScope: 'UNIVERSITY', bankUniversityId: universityId },
  }] };
}

async function lockEditableItems(tx: Prisma.TransactionClient, ids: string[], problem: Prisma.ProblemWhereInput) {
  const where = { id: { in: ids }, problem };
  const candidates = await tx.roadmapProblem.findMany({ where, select: { problem: { select: { slug: true } } } });
  if (candidates.length !== ids.length) return missing('Roadmap problem');
  await lockProblemPins(tx, candidates.map(({ problem }) => problem!.slug));
  const locked = await tx.roadmapProblem.findMany({ where, select: itemFields });
  if (locked.length !== ids.length) return missing('Roadmap problem');
  return locked;
}

function canSwap(first: number, second: number, direction: 'up' | 'down') {
  return direction === 'up' ? first > second : first < second;
}

export const adminRoadmapRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, {
  db, authenticate, executionPolicy: policy = executionPolicy(),
}) => {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  app.get('/admin/roadmap', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const chapters = await db.roadmapChapter.findMany({ orderBy: [{ order: 'asc' }, { id: 'asc' }],
      select: { ...chapterFields, problems: {
        where: { problem: manageableProblem(scope, policy) }, orderBy: [{ order: 'asc' }, { id: 'asc' }], select: itemFields,
      } },
    });
    return { canReorderChapters: scope.universityId === '*', chapters: chapters.map(({ problems, ...chapter }) => ({
      ...chapter, problems: problems.map((item, index) => ({ ...item, order: index + 1 })),
    })) };
  });

  app.get('/admin/roadmap/problem-options', async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { q } = z.object({ q: z.string().trim().max(200).default('') }).parse(request.query);
    const problems = await db.problem.findMany({ where: {
      AND: [manageableProblem(scope, policy), { roadmapProblems: { none: {} } }, ...(!q ? [] : [{ OR: [
        { slug: { contains: q, mode: 'insensitive' as const } }, { title: { contains: q, mode: 'insensitive' as const } },
      ] }])],
    }, orderBy: [{ title: 'asc' }, { id: 'asc' }], take: 50, select: roadmapProblemFields });
    return { problems };
  });

  app.patch('/admin/roadmap/chapters/:id/order', async (request) => {
    const { id: actor } = await authenticate(request);
    return db.$transaction(async (tx) => {
      await lockRoadmap(tx, true);
      const scope = await lockAdminScope(tx, actor);
      if (scope.universityId !== '*') throw new AppError(403, 'FORBIDDEN', 'Only platform administrators can reorder chapters.');
      const { id } = orderParams.parse(request.params);
      const { swapWith, direction } = swapInput.parse(request.body);
      const rows = await tx.roadmapChapter.findMany({ where: { id: { in: [id, swapWith] } }, select: chapterFields });
      const first = rows.find(row => row.id === id), second = rows.find(row => row.id === swapWith);
      if (!first || !second || first === second) return missing('Roadmap chapter');
      if (!canSwap(first.order, second.order, direction)) return { success: true };
      await tx.roadmapChapter.update({ where: { id }, data: { order: second.order } });
      await tx.roadmapChapter.update({ where: { id: swapWith }, data: { order: first.order } });
      await recordPracticeAudit(tx, actor, 'practice_roadmap_reordered', { id, type: 'roadmap-chapter', label: first.title });
      return { success: true };
    });
  });

  app.post('/admin/roadmap/chapters/:id/problems', async (request, reply) => {
    const { id: actor } = await authenticate(request);
    const item = await db.$transaction(async (tx) => {
      await lockRoadmap(tx, true);
      const scope = await lockAdminScope(tx, actor);
      const { id: chapterId } = idParam.parse(request.params);
      const { slug } = slugInput.parse(request.body);
      if (!await tx.roadmapChapter.findUnique({ where: { id: chapterId }, select: { id: true } })) return missing('Roadmap chapter');
      await lockProblemPins(tx, [slug]);
      const problem = await tx.problem.findFirst({ where: { slug, ...manageableProblem(scope, policy) }, select: roadmapProblemFields });
      if (!problem) return missing('Judged problem');
      if (await tx.roadmapProblem.findFirst({ where: { problemId: problem.id }, select: { id: true } })) {
        throw new AppError(409, 'ROADMAP_DUPLICATE', 'That problem is already on the roadmap.');
      }
      const { _max } = await tx.roadmapProblem.aggregate({ where: { chapterId }, _max: { order: true } });
      const item = await tx.roadmapProblem.create({ data: { chapterId, order: (_max.order ?? 0) + 1,
        problemId: problem.id, title: problem.title, topic: problem.topic, difficulty: problem.difficulty }, select: itemFields });
      await updateChapterTotal(tx, chapterId);
      await backfillRoadmapProgress(tx, [item.id]);
      await recordPracticeAudit(tx, actor, 'practice_roadmap_problem_added', { id: item.id, type: 'roadmap-problem', label: problem.title,
        universityId: scope.universityId === '*' ? undefined : scope.universityId });
      return item;
    }, { timeout: 20_000 });
    return reply.code(201).send({ item: { id: item.id, chapterId: item.chapterId, problem: item.problem } });
  });

  app.patch('/admin/roadmap/problems/:id/order', async (request) => {
    const { id: actor } = await authenticate(request);
    return db.$transaction(async (tx) => {
      await lockRoadmap(tx, true);
      const scope = await lockAdminScope(tx, actor);
      const { id } = orderParams.parse(request.params);
      const { swapWith, direction } = swapInput.parse(request.body);
      const items = await lockEditableItems(tx, [id, swapWith], manageableProblem(scope, policy));
      const first = items.find(item => item.id === id)!, second = items.find(item => item.id === swapWith)!;
      if (first.chapterId !== second.chapterId) return missing('Roadmap problem in this chapter');
      if (!canSwap(first.order, second.order, direction)) return { success: true };
      await tx.roadmapProblem.update({ where: { id }, data: { order: second.order } });
      await tx.roadmapProblem.update({ where: { id: swapWith }, data: { order: first.order } });
      await recordPracticeAudit(tx, actor, 'practice_roadmap_reordered', { id, type: 'roadmap-problem', label: first.problem?.title,
        universityId: scope.universityId === '*' ? undefined : scope.universityId });
      return { success: true };
    });
  });

  app.delete('/admin/roadmap/problems/:id', async (request) => {
    const { id: actor } = await authenticate(request);
    return db.$transaction(async (tx) => {
      await lockRoadmap(tx, true);
      const scope = await lockAdminScope(tx, actor);
      const { id } = idParam.parse(request.params);
      const [item] = await lockEditableItems(tx, [id], manageableProblem(scope, policy));
      await tx.roadmapProblem.delete({ where: { id } });
      await updateChapterTotal(tx, item!.chapterId);
      await recordPracticeAudit(tx, actor, 'practice_roadmap_problem_removed', { id, type: 'roadmap-problem', label: item!.problem?.title,
        universityId: scope.universityId === '*' ? undefined : scope.universityId });
      return { success: true };
    });
  });
};
