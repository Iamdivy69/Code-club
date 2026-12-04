import type { Prisma } from '@prisma/client';
import { openPracticeClass } from '../placement/cohort-roster.js';
import { assessmentDeadline } from '../placement/assessment.js';
import type { ProblemEvent } from './contracts.js';
import { bankInstitution, competitionInstitution, practiceUniversity } from './visibility.js';

export async function pinnedBankProblem(db: Prisma.TransactionClient, userId: string, event: ProblemEvent, allowHost: boolean) {
  const { competitionId, assessmentId, assignmentId } = event;
  if (!competitionId && !assessmentId && !assignmentId) return [];
  const universityId = await practiceUniversity(db, userId);
  const now = new Date();
  let pins: Array<{ problemId: string; version: number }> = [];
  if (competitionId) {
    pins = await db.practiceCompetitionProblem.findMany({ where: { competitionId, competition: {
      ...competitionInstitution(universityId), startsAt: { lte: now }, endsAt: { gt: now },
      OR: [{ players: { some: { userId, OR: [{ team: { not: null } }, { competition: { battleDurationMinutes: null } }] } } },
        ...(allowHost ? [{ hostId: userId }] : [])],
    } }, select: { problemId: true, version: true } });
  } else if (assessmentId) {
    const assessment = await db.practiceAssessment.findFirst({ where: { id: assessmentId, candidateId: userId, finishedAt: null },
      select: { startedAt: true, durationMinutes: true, problems: { select: { problemId: true, version: true } } } });
    const deadline = assessment && assessmentDeadline(assessment);
    if (assessment && deadline && deadline > now) pins = assessment.problems;
  } else if (assignmentId && universityId) {
    const assignment = await db.practiceAssignment.findFirst({ where: {
      id: assignmentId, archived: false, startsAt: { lte: now }, dueAt: { gt: now }, classroom: {
        ...openPracticeClass, universityId, enrollments: { some: { studentId: userId, student: { universityId, user: { role: 'STUDENT' } } } },
      },
    }, select: { problemIds: true, problemVersions: true } });
    if (assignment) pins = assignment.problemIds.flatMap((problemId, index) => {
      const version = assignment.problemVersions[index];
      return version === undefined ? [] : [{ problemId, version }];
    });
  }
  return pins.map(({ problemId, version }): Prisma.ProblemWhereInput => ({
    id: problemId, practiceContract: {
      enabled: true, publicationScope: { not: null }, contentVersion: version, ...bankInstitution(universityId),
    },
  }));
}
