/**
 * A feedback link is only rendered for an explicitly configured http(s) URL. A blank value must
 * not turn into the current page and a scheme-less value must not become a relative path.
 */
export function feedbackHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
