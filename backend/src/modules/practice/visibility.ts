import type { Prisma, UserRole } from '@prisma/client';
import type { ExecutionPolicy } from './execution-policy.js';

export const legacyVisibleProblem = {
  NOT: { practiceContract: { is: { contestOnly: true } } },
} satisfies Prisma.ProblemWhereInput;

export const publishedPractice = {
  practiceContract: { enabled: true, contestOnly: false, teacherPrivate: false },
  OR: [{ isPublished: true }, { practiceContract: { catalogue: { mappedLegacy: true } } }],
} satisfies Prisma.ProblemWhereInput;

export const contestProblem = {
  practiceContract: { enabled: true, contestOnly: true },
} satisfies Prisma.ProblemWhereInput;

export function organizerContestProblem(userId: string, role: UserRole): Prisma.ProblemWhereInput {
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return contestProblem;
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

export const executablePractice = {
  ...publishedPractice,
  practiceContract: { ...publishedPractice.practiceContract, catalogue: { is: null } },
} satisfies Prisma.ProblemWhereInput;
