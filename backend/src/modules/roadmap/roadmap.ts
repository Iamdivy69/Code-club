import type { Prisma } from '@prisma/client';
import type { Roadmap, RoadmapChapterSummary, RoadmapStats } from '../practice/contracts.js';
import type { ExecutionPolicy } from '../practice/execution-policy.js';
import { gradedPracticeContract, publishedPracticeFor, publishedPracticeForUser } from '../practice/visibility.js';
import { localDay, streak } from '../study/progress-metrics.js';

export function judged(policy: ExecutionPolicy): Prisma.ProblemWhereInput {
  return { practiceContract: { ...gradedPracticeContract(policy), cases: { some: { hidden: true } } } };
}

export function roadmapProblemForUser(userId: string, policy: ExecutionPolicy): Prisma.ProblemWhereInput {
  return { AND: [publishedPracticeForUser(userId), judged(policy)] };
}

export function roadmapProblemForUniversity(universityId: string | null, policy: ExecutionPolicy): Prisma.ProblemWhereInput {
  return { AND: [publishedPracticeFor(universityId), judged(policy)] };
}

export const chapterFields = { id: true, title: true, order: true } as const;
export const roadmapProblemFields = { id: true, slug: true, title: true, topic: true, difficulty: true } as const;

export async function updateChapterTotal(tx: Prisma.TransactionClient, id: string) {
  const totalProblems = await tx.roadmapProblem.count({ where: { chapterId: id, problemId: { not: null } } });
  await tx.roadmapChapter.update({ where: { id }, data: { totalProblems } });
}

export async function readRoadmap(db: Prisma.TransactionClient, problem: Prisma.ProblemWhereInput, studentId?: string): Promise<Roadmap> {
  const chapters = await db.roadmapChapter.findMany({
    where: { problems: { some: { problem } } }, orderBy: [{ order: 'asc' }, { id: 'asc' }],
    select: { ...chapterFields, createdAt: true, problems: {
      where: { problem }, orderBy: [{ order: 'asc' }, { id: 'asc' }], select: {
        id: true, chapterId: true, order: true, title: true, difficulty: true, topic: true, leetcodeUrl: true, createdAt: true,
        problemId: true, problem: { select: { slug: true } }, progress: {
          // Prisma drops an empty OR; an explicit impossible student id keeps non-student views
          // from attaching an arbitrary learner's progress.
          where: studentId ? { studentId } : { studentId: { in: [] } }, select: { status: true, solvedAt: true, updatedAt: true },
        },
      },
    } },
  });
  let latest: Roadmap['next'] = null;
  let latestAt = -Infinity;
  let unstarted: Roadmap['next'] = null;
  const result = chapters.map(({ problems, createdAt, ...chapter }) => ({
    ...chapter, createdAt: createdAt.toISOString(), totalProblems: problems.length,
    solvedCount: problems.filter(({ progress }) => progress[0]?.status === 'SOLVED').length,
    problems: problems.flatMap(({ problem, problemId, progress: [progress], createdAt, ...item }, index) => {
      if (!problem || !problemId) return [];
      const myStatus = progress?.status ?? 'NOT_STARTED';
      const next = { id: item.id, chapterId: chapter.id, slug: problem.slug, title: item.title };
      if (myStatus !== 'SOLVED') {
        unstarted ??= next;
        if (progress && myStatus !== 'NOT_STARTED' && +progress.updatedAt > latestAt) {
          latestAt = +progress.updatedAt;
          latest = next;
        }
      }
      return [{ ...item, order: index + 1, problemId, problem, createdAt: createdAt.toISOString(), myStatus, solvedAt: progress?.solvedAt?.toISOString() ?? null }];
    }),
  }));
  return { chapters: result, next: latest ?? unstarted };
}

export function roadmapStats(roadmap: Roadmap): RoadmapStats {
  const solvedByDifficulty = { EASY: 0, MEDIUM: 0, HARD: 0 };
  const days = new Set<string>();
  let solved = 0;
  let total = 0;
  const chapters: RoadmapChapterSummary[] = roadmap.chapters.map(({ id, title, order, problems, solvedCount, totalProblems }) => {
    total += totalProblems;
    solved += solvedCount;
    for (const { myStatus, difficulty, solvedAt } of problems) {
      if (myStatus !== 'SOLVED') continue;
      solvedByDifficulty[difficulty]++;
      if (solvedAt) days.add(localDay(new Date(solvedAt)));
    }
    return { id, title, order, solved: solvedCount, total: totalProblems };
  });
  return { chapters, total, solved, percentage: total ? Math.round(100 * solved / total) : 0,
    streak: streak(days), solvedByDifficulty, next: roadmap.next };
}
