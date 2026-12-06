export type HintLevel = 1 | 2 | 3;

/* The Description tab unmounts when another left tab is opened. Keep fetched hint text at module
   scope so switching tabs cannot spend the daily quota again just to re-read a hint. The key
   includes the signed-in user: a shared device must not expose a previous user's paid hint. */
const hintCache = new Map<string, Partial<Record<HintLevel, string>>>();

export function hintCacheKey(userId: string | undefined, slug: string) {
  return (userId ?? 'anonymous') + ':' + slug;
}

export function cachedHints(key: string): Partial<Record<HintLevel, string>> | undefined;
export function cachedHints(key: string, level: HintLevel): string | undefined;
export function cachedHints(key: string, level?: HintLevel) {
  const entry = hintCache.get(key);
  return level === undefined ? entry : entry?.[level];
}

export function rememberHint(key: string, level: HintLevel, hint: string) {
  hintCache.set(key, { ...hintCache.get(key), [level]: hint });
}

/** Called when the account changes so no hint text survives a logout or expiry. */
export function clearHintCache() {
  hintCache.clear();
}
