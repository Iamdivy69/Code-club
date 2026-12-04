import bcrypt from 'bcrypt';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { emailAddress, lockAccount, newPassword } from '../../auth/account-state.js';
import { requireSuperAdmin } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { isUniqueViolation } from '../../unique-violation.js';
import { institutionDomain, lockInstitutionDomain, universitiesForDomain } from '../placement/institution-identity.js';
import type { PracticeOptions } from '../practice/routes.js';
import { recordPracticeAudit } from './audit.js';
import { missing } from './scope.js';

const domain = z.string().trim().max(253).regex(/^[a-z0-9.-]+$/i).transform((value) => institutionDomain('admin@' + value)).pipe(z.string());
const capacity = z.number().int().min(0).max(2_147_483_647).nullable().optional();
const universityInput = z.strictObject({
  name: z.string().trim().min(2).max(200),
  shortName: z.string().trim().min(1).max(20).nullable().optional(),
  emailDomains: z.array(domain).max(100).default([]).transform((values) => [...new Set(values)].sort()),
  maxStudents: capacity, maxTeachers: capacity,
});
const adminInput = z.strictObject({
  name: z.string().trim().min(1).max(100), email: emailAddress, password: newPassword, universityId: z.uuid(),
});
const universitySelect = { id: true, name: true, shortName: true, emailDomains: true, maxStudents: true, maxTeachers: true, isActive: true } as const;
const adminSelect = {
  id: true, name: true, email: true, isActive: true, role: true,
  adminProfile: { select: { university: { select: { id: true, name: true } } } },
} as const;

export const adminUniversityRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });

  app.get('/universities', async (request) => {
    await requireSuperAdmin(db, (await authenticate(request)).id);
    return db.university.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }], select: universitySelect });
  });

  app.post('/universities', async (request, reply) => {
    const actor = (await authenticate(request)).id;
    await requireSuperAdmin(db, actor);
    const data = universityInput.parse(request.body);
    const university = await db.$transaction(async (tx) => {
      // Institution onboarding uses the same domain locks, before acquiring user locks.
      for (const value of data.emailDomains) {
        await lockInstitutionDomain(tx, value);
        if ((await universitiesForDomain(tx, value)).length) {
          throw new AppError(409, 'UNIVERSITY_DOMAIN_EXISTS', 'An email domain is already assigned to a university.');
        }
      }
      await lockAccount(tx, actor);
      await requireSuperAdmin(tx, actor);
      const row = await tx.university.create({ data, select: universitySelect });
      await recordPracticeAudit(tx, actor, 'ADMIN_CREATE_UNIVERSITY', {
        id: row.id, type: 'University', label: row.name, universityId: row.id,
      });
      return row;
    });
    return reply.code(201).send(university);
  });

  app.get('/admins', async (request) => {
    await requireSuperAdmin(db, (await authenticate(request)).id);
    return db.user.findMany({ where: { role: 'ADMIN', deletedAt: null }, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: adminSelect });
  });

  app.post('/admins', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const actor = (await authenticate(request)).id;
    await requireSuperAdmin(db, actor);
    const { name, email, password, universityId } = adminInput.parse(request.body);
    if (!await db.university.findUnique({ where: { id: universityId, isActive: true }, select: { id: true } })) missing('University');
    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const admin = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM universities WHERE id = ${universityId}::uuid FOR KEY SHARE`;
        await lockAccount(tx, actor);
        await requireSuperAdmin(tx, actor);
        if (!await tx.university.findUnique({ where: { id: universityId, isActive: true }, select: { id: true } })) missing('University');
        if (await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) {
          throw new AppError(409, 'ACCOUNT_EXISTS', 'This email already has an account.');
        }
        const now = new Date();
        const row = await tx.user.create({
          data: { name, email, passwordHash, role: 'ADMIN', emailVerified: true, emailVerifiedAt: now,
            mustResetPassword: true, approvalStatus: 'APPROVED', approvedAt: now, approvedBy: actor,
            adminProfile: { create: { universityId } } },
          select: adminSelect,
        });
        await recordPracticeAudit(tx, actor, 'ADMIN_CREATE_ADMIN', { id: row.id, type: 'User', label: row.name, universityId });
        return row;
      });
      return reply.code(201).send(admin);
    } catch (error) {
      if (isUniqueViolation(error, 'email')) throw new AppError(409, 'ACCOUNT_EXISTS', 'This email already has an account.');
      throw error;
    }
  });
};
