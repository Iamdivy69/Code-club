import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { openBattleLobbyTtlMs, openCompetitions } from '../src/modules/competition/lifecycle.js';
import { invalidateOperationalSettings, operationalSettings, settingsDefaults } from '../src/modules/admin/settings.js';
import { dayStart } from '../src/modules/study/progress-metrics.js';
import { weightedExpectationJson, weightedPlan } from '../src/modules/practice/weighted-sampling.js';

describe('batch 2 regression units', () => {
  it('expires an abandoned battle lobby instead of blocking its host forever', () => {
    const now = new Date('2026-12-06T12:00:00.000Z');
    const where = openCompetitions(now) as { OR: Array<Record<string, unknown>> };
    expect(where.OR[1]).toMatchObject({
      startsAt: null,
      battleDurationMinutes: { not: null },
      createdAt: { gt: new Date(+now - openBattleLobbyTtlMs) },
    });
  });

  it('computes the IST day start without repeating the +05:30 literal', () => {
    expect(dayStart('2026-01-02').toISOString()).toBe('2026-01-01T18:30:00.000Z');
  });

  it('rejects a weighted sample whose outcome count exceeds what the draw budget can validate', () => {
    const design = { weightedSampling: { method: 'draw', weightArgument: 0 } };
    const plan = (weights: number[]) => weightedPlan(design, JSON.stringify({
      operations: ['build', ...weights.map(() => 'draw')],
      arguments: [[weights], ...weights.map(() => [])],
    }), weightedExpectationJson);
    expect(plan([1, 2])).toEqual({ method: 'draw', weights: [1, 2] });
    expect(() => plan(Array.from({ length: 2049 }, () => 1))).toThrow(/at most 2048/);
  });

  it('caches the maintenance settings lookup and invalidates it on demand', async () => {
    const findUnique = vi.fn().mockResolvedValue({ ...settingsDefaults, maintenance: true });
    const db = { practiceOperationalSettings: { findUnique } } as unknown as Prisma.TransactionClient;
    expect((await operationalSettings(db)).maintenance).toBe(true);
    expect((await operationalSettings(db)).maintenance).toBe(true);
    expect(findUnique).toHaveBeenCalledTimes(1);
    invalidateOperationalSettings();
    await operationalSettings(db);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});
