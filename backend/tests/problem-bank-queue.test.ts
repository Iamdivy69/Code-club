import { expect, it } from 'vitest';
import { boundedExecutionQueue } from '../src/modules/practice/execution-queue.js';

it('schedules waiting student work ahead of queued verification cases', async () => {
  const queue = boundedExecutionQueue(undefined, 1);
  const order: string[] = [];
  const running = Promise.withResolvers<void>();
  const first = queue(async () => running.promise, 'verification');
  const waitingVerification = queue(async () => { order.push('verification'); }, 'verification');
  const submission = queue(async () => { order.push('submission'); });
  running.resolve();
  await Promise.all([first, waitingVerification, submission]);
  expect(order).toEqual(['submission', 'verification']);
});
