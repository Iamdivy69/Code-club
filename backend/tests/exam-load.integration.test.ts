import { expect, it } from 'vitest';
import { runExamLoadTest } from '../../scripts/exam-load-test.mts';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
it.skipIf(!connection)('admits and grades a concurrent class using the fake judge', async () => {
  const count = Number(process.env.EXAM_LOAD_CANDIDATES ?? 6);
  const metrics = await runExamLoadTest(connection!, count);
  expect(metrics.judgeCalls).toBe(count * 6);
  expect(metrics.peakConnections).toBeGreaterThan(0);
  expect(metrics.p95Ms.submitAdmission).toBeGreaterThan(0);
  process.stderr.write('Exam load test ' + JSON.stringify(metrics) + '\n');
}, 150_000);
