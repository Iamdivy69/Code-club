import { Prisma, type UserRole } from '@prisma/client';
import { enabledAccount } from '../../auth/account-state.js';
import { notExamPinned } from '../exam/pin-window.js';
import type { ExecutionPolicy } from './execution-policy.js';

export const legacyVisibleProblem = {
  NOT: { practiceContract: { is: { contestOnly: true } } },
} satisfies Prisma.ProblemWhereInput;

const publicContract = { enabled: true, contestOnly: false, teacherPrivate: false };
export const publishedPractice = {
  practiceContract: { ...publicContract, OR: [{ publicationScope: null }, { publicationScope: 'PLATFORM' }] },
  OR: [{ isPublished: true }, { practiceContract: { catalogue: { mappedLegacy: true } } }],
} satisfies Prisma.ProblemWhereInput;

export function publishedPracticeFor(universityId: string | null): Prisma.ProblemWhereInput {
  if (!universityId) return publishedPractice;
  return { OR: [publishedPractice, { isPublished: true, practiceContract: {
    ...publicContract, publicationScope: 'UNIVERSITY', bankUniversityId: universityId, bankUniversity: { isActive: true },
  } }] };
}

function universityMembership(userId: string): Prisma.UniversityWhereInput {
  return { isActive: true, OR: [
    { students: { some: { userId, user: { ...enabledAccount, role: 'STUDENT' } } } },
    { teachers: { some: { userId, user: { ...enabledAccount, role: 'TEACHER', emailVerified: true } } } },
    { adminProfiles: { some: { userId, user: { ...enabledAccount, role: 'ADMIN' } } } },
  ] };
}

export function publishedPracticeForUser(userId: string): Prisma.ProblemWhereInput {
  return { OR: [publishedPractice, { isPublished: true, practiceContract: {
    ...publicContract, publicationScope: 'UNIVERSITY', bankUniversity: universityMembership(userId),
  } }] };
}

// Public reading is deliberately stricter than publishedPractice: mapped legacy drafts are not
// reading material, and exam-pinned problems stay hidden until their results are released.
export const publicReadingPractice = {
  isPublished: true,
  practiceContract: { enabled: true, contestOnly: false, OR: [{ publicationScope: null }, { publicationScope: 'PLATFORM' }] },
  ...notExamPinned,
} satisfies Prisma.ProblemWhereInput;

// Historical learner views keep their own unscoped legacy solves while using the current
// published catalogue for everything else. One definition so analytics, profile report and the
// study routes cannot drift apart.
export function learnerPracticeFor(universityId: string | null): Prisma.ProblemWhereInput {
  return { OR: [{ practiceContract: { publicationScope: null } }, publishedPracticeFor(universityId)] };
}

export function learnerPracticeForUser(userId: string): Prisma.ProblemWhereInput {
  return { OR: [{ practiceContract: { publicationScope: null } }, publishedPracticeForUser(userId)] };
}

export function bankDraftOwner(userId: string): Prisma.ProblemWhereInput {
  return { createdByUserId: userId, practiceContract: {
    publicationScope: 'DRAFT', enabled: true, OR: [{ bankUniversityId: null }, { bankUniversity: universityMembership(userId) }],
  } };
}

export async function practiceUniversity(db: Prisma.TransactionClient, id: string): Promise<string | null> {
  const user = await db.user.findFirst({ where: { id, ...enabledAccount }, select: {
    role: true, emailVerified: true,
    student: { select: { universityId: true, university: { select: { isActive: true } } } },
    teacher: { select: { universityId: true, university: { select: { isActive: true } } } },
    adminProfile: { select: { universityId: true, university: { select: { isActive: true } } } },
  } });
  if (!user) return null;
  const profile = user.role === 'STUDENT' ? user.student
    : user.role === 'TEACHER' && user.emailVerified ? user.teacher
    : user.role === 'ADMIN' ? user.adminProfile : null;
  return profile?.university.isActive ? profile.universityId : null;
}

export const bankInstitution = (universityId: string | null): Prisma.PracticeProblemContractWhereInput => ({
  OR: [
    { bankUniversityId: null },
    ...(universityId ? [{ bankUniversityId: universityId, bankUniversity: { isActive: true } }] : []),
  ],
});

export function competitionInstitution(universityId: string | null): Prisma.PracticeCompetitionWhereInput {
  return { problems: { none: { problem: { practiceContract: {
    NOT: bankInstitution(universityId),
  } } } } };
}

export const contestProblem = {
  practiceContract: { enabled: true, contestOnly: true, publicationScope: null },
} satisfies Prisma.ProblemWhereInput;

export function organizerContestProblem(userId: string, role: UserRole): Prisma.ProblemWhereInput {
  if (role === 'SUPER_ADMIN') return contestProblem;
  return {
    ...contestProblem,
    OR: [
      { practiceContract: { teacherPrivate: false } },
      { createdByUserId: userId },
    ],
  };
}

export function contestSolverProblem(userId: string, now = new Date()): Prisma.ProblemWhereInput {
  const joined = { players: { some: { userId } } };
  const accessibleContest = (allowEndedForEveryone: boolean): Prisma.ProblemWhereInput => ({
    practiceContestProblems: {
      some: { competition: {
        kind: 'CONTEST',
        OR: [
          { hostId: userId },
          { endsAt: { lte: now }, ...(!allowEndedForEveryone && joined) },
          { startsAt: { lte: now }, endsAt: { gt: now }, ...joined },
        ],
      } },
    },
  });
  return {
    ...contestProblem,
    OR: [
      { practiceContract: { teacherPrivate: false }, ...accessibleContest(true) },
      { practiceContract: { teacherPrivate: true }, OR: [{ createdByUserId: userId }, accessibleContest(false)] },
    ],
  };
}

// Reading publication must not place unverified imports in graded events or assignments.
export function gradedPracticeContract(policy: ExecutionPolicy) {
  return { hiddenSetEnabled: true, ...policy.releasedOrOriginal() } satisfies Prisma.PracticeProblemContractWhereInput;
}

// Older catalogue and contest pickers report invalid selections as bad input.
export async function hasUnavailableBankSelection(tx: Prisma.TransactionClient, selected: string[], found: { slug: string }[]) {
  const listed = new Set(found.map(({ slug }) => slug));
  const omitted = [...new Set(selected)].filter((slug) => !listed.has(slug));
  if (!omitted.length) return false;
  const legacy = await tx.problem.count({ where: { slug: { in: omitted }, practiceContract: { publicationScope: null } } });
  return legacy !== omitted.length;
}

export async function lockProblemPins(tx: Prisma.TransactionClient, slugs: string[]) {
  await tx.$queryRaw(Prisma.sql`
    SELECT contract.problem_id FROM practice_problem_contracts contract
    JOIN problems ON problems.id = contract.problem_id
    WHERE problems.slug IN (${Prisma.join(slugs)}) ORDER BY contract.problem_id FOR SHARE OF contract
  `);
}

export const executablePractice = {
  ...publishedPractice,
  practiceContract: { ...publishedPractice.practiceContract, catalogue: { is: null } },
} satisfies Prisma.ProblemWhereInput;
