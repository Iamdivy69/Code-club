import type { Prisma } from '@prisma/client';

/**
 * A pin whose content must stay secret: the exam is scheduled or live, or it has ended and its
 * results have not been released yet. Once results are released the editorial and hints return.
 *
 * The predicate deliberately does not depend on a clock snapshot at module load; Prisma evaluates
 * the relation condition against the rows at query time.
 */
export const examContentPin = {
  exam: { OR: [
    { status: { in: ['SCHEDULED', 'LIVE'] } },
    { status: 'ENDED' },
  ] },
} satisfies Prisma.PracticeExamProblemWhereInput;

/** Restricts a Problem query to problems that are not pinned by an unreleased exam. */
export const notExamPinned: Prisma.ProblemWhereInput = { practiceExamProblems: { none: examContentPin } };
