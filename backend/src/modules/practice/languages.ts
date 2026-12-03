import { z } from 'zod';
import type { PracticeLanguage } from './contracts.js';

export const languages = {
  python: { key: 'python', label: 'Python', judgeId: 71, timeFactor: 3.0, editor: 'python', indentSize: 4 },
  javascript: { key: 'javascript', label: 'JavaScript', judgeId: 63, timeFactor: 1.5, editor: 'javascript', indentSize: 2 },
  java: { key: 'java', label: 'Java', judgeId: 62, timeFactor: 1.5, editor: 'java', indentSize: 4 },
  cpp: { key: 'cpp', label: 'C++', judgeId: 54, timeFactor: 1.0, editor: 'cpp', indentSize: 4 },
  c: { key: 'c', label: 'C', judgeId: 50, timeFactor: 1.0, editor: 'c', indentSize: 4 },
  typescript: { key: 'typescript', label: 'TypeScript', judgeId: 74, timeFactor: 1.5, editor: 'typescript', indentSize: 2 },
} as const satisfies Record<PracticeLanguage, { key: PracticeLanguage; label: string; judgeId: number; timeFactor: number; editor: string; indentSize: number }>;
export const languageKey = z.enum(['python', 'javascript', 'java', 'cpp', 'c', 'typescript']);
// The authored starter is the availability switch for a particular problem.
export const startersSchema = z.partialRecord(languageKey, z.string().min(1).max(50_000));
