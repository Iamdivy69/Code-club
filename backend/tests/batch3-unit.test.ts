import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { validJudgeEndpoint } from '../src/execution.js';
import { buildProgram, type Suite } from '../src/modules/practice/drivers.js';
import { isUniqueViolation } from '../src/unique-violation.js';

function unique(meta: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002', clientVersion: 'test', meta,
  });
}

describe('unique violation matching', () => {
  it('matches a whole identifier segment, not a substring', () => {
    const mail = unique({ target: 'users_email_digest_key' });
    expect(isUniqueViolation(mail, 'email')).toBe(false);
    expect(isUniqueViolation(mail, 'emailDigest')).toBe(false);
    expect(isUniqueViolation(unique({ target: 'users_email_key' }), 'email')).toBe(true);
    expect(isUniqueViolation(unique({ target: 'exam_id_user_id_key' }), 'exam_id', 'user_id')).toBe(true);
  });

  it('falls back to the adapter constraint name when the target array is empty', () => {
    const error = unique({
      target: [],
      driverAdapterError: { cause: { constraint: { index: 'users_email_key' } } },
    });
    expect(isUniqueViolation(error, 'email')).toBe(true);
  });
});

describe('judge endpoint privacy', () => {
  it('accepts a private IPv6 judge only when private HTTP is enabled', () => {
    expect(validJudgeEndpoint('http://[fd00::1]:2358', 'production', true)).toBe(true);
    expect(validJudgeEndpoint('http://[fd00::1]:2358', 'production', false)).toBe(false);
    expect(validJudgeEndpoint('http://[fe80::1]:2358', 'production', true)).toBe(true);
    expect(validJudgeEndpoint('http://[2001:db8::1]:2358', 'production', true)).toBe(false);
    expect(validJudgeEndpoint('http://judge0:2358', 'production', true)).toBe(true);
    expect(validJudgeEndpoint('http://judge0:2358', 'production', false)).toBe(false);
  });
});

describe('C tree lookup driver', () => {
  it('uses an explicit stack rather than recursion for node lookup', () => {
    const suite: Suite = {
      functionName: 'find', parameterOrder: ['root', 'value'], comparisonMode: 'EXACT',
      nativeSignature: { args: ['TreeNode', 'int'], returns: 'TreeNode', treeResult: 'value' },
    };
    const program = buildProgram('c', suite, JSON.stringify({ root: [1, null, 2], value: 2 }),
      'struct TreeNode* find(struct TreeNode* root, int value) { return root; }');
    expect(program.source).toContain('while (used)');
    expect(program.source).not.toContain('_practice_tree_find(root->left');
  });
});
