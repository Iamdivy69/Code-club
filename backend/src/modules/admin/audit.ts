import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import type { PracticeOptions } from '../practice/routes.js';
import { requireAdmin, type AdminScope } from '../../auth/rbac.js';
import { missing, pagination, paginationQuery } from './scope.js';

const areas = ['catalogue', 'community', 'placement', 'membership', 'accounts'] as const;
type Area = typeof areas[number];
const actions = {
  practice_publication_removed: ['community', 'Reported content removed'],
  practice_report_reviewed: ['community', 'Content report reviewed'],
  practice_settings_updated: ['accounts', 'Operational settings updated'],
  practice_progress_reset: ['accounts', 'Practice progress reset'],
  practice_problem_created: ['catalogue', 'Problem draft created'],
  practice_problem_approved: ['catalogue', 'Teacher problem approved'],
  practice_problem_deleted: ['catalogue', 'Private teacher problem deleted'],
  practice_problem_published: ['catalogue', 'Problem published'],
  practice_problem_tests_updated: ['catalogue', 'Problem tests updated'],
  practice_problem_unpublished: ['catalogue', 'Problem unpublished'],
  practice_roadmap_reordered: ['catalogue', 'Roadmap reordered'],
  practice_roadmap_problem_added: ['catalogue', 'Problem added to roadmap'],
  practice_roadmap_problem_removed: ['catalogue', 'Problem removed from roadmap'],
  practice_exam_saved: ['placement', 'Exam draft saved'],
  practice_exam_scheduled: ['placement', 'Exam scheduled'],
  practice_exam_extended: ['placement', 'Exam time extended'],
  practice_exam_ended: ['placement', 'Exam ended early'],
  practice_exam_disqualified: ['placement', 'Exam candidate disqualified'],
  practice_exam_reinstated: ['placement', 'Exam candidate reinstated'],
  practice_exam_results_released: ['placement', 'Exam results released'],
  practice_exam_results_unreleased: ['placement', 'Exam results unreleased'],
  practice_exam_candidate_added: ['placement', 'Exam candidate added late'],
  practice_exam_graded: ['placement', 'Exam final marks saved'],
  practice_exam_regrade_queued: ['placement', 'Exam re-grade queued'],
  practice_ambassador_claimed: ['community', 'Ambassador milestone claimed'],
  practice_ambassador_activated: ['membership', 'Ambassador access activated'],
  practice_publication_reviewed: ['community', 'Community submission reviewed'],
  practice_opportunity_imported: ['community', 'Opportunity imported'],
  practice_opportunity_verified: ['community', 'Opportunity source verified'],
  practice_opportunity_created: ['community', 'Opportunity created'],
  practice_opportunity_published: ['community', 'Opportunity published'],
  practice_opportunity_unpublished: ['community', 'Opportunity unpublished'],
  practice_reward_created: ['community', 'Reward added'],
  practice_redemption_fulfilled: ['community', 'Reward redemption fulfilled'],
  practice_recruiter_reviewed: ['placement', 'Recruiter application reviewed'],
  practice_officer_application_approved: ['placement', 'Officer application approved'],
  practice_officer_application_rejected: ['placement', 'Officer application rejected'],
  practice_institution_approved: ['placement', 'Institution domain approved'],
  practice_institution_rejected: ['placement', 'Institution application rejected'],
  practice_institution_revoked: ['placement', 'Institution domain revoked'],
  practice_placement_team_designate: ['placement', 'Placement lead designated'],
  practice_placement_team_invite: ['placement', 'Placement member added'],
  practice_placement_team_transfer: ['placement', 'Placement leadership transferred'],
  practice_placement_team_remove: ['placement', 'Placement member removed'],
  practice_membership_granted: ['membership', 'Membership granted'],
  practice_membership_revoked: ['membership', 'Membership revoked'],
  practice_account_suspended: ['accounts', 'Practice access suspended'],
  practice_account_restored: ['accounts', 'Practice access restored'],
  ADMIN_UPDATE_USER: ['accounts', 'Account updated'],
  ADMIN_DEACTIVATE_USER: ['accounts', 'Account deactivated'],
  ADMIN_CHANGE_ROLE: ['accounts', 'Account role changed'],
  ADMIN_APPROVE_USER: ['accounts', 'Teacher approved'],
  ADMIN_REJECT_USER: ['accounts', 'Teacher rejected'],
  ADMIN_CREATE_CLASS: ['accounts', 'Class created'],
  ADMIN_UPDATE_CLASS: ['accounts', 'Class updated'],
  ADMIN_ASSIGN_TEACHER: ['accounts', 'Primary teacher assigned'],
  ADMIN_DELETE_CLASS: ['accounts', 'Class archived'],
  ADMIN_CREATE_UNIVERSITY: ['accounts', 'University created'],
  ADMIN_CREATE_ADMIN: ['accounts', 'University administrator created'],
  ADMIN_BULK_IMPORT: ['accounts', 'Accounts imported'],
} satisfies Record<string, [Area, string]>;

type Action = keyof typeof actions;
type Target = { id: string; type: string; label?: string; state?: string; reason?: string; universityId?: string };
const metadata = z.object({ label: z.string().optional(), state: z.string().optional(), reason: z.string().optional(), universityId: z.uuid().optional() });

export async function recordPracticeAudit(tx: Prisma.TransactionClient, actorId: string, eventType: Action, target: Target) {
  const details = { ...(target.label && { label: target.label }), ...(target.state && { state: target.state }), ...(target.reason && { reason: target.reason }),
    ...(target.universityId && { universityId: target.universityId }) };
  await tx.auditLog.create({ data: {
    userId: actorId, eventType, resourceType: target.type, resourceId: target.id, metadata: details,
  } });
}

const legacyUniversityEvents = [
  'practice_institution_approved', 'practice_institution_rejected', 'practice_institution_revoked',
  'practice_officer_application_approved', 'practice_officer_application_rejected',
  'practice_placement_team_designate', 'practice_placement_team_invite', 'practice_placement_team_transfer',
  'practice_placement_team_remove',
];

function auditScope({ universityId }: AdminScope): Prisma.AuditLogWhereInput {
  if (universityId === '*') return {};
  // Scope by the resource recorded at write time. An actor can change universities.
  return { OR: [
    { metadata: { path: ['universityId'], equals: universityId } },
    { eventType: { in: legacyUniversityEvents }, resourceType: 'university', resourceId: universityId },
  ] };
}

export const practiceAuditRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.get('/audit', async (request, reply) => {
    const { id } = await authenticate(request);
    const scope = await requireAdmin(db, id);
    const { area, before, limit } = z.object({
      area: z.enum(areas).optional(), before: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(50).default(25),
    }).parse(request.query);
    reply.header('Cache-Control', 'private, no-store');
    const eventType = { in: Object.entries(actions).filter(([, [group]]) => !area || area === group).map(([name]) => name) };
    const scoped = { eventType, ...auditScope(scope) };
    const anchor = before && await db.auditLog.findFirst({ where: { id: before, ...scoped }, select: { id: true, createdAt: true } });
    if (before && !anchor) {
      if (scope.universityId !== '*') missing('Audit entry');
      throw new AppError(400, 'INVALID_AUDIT_CURSOR', 'Refresh the audit log to start a new page.');
    }
    const rows = await db.auditLog.findMany({
      where: { AND: [scoped, ...(anchor ? [{ OR: [
        { createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ] }] : [])] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1,
      select: { id: true, eventType: true, resourceType: true, resourceId: true, metadata: true,
        createdAt: true, user: { select: { name: true, email: true } } },
    });
    const entries = rows.slice(0, limit).map((row) => {
      const [group, action] = actions[row.eventType as Action];
      const details = metadata.safeParse(row.metadata);
      return {
        id: row.id, area: group, action, createdAt: row.createdAt, actor: row.user,
        target: { type: row.resourceType, id: row.resourceId, label: details.data?.label ?? null, state: details.data?.state ?? null, reason: details.data?.reason ?? null },
      };
    });
    return { entries, next: rows.length > limit ? entries[entries.length - 1]?.id ?? null : null };
  });

  app.get('/audit-logs', async (request, reply) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { page, limit, userId, eventType } = z.object({
      ...paginationQuery, userId: z.uuid().optional(), eventType: z.string().trim().max(100).optional(),
    }).parse(request.query);
    const where: Prisma.AuditLogWhereInput = {
      ...auditScope(scope), userId, eventType: eventType ? { contains: eventType, mode: 'insensitive' } : undefined,
    };
    const [logs, total] = await db.$transaction([
      db.auditLog.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit,
        select: { id: true, userId: true, eventType: true, resourceType: true, resourceId: true, ipAddress: true,
          userAgent: true, metadata: true, createdAt: true, user: { select: { name: true, email: true, role: true } } },
      }),
      db.auditLog.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    reply.header('Cache-Control', 'private, no-store');
    return { logs: logs.map((row) => ({ ...row, metadata: metadata.safeParse(row.metadata).data ?? null })), pagination: pagination(page, limit, total) };
  });
};
