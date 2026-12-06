import { describe, expect, it } from 'vitest';
import { hasExamPin } from '../src/modules/exam/pins.js';

describe('exam pin protection', () => {
  it('keeps bank content frozen for ended and unreleased-result exams', async () => {
    let query: any;
    const db = { practiceExamProblem: { findFirst: async (args: unknown) => { query = args; return null; } } };
    await hasExamPin(db as never, 'problem');
    expect(query.where.exam.OR).toContainEqual({ status: 'ENDED' });
    expect(query.where.exam.OR).toContainEqual({ status: 'RESULTS_RELEASED', showResults: false });
    expect(query.where.exam.OR).toContainEqual({ status: { in: ['SCHEDULED', 'LIVE'] } });
  });
});
