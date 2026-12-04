import type { SessionUser } from '../../../../shared/src/types/practice';

export const problemBankPage = '/practice/problem-bank';
export const canOpenProblemBank = (role?: SessionUser['role']) =>
  role === 'TEACHER' || role === 'ADMIN' || role === 'SUPER_ADMIN';

export function readProblemBundle(text: string): unknown[] {
  if (new TextEncoder().encode(text).byteLength >= 2 * 1024 * 1024) {
    throw new Error('Choose a JSON file smaller than 2 MiB.');
  }
  const input: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  const list = Array.isArray(input) ? input : [input];
  if (list.length < 1 || list.length > 50) throw new Error('Include between 1 and 50 problems.');
  return list;
}
