import { afterEach, describe, expect, it } from 'vitest';
import { practiceEnabled } from '../../integration/backend/rollout.js';

const original = process.env.PRACTICE_ENABLED;
afterEach(() => {
  if (original === undefined) delete process.env.PRACTICE_ENABLED;
  else process.env.PRACTICE_ENABLED = original;
});

describe('merged DSA host rollout flag', () => {
  it('treats malformed and case-varied values as enabled/disabled instead of throwing', () => {
    for (const value of ['true', 'True', 'TRUE', ' true ']) {
      process.env.PRACTICE_ENABLED = value;
      expect(practiceEnabled(), value).toBe(true);
    }
    for (const value of ['false', 'False', '', 'maybe']) {
      process.env.PRACTICE_ENABLED = value;
      expect(practiceEnabled(), value).toBe(false);
    }
    delete process.env.PRACTICE_ENABLED;
    expect(practiceEnabled()).toBe(false);
  });
});
