import type { SessionUser } from './modules/practice/contracts.js';
import { requireAdmin, requireSuperAdmin } from './auth/rbac.js';
import { readingRoutes } from './modules/practice/reading.js';
import { progressResetRoutes } from './modules/admin/progress-reset.js';
import { operationalRoutes, operationalSettings } from './modules/admin/settings.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';
import { communityRoutes } from './modules/community/routes.js';
import { competitionRoutes } from './modules/competition/routes.js';
import { placementRoutes } from './modules/placement/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { authoringRoutes } from './modules/practice/authoring.js';
import { problemBankRoutes } from './modules/practice/problem-bank.js';
import { teacherProblemRoutes } from './modules/practice/teacher-problems.js';
import { mockInterviewRoutes } from './modules/practice/mock-interviews.js';
import { solverHintRoutes } from './modules/practice/ai-hints.js';
import { practiceRoutes, type PracticeOptions } from './modules/practice/routes.js';
import { studyRoutes } from './modules/study/routes.js';
import { billingRoutes } from './modules/billing/routes.js';
import { practiceAuditRoutes } from './modules/admin/audit.js';
import { practiceAccountRoutes } from './modules/admin/accounts.js';
import { practiceAnalyticsRoutes } from './modules/admin/analytics.js';
import { adminUserRoutes } from './modules/admin/users.js';
import { adminClassRoutes } from './modules/admin/classes.js';
import { adminUniversityRoutes } from './modules/admin/universities.js';
import { adminBulkRoutes } from './modules/admin/bulk-accounts.js';
import { roadmapRoutes } from './modules/roadmap/routes.js';
import { adminRoadmapRoutes } from './modules/roadmap/admin.js';
import { examRoutes } from './modules/exam/routes.js';

export const practicePlatform: FastifyPluginAsync<Omit<PracticeOptions, 'authenticate'> & {
  authenticate: (request: FastifyRequest) => Promise<SessionUser>; proofSecret?: string; billingEnabled?: boolean;
}> = async (app, { db, execute, authenticate: identify, proofSecret, billingEnabled, executionPolicy }) => {
  const identified = new WeakMap<FastifyRequest, Promise<SessionUser>>();
  function authenticate(request: FastifyRequest) {
    const cached = identified.get(request);
    if (cached) return cached;
    const pending = checkAccess(request);
    identified.set(request, pending);
    return pending;
  }
  async function checkAccess(request: FastifyRequest) {
    const user = await identify(request);
    if (await db.practiceAccountRestriction.findUnique({ where: { userId: user.id }, select: { userId: true } })) {
      throw new AppError(403, 'PRACTICE_ACCESS_SUSPENDED', 'Your Practice access is suspended. Contact an administrator.');
    }
    if (user.role === 'ADMIN') await requireAdmin(db, user.id);
    return user;
  }

  app.addHook('preHandler', async (request) => {
    const path = request.url.split('?')[0]!;
    const base = app.prefix;
    if (path === base + '/availability' || path === base + '/settings/public') return;
    if (!(await operationalSettings(db)).maintenance) return;
    try { const user = await authenticate(request);
      await requireSuperAdmin(db, user.id);
      return; } catch { /* Public maintenance response. */ }
    throw new AppError(503, 'MAINTENANCE', 'Practice is temporarily under maintenance. Please try again later.');
  });
  await app.register(readingRoutes, { db, billingEnabled });
  await app.register(operationalRoutes, { db, authenticate });
  await app.register(progressResetRoutes, { db, authenticate });
  app.get('/availability' , async () => ({ enabled: true }));
  app.addHook('preHandler', async (request) => {
    const path = request.url.split('?')[0]!;
    if (!request.headers.authorization || path === app.prefix + '/availability' || path === app.prefix + '/settings/public' ||
      path.startsWith(app.prefix + '/exams/')) return;
    const user = await authenticate(request).catch(() => null);
    if (user?.role !== 'STUDENT') return;
    const active = await db.practiceExamCandidate.findFirst({
      where: { userId: user.id, status: 'IN_PROGRESS', deadline: { gt: new Date() },
        exam: { status: { in: ['SCHEDULED', 'LIVE'] }, endedEarlyAt: null } },
      select: { examId: true },
    });
    if (active) throw new AppError(403, 'EXAM_ACTIVE', 'Return to Exams to continue your active exam.');
  });
  await app.register(examRoutes, { prefix: '/exams', db, execute, authenticate, executionPolicy });
  await app.register(practiceRoutes, { db, execute, authenticate, billingEnabled, executionPolicy });
  await app.register(roadmapRoutes, { db, authenticate, executionPolicy });
  await app.register(adminRoadmapRoutes, { db, authenticate, executionPolicy });
  await app.register(solverHintRoutes, { db, authenticate, billingEnabled });
  await app.register(mockInterviewRoutes, { prefix: '/interviews', db, authenticate, billingEnabled });
  await app.register(studyRoutes, { prefix: '/study', db, authenticate, proofSecret, billingEnabled });
  await app.register(billingRoutes, { prefix: '/billing', db, authenticate, billingEnabled });
  await app.register(competitionRoutes, { prefix: '/competitions', db, authenticate, executionPolicy });
  await app.register(placementRoutes, { prefix: '/placement', db, authenticate, executionPolicy });
  await app.register(notificationRoutes, { db, authenticate });
  await app.register(communityRoutes, { prefix: '/community', db, authenticate, billingEnabled });
  await app.register(authoringRoutes, { prefix: '/admin/problems', db, authenticate });
  await app.register(problemBankRoutes, { prefix: '/problem-bank', db, authenticate, execute });
  await app.register(teacherProblemRoutes, { prefix: '/teacher/problems', db, authenticate });
  await app.register(practiceAuditRoutes, { prefix: '/admin', db, authenticate });
  await app.register(practiceAnalyticsRoutes, { prefix: '/admin', db, authenticate });
  await app.register(practiceAccountRoutes, { prefix: '/admin', db, authenticate });
  await app.register(adminUserRoutes, { prefix: '/admin', db, authenticate });
  await app.register(adminClassRoutes, { prefix: '/admin', db, authenticate });
  await app.register(adminUniversityRoutes, { prefix: '/admin', db, authenticate });
  await app.register(adminBulkRoutes, { prefix: '/admin', db, authenticate });
};
