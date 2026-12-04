import type { PrismaClient } from '@prisma/client';
import { AppError } from '../../errors.js';
import { competitionInstitution, practiceUniversity } from '../practice/visibility.js';
import { competitionPhase } from './lifecycle.js';

export async function requireCompetitionAttempt(
  db: PrismaClient, competitionId: string, userId: string, problemId: string, version: number,
) {
  const institution = competitionInstitution(await practiceUniversity(db, userId));
  const [player, item] = await Promise.all([
    db.practiceCompetitionPlayer.findFirst({
      where: { competitionId, userId, competition: institution },
      select: { team: true, competition: { select: { startsAt: true, endsAt: true, submitGraceSeconds: true, battleDurationMinutes: true } } },
    }),
    db.practiceCompetitionProblem.findUnique({ where: { competitionId_problemId: { competitionId, problemId } }, select: { version: true } }),
  ]);
  if (!player || !item) throw new AppError(404, 'NOT_FOUND', 'Competition problem not found.');
  const window = player.competition;
  const graceOpen = window.startsAt !== null && window.endsAt !== null && Date.now() < +window.endsAt + window.submitGraceSeconds * 1_000;
  if (competitionPhase(window) !== 'Active' && !graceOpen) {
    throw new AppError(409, 'COMPETITION_CLOSED', 'This competition is outside its scoring window.');
  }
  if (window.startsAt !== null && window.startsAt > new Date()) {
    throw new AppError(409, 'COMPETITION_CLOSED', 'This competition is outside its scoring window.');
  }
  if (player.competition.battleDurationMinutes !== null && player.team === null) {
    throw new AppError(403, 'TEAM_REQUIRED', 'Only assigned team members can compete in this battle.');
  }
  if (item.version !== version) throw new AppError(409, 'PROBLEM_CHANGED', 'The competition problem changed and is temporarily unavailable.');
}
