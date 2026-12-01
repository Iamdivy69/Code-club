export function errorDiagnostic(error: unknown) {
  if (!error || typeof error !== 'object') return { kind: 'UnknownError' };
  const kind = 'name' in error && typeof error.name === 'string' ? error.name : 'UnknownError';
  const code = 'code' in error && typeof error.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : undefined;
  return { kind, code };
}
