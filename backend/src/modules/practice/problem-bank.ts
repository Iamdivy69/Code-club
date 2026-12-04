import { Prisma, PracticePublicationScope, PracticeVerificationState } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireTeacherOrAdmin } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import { recordPracticeAudit } from '../admin/audit.js';
import { openPracticeClass } from '../placement/cohort-roster.js';
import { createPracticeProblem, requireNoActiveUse } from './authoring.js';
import { bankExamples, bankSlugs, bankTests, limitBundleDepth, parseBankBundle, updatedBankTests } from './bank-bundle.js';
import { bankVerificationWorker, requestVerification, writeBankScope } from './bank-verification.js';
import { ProblemBundleError } from './catalogue-source.js';
import { startersSchema } from './languages.js';
import { problemSlug, testCases } from './problem-spec.js';
import type { PracticeOptions } from './routes.js';

const bundleBody = z.strictObject({ problems: z.array(z.unknown()).min(1).max(50) });
const filters = z.object({
  scope: z.enum(PracticePublicationScope).optional(), status: z.enum(PracticeVerificationState).optional(),
  owner: z.string().trim().min(1).max(100).optional(), topic: z.string().trim().min(1).max(50).optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
const many = z.array(problemSlug).min(1).max(50).refine((values) => new Set(values).size === values.length);
const actions = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify'), slugs: many }),
  z.object({ action: z.literal('publish'), scope: z.enum(['UNIVERSITY', 'PLATFORM']), slugs: many }),
  z.object({ action: z.literal('unpublish'), slugs: many }),
]);
const params = z.object({ slug: problemSlug });
const bodyLimit = 2 * 1024 * 1024;
// Verification and publishing are expensive; tests can be edited repeatedly while authoring.
const importLimit = { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } };
const actionLimit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
const testsLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
const unavailable = 'Choose a unique, available slug.';
const hidden = () => new AppError(404, 'NOT_FOUND', 'Problem Bank problem not found.');
type Actor = { id: string; universityId: string | null; platform: boolean };

function owned(actor: Actor): Prisma.ProblemWhereInput {
  return { createdByUserId: actor.id, practiceContract: {
    publicationScope: { not: null }, bankUniversityId: actor.universityId,
  } };
}

async function lockProblems(tx: Prisma.TransactionClient, actor: Actor, slugs: string[]) {
  // Lock the contract first; the verifier uses the same lock before changing publication.
  const ids = await tx.problem.findMany({ where: { ...owned(actor), slug: { in: slugs } }, select: { id: true } });
  if (ids.length !== slugs.length) throw hidden();
  const locked = await tx.$queryRaw<Array<{ problem_id: string }>>(Prisma.sql`
    SELECT problem_id FROM practice_problem_contracts
    WHERE problem_id IN (${Prisma.join(ids.map(({ id }) => Prisma.sql`${id}::uuid`))})
    ORDER BY problem_id FOR UPDATE
  `);
  if (locked.length !== slugs.length) throw hidden();
}

export const problemBankRoutes: FastifyPluginAsync<PracticeOptions> = async (app, { db, authenticate, execute }) => {
  const wake = bankVerificationWorker(app, db, execute);
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  async function actor(request: Parameters<typeof authenticate>[0]): Promise<Actor> {
    const { id } = await authenticate(request);
    const scope = await requireTeacherOrAdmin(db, id);
    return { id, platform: scope.universityId === '*', universityId: scope.universityId === '*' ? null : scope.universityId };
  }

  app.get('/', async (request) => {
    const user = await actor(request);
    const { scope, status, owner, topic, difficulty, page } = filters.parse(request.query);
    const shared: Prisma.ProblemWhereInput = { practiceContract: user.platform
      ? { publicationScope: 'PLATFORM' }
      : { publicationScope: 'UNIVERSITY', bankUniversityId: user.universityId } };
    const rows = await db.problem.findMany({
      where: { OR: [owned(user), shared], difficulty, practiceContract: { publicationScope: scope, verificationState: status },
        topic: topic ? { contains: topic, mode: 'insensitive' } : undefined,
        createdBy: owner ? { name: { contains: owner, mode: 'insensitive' } } : undefined },
      select: { slug: true, title: true, topic: true, difficulty: true, starterCode: true,
        createdBy: { select: { id: true, name: true } },
        practiceContract: { select: { publicationScope: true, bankUniversityId: true, verificationState: true, verification: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { slug: 'asc' }], skip: (page - 1) * 50, take: 51,
    });
    return { page, hasNext: rows.length > 50, canPublishPlatform: user.platform, problems: rows.slice(0, 50).map(
      ({ starterCode, createdBy, practiceContract, ...row }) => ({
        ...row, owner: createdBy?.name ?? null, languages: Object.keys(startersSchema.parse(starterCode)),
        scope: practiceContract!.publicationScope, status: practiceContract!.verificationState, verification: practiceContract!.verification,
        canManage: createdBy?.id === user.id && practiceContract!.bankUniversityId === user.universityId,
      })) };
  });

  app.post('/import', { bodyLimit, ...importLimit }, async (request, reply) => {
    const user = await actor(request);
    const { dryRun } = z.object({ dryRun: z.enum(['true', 'false']).default('false') }).parse(request.query);
    const { problems } = bundleBody.parse(request.body);
    const rows = problems.map((input, index) => {
      const slug = bankSlugs.safeParse(input).data?.meta.slug.slice(0, 200) ?? '';
      try {
        const bundle = parseBankBundle(input);
        return { bundle, report: { index, slug, ok: true, languages: Object.keys(bundle.spec.starters),
          visibleCases: bundle.spec.visible.length, hiddenCases: bundle.spec.hidden.length } };
      } catch (error) {
        if (!(error instanceof ProblemBundleError || error instanceof z.ZodError)) throw error;
        return { report: { index, slug, ok: false, error: error instanceof z.ZodError ? 'Provide a problem bundle object.' : error.message } };
      }
    });
    const slugs = rows.flatMap(({ report }) => problemSlug.safeParse(report.slug).success ? [report.slug] : []);
    const conflicts = new Set(slugs.filter((slug, index) => slugs.indexOf(slug) !== index));
    const existing = await db.problem.findMany({ where: { slug: { in: slugs } }, select: { slug: true } });
    for (const { slug } of existing) conflicts.add(slug);
    const report = [];
    for (const row of rows) {
      const { bundle, report: result } = row;
      if (!bundle) { report.push(result); continue; }
      if (conflicts.has(result.slug)) { report.push({ ...result, ok: false, error: unavailable }); continue; }
      if (dryRun === 'true') { report.push(result); continue; }
      try {
        await db.$transaction((tx) => createPracticeProblem(tx, user.id, bundle.spec, false,
          { universityId: user.universityId, examples: bundle.examples, solutions: bundle.solutions }));
        report.push({ ...result, imported: true });
      } catch (error) {
        if (!isUniqueViolation(error, 'slug')) throw error;
        report.push({ ...result, ok: false, error: unavailable });
      }
    }
    return reply.code(report.some((row) => 'imported' in row) ? 201 : 200).send({ problems: report });
  });

  app.post('/actions', actionLimit, async (request) => {
    const user = await actor(request);
    const action = actions.parse(request.body);
    if (action.action === 'publish' && (action.scope === 'PLATFORM') !== user.platform) {
      throw new AppError(403, 'FORBIDDEN', 'This account cannot publish to that scope.');
    }
    const problems = await db.$transaction(async (tx) => {
      await lockProblems(tx, user, action.slugs);
      const rows = await tx.problem.findMany({ where: { ...owned(user), slug: { in: action.slugs } },
        select: { id: true, slug: true, practiceContract: { select: {
          publicationScope: true, bankUniversityId: true, verificationState: true,
        } } },
        orderBy: { slug: 'asc' },
      });
      const results = [];
      for (const { practiceContract, ...row } of rows) {
        const { publicationScope, verificationState } = practiceContract!;
        if (action.action === 'verify') {
          if (verificationState !== 'PENDING') await tx.practiceProblemContract.update({
            where: { problemId: row.id }, data: requestVerification(),
          });
        } else {
          if (action.action === 'publish' && verificationState !== 'VERIFIED') {
            results.push({ slug: row.slug, ok: false, error: 'A passing reference verification is required.' });
            continue;
          }
          const scope = action.action === 'publish' ? action.scope : 'DRAFT';
          if (publicationScope !== scope) await writeBankScope(tx, user.id, { ...row, practiceContract: practiceContract! }, scope);
        }
        results.push({ slug: row.slug, ok: true });
      }
      return results;
    });
    if (action.action === 'verify') wake();
    return { problems };
  });

  app.get('/:slug/tests', async (request) => {
    const user = await actor(request);
    const { slug } = params.parse(request.params);
    const problem = await db.problem.findFirst({ where: { ...owned(user), slug }, select: {
      practiceContract: { select: { contentVersion: true, bankExamples: true, cases: { orderBy: [{ hidden: 'asc' }, { position: 'asc' }] } } },
    } });
    if (!problem?.practiceContract) throw hidden();
    const { contentVersion, cases, bankExamples: examples } = problem.practiceContract;
    const render = (hidden: boolean) => cases.filter((test) => test.hidden === hidden)
      .map((test) => ({ input: JSON.parse(test.inputJson), expectedOutput: JSON.parse(test.expectedOutputJson) }));
    return { contentVersion, examples, testcases: render(false), hiddenTestcases: render(true) };
  });

  app.put('/:slug/tests', { bodyLimit, ...testsLimit }, async (request) => {
    const user = await actor(request);
    const { slug } = params.parse(request.params);
    try { limitBundleDepth(request.body); }
    catch (error) {
      if (!(error instanceof ProblemBundleError)) throw error;
      throw new AppError(400, 'INVALID_BUNDLE', error.message);
    }
    const { contentVersion, examples, ...tests } = bankTests.extend({
      contentVersion: z.number().int().positive(), examples: bankExamples.optional(),
    }).parse(request.body);
    const result = await db.$transaction(async (tx) => {
      await lockProblems(tx, user, [slug]);
      const problem = await tx.problem.findFirst({ where: { ...owned(user), slug }, include: { practiceContract: true } });
      if (!problem?.practiceContract) throw hidden();
      const contract = problem.practiceContract;
      if (contract.contentVersion !== contentVersion) throw new AppError(409, 'PROBLEM_CHANGED', 'Reload the current tests before saving.');
      await requireNoActiveUse(tx, problem.id);
      if (await tx.practiceAssignment.findFirst({ where: {
        problemIds: { has: problem.id }, archived: false, dueAt: { gt: new Date() }, classroom: openPracticeClass,
      }, select: { id: true } })) throw new AppError(409, 'PROBLEM_IN_USE', 'This problem is pinned by an open assignment.');
      const spec = (() => {
        try {
          return updatedBankTests({
            ...contract, starters: startersSchema.parse(problem.starterCode),
          }, tests, examples ?? bankExamples.parse(contract.bankExamples));
        } catch (error) {
          if (error instanceof ProblemBundleError) throw new AppError(400, 'INVALID_BUNDLE', error.message);
          throw error;
        }
      })();
      if (problem.isPublished) await writeBankScope(tx, user.id, { ...problem, practiceContract: contract }, 'DRAFT');
      await tx.practiceTestCase.deleteMany({ where: { problemId: problem.id } });
      await tx.practiceTestCase.createMany({ data: testCases(spec).map((test) => ({ ...test, problemId: problem.id })) });
      const saved = await tx.practiceProblemContract.update({ where: { problemId: problem.id },
        data: { ...requestVerification(), verification: Prisma.DbNull, bankExamples: examples, contentVersion: { increment: 1 } },
        select: { contentVersion: true },
      });
      await recordPracticeAudit(tx, user.id, 'practice_problem_tests_updated',
        { type: 'problem', id: problem.id, label: slug, universityId: user.universityId ?? undefined });
      return { ...saved, status: 'PENDING' };
    });
    wake();
    return result;
  });
};
