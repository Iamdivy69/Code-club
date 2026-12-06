import { Prisma } from '@prisma/client';

type Window = { startsAt: Date | null; endsAt: Date | null };

export const openBattleLobbyTtlMs = 6 * 60 * 60_000;

export function competitionPhase({ startsAt, endsAt }: Window, now = new Date()) {
  if (!startsAt || !endsAt) return 'Lobby';
  if (startsAt > now) return 'Upcoming';
  return endsAt <= now ? 'Ended' : 'Active';
}

export function openCompetitions(at = new Date()): Prisma.PracticeCompetitionWhereInput {
  // An abandoned lobby must not block its host (and its problems) forever.
  const lobbyCutoff = new Date(+at - openBattleLobbyTtlMs);
  return { OR: [{ endsAt: { gt: at } }, { startsAt: null, battleDurationMinutes: { not: null }, createdAt: { gt: lobbyCutoff } }] };
}

export async function lockCompetition(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw(Prisma.sql`SELECT id FROM practice_competitions WHERE id = ${id}::uuid FOR UPDATE`);
}
