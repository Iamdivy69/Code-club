import type { Prisma } from '@prisma/client';

export async function hasExamPin(db: Prisma.TransactionClient, problemId: string) {
  return Boolean(await db.practiceExamProblem.findFirst({
    where: { problemId, exam: { OR: [
      { status: { in: ['SCHEDULED', 'LIVE'] } },
      // Ended exams keep their pinned content version until results are released, so a failed
      // attempt can still be re-graded after the teacher edits the bank problem.
      { status: 'ENDED' },
      { status: 'RESULTS_RELEASED', showResults: false },
      { candidates: { some: { attempts: { some: { problemId, completedAt: null } } } } },
    ] } },
    select: { problemId: true },
  }));
}
