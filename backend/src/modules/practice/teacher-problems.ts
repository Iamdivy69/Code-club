import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import { recordPracticeAudit } from '../admin/audit.js';
import { organizerAccess } from '../competition/organizer.js';
import { createPracticeProblem } from './authoring.js';
import { convertProblemBundle, ProblemBundleError } from './catalogue-source.js';
import { startersSchema } from './languages.js';
import { problemSlug } from './problem-spec.js';
import type { PracticeOptions } from './routes.js';
import { versionTransaction } from './version-transaction.js';

const importBody = z.object({ problems: z.array(z.unknown()).min(1).max(20) });
const bundleSlug = z.object({ meta: z.object({ slug: z.string() }) });
const emptyReport = { languages: [], excludedLanguages: [], visibleCases: 0, hiddenCases: 0 };

function check(input: unknown) {
  try {
    const { spec, excludedLanguages } = convertProblemBundle(input);
    return {
      spec, report: { slug: spec.slug, ok: true, languages: Object.keys(spec.starters), excludedLanguages,
        visibleCases: spec.visible.length, hiddenCases: spec.hidden.length },
    };
  } catch (error) {
    if (!(error instanceof ProblemBundleError)) throw error;
    return { report: { ...emptyReport, slug: bundleSlug.safeParse(input).data?.meta.slug.slice(0, 200) ?? '',
      ok: false, error: error.message, code: 'INVALID_BUNDLE', status: 400 } };
  }
}

function slugUsed(slug: string) {
  return { ok: false, status: 409, code: 'SLUG_USED', error: 'meta.slug: "' + slug + '" is already in use.' };
}

export const teacherProblemRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  async function requireOrganizer(id: string) {
    if (!await db.user.findFirst({ where: { id, ...organizerAccess }, select: { id: true } })) {
      throw new AppError(403, 'FORBIDDEN', 'Verified organizer access is required.');
    }
  }

  app.post('/', { bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    const { id } = await authenticate(request);
    await requireOrganizer(id);
    const { dryRun } = z.object({ dryRun: z.enum(['true', 'false']).default('false') }).parse(request.query);
    const input = importBody.safeParse(request.body);
    if (!input.success) throw new AppError(400, 'INVALID_BUNDLE', 'Provide 1 to 20 problem bundles in problems.');
    const entries = input.data.problems.map(check);
    const specs = entries.flatMap(({ spec }) => spec ? [spec] : []);
    const slugs = specs.map(({ slug }) => slug);
    const seen = new Set<string>();
    const taken = new Set<string>();
    for (const slug of slugs) {
      if (seen.has(slug)) taken.add(slug);
      seen.add(slug);
    }
    const existing = await db.problem.findMany({ where: { slug: { in: slugs } }, select: { slug: true } });
    for (const { slug } of existing) taken.add(slug);
    const problems = entries.map(({ report }) => report.ok && taken.has(report.slug) ? { ...report, ...slugUsed(report.slug) } : report);
    if (dryRun === 'true') return { problems };
    if (taken.size) return reply.code(409).send({ error: 'SLUG_USED', message: 'Choose a unique slug for each problem.', problems });
    if (specs.length !== entries.length) {
      return reply.code(400).send({ error: 'INVALID_BUNDLE', message: 'Fix the problems below before importing.', problems });
    }
    let slug = '';
    try {
      await db.$transaction(async (tx) => {
        for (const spec of specs) {
          slug = spec.slug;
          await createPracticeProblem(tx, id, spec, true);
        }
      });
    } catch (error) {
      if (!isUniqueViolation(error, 'slug')) throw error;
      return reply.code(409).send({
        error: 'SLUG_USED', message: 'Choose a unique slug for each problem.',
        problems: problems.map((row) => row.slug === slug ? { ...row, ...slugUsed(slug) } : row),
      });
    }
    return reply.code(201).send({ problems });
  });

  app.get('/', async (request) => {
    const { id } = await authenticate(request);
    await requireOrganizer(id);
    // Creation audit records identify imports after approval clears the private flag.
    const imports = await db.auditLog.findMany({
      where: { userId: id, eventType: 'practice_problem_created', resourceType: 'problem', metadata: { path: ['state'], equals: 'private' } },
      select: { resourceId: true },
    });
    const problems = await db.problem.findMany({
      where: { createdByUserId: id, id: { in: imports.flatMap(({ resourceId }) => resourceId ? [resourceId] : []) } },
      select: { slug: true, title: true, topic: true, difficulty: true, createdAt: true, starterCode: true,
        practiceContract: { select: { teacherPrivate: true } },
        _count: { select: { practiceContestProblems: true, practiceTestProblems: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { slug: 'asc' }],
    });
    return { problems: problems.map(({ starterCode, practiceContract, _count, ...problem }) => ({
      ...problem, languages: Object.keys(startersSchema.parse(starterCode)),
      status: practiceContract?.teacherPrivate ? 'private' : 'approved',
      canDelete: Boolean(practiceContract?.teacherPrivate && !_count.practiceContestProblems && !_count.practiceTestProblems),
    })) };
  });

  app.delete('/:slug', async (request, reply) => {
    const { id } = await authenticate(request);
    await requireOrganizer(id);
    const { slug } = z.object({ slug: problemSlug }).parse(request.params);
    await versionTransaction(db, async (tx) => {
      const problem = await tx.problem.findFirst({
        where: { slug, createdByUserId: id, practiceContract: { teacherPrivate: true } },
        select: { id: true, _count: { select: { practiceContestProblems: true, practiceTestProblems: true } } },
      });
      if (!problem) throw new AppError(404, 'NOT_FOUND', 'Private teacher problem not found.');
      if (problem._count.practiceContestProblems || problem._count.practiceTestProblems) {
        throw new AppError(409, 'PROBLEM_IN_USE', 'This problem has been used by a competition or assessment.');
      }
      await tx.problem.delete({ where: { id: problem.id } });
      await recordPracticeAudit(tx, id, 'practice_problem_deleted', { type: 'problem', id: problem.id, label: slug });
    });
    return reply.code(204).send();
  });
};
