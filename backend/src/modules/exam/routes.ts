import type { FastifyPluginAsync } from 'fastify';
import { executionPolicy } from '../practice/execution-policy.js';
import type { PracticeOptions } from '../practice/routes.js';
import { examWorker } from './grading.js';
import { examStaffRoutes } from './staff.js';
import { examStudentRoutes } from './student.js';

export const examRoutes: FastifyPluginAsync<PracticeOptions> = async (app, { db, execute, authenticate, executionPolicy: policy = executionPolicy() }) => {
  const worker = examWorker(db, execute, policy, (error) => {
    app.log.error({ kind: error instanceof Error ? error.name : 'UnknownError' }, 'Exam background work failed');
  });
  app.addHook('onReady', async () => { worker.start(); });
  app.addHook('onClose', async () => { await worker.close(); });
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  await app.register(examStudentRoutes, { db, execute, authenticate, executionPolicy: policy, wake: worker.wake });
  await app.register(examStaffRoutes, { db, authenticate, executionPolicy: policy, prefix: '/staff', wake: worker.wake });
};
