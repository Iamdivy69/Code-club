import { describe, expect, it } from 'vitest';
import { examProgress } from '../src/modules/exam/progress.js';
import { readRoadmap } from '../src/modules/roadmap/roadmap.js';

describe('staff roadmap scoping', () => {
  it('does not attach an arbitrary learner progress to a teacher roadmap view', async () => {
    let query: any;
    const db = { roadmapChapter: { findMany: async (args: unknown) => { query = args; return []; } } };
    await readRoadmap(db as never, {});
    expect(query.select.problems.select.progress.where).toEqual({ studentId: { in: [] } });
  });

  it('limits a teacher student report to exams they own or exams covering their classes', async () => {
    let query: any;
    const db = { practiceExamCandidate: { findMany: async (args: unknown) => { query = args; return []; } } };
    await examProgress(db as never, 'student', { ownerId: 'teacher', classIds: ['class'] });
    expect(query.where.exam.OR).toEqual([{ ownerId: 'teacher' }, { classIds: { hasSome: ['class'] } }]);
    await examProgress(db as never, 'student', {});
    expect(query.where.exam.id).toEqual({ in: [] });
  });
});
