import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { isUniqueViolation } from '../src/unique-violation.js';

const known = (meta: Record<string, unknown>, code = 'P2002') =>
  new Prisma.PrismaClientKnownRequestError('unique', { code, clientVersion: 'test', meta });

describe('isUniqueViolation', () => {
  it('reads array targets from the query engine', () => {
    expect(isUniqueViolation(known({ target: ['user_id', 'request_key'] }), 'user_id', 'request_key')).toBe(true);
    expect(isUniqueViolation(known({ target: ['email'] }), 'user_id')).toBe(false);
  });
  it('reads a constraint-name target', () => {
    expect(isUniqueViolation(known({ target: 'users_email_key' }), 'email')).toBe(true);
  });
  it('reads the pg driver adapter shape', () => {
    const meta = { driverAdapterError: { cause: { constraint: { index: 'practice_submissions_user_id_request_key_key' } } } };
    expect(isUniqueViolation(known(meta), 'user_id', 'request_key')).toBe(true);
    expect(isUniqueViolation(known(meta), 'email')).toBe(false);
  });
  it('reads adapter field arrays', () => {
    const meta = { driverAdapterError: { cause: { constraint: { fields: ['join_code'] } } } };
    expect(isUniqueViolation(known(meta), 'join_code')).toBe(true);
  });
  it('ignores other errors', () => {
    expect(isUniqueViolation(known({ target: ['email'] }, 'P2025'), 'email')).toBe(false);
    expect(isUniqueViolation(new Error('x'), 'email')).toBe(false);
    expect(isUniqueViolation(known({}), 'email')).toBe(false);
  });
});
