const labels: Record<string, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  java: 'Java',
  cpp: 'C++',
  c: 'C',
  typescript: 'TypeScript',
};

/** Canonical display label for a Practice language key. */
export const languageLabel = (language: string): string => labels[language] ?? language;
