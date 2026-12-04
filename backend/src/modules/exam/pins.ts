import type { Prisma } from '@prisma/client';

export async function hasExamPin(db: Prisma.TransactionClient, problemId: string) {
  return Boolean(await db.practiceExamProblem.findFirst({
    where: { problemId, exam: { OR: [
      { status: { in: ['SCHEDULED', 'LIVE'] } },
      { candidates: { some: { attempts: { some: { problemId, completedAt: null } } } } },
    ] } },
    select: { problemId: true },
  }));
}
