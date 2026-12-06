/**
 * LeetCode-style formatting for problem examples and the custom-testcase console.
 *
 * The judge API stores every visible case as a JSON object string, e.g.
 * `{"nums":[2,7,11,15],"target":9}`. Raw JSON is developer notation; this module
 * turns it into the `nums = [2,7,11,15], target = 9` shape students expect, and
 * converts the per-parameter fields back into exactly the same JSON object.
 */

export type ParameterField = { name: string; value: string };

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const EMPTY_FIELD_MESSAGE = 'Enter a value for this parameter.';
export const INVALID_LITERAL_MESSAGE = 'Enter a valid JSON literal, e.g. 2, [1,2], or "abc".';
export const EXPECTED_INVALID_MESSAGE = 'Enter a valid JSON literal, or leave the field empty.';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function formatLiteral(value: unknown): string {
  if (value === undefined) return 'undefined';
  return JSON.stringify(value) ?? String(value);
}

function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

export function parseLiteral(text: string): ParseResult<unknown> {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: INVALID_LITERAL_MESSAGE };
  }
}

/** Parse a value that the console will send as `expectedOutput`. Blank means null. */
export function parseExpectedOutput(text: string): ParseResult<unknown> {
  if (!text.trim()) return { ok: true, value: null };
  const parsed = parseLiteral(text);
  return parsed.ok ? parsed : { ok: false, error: EXPECTED_INVALID_MESSAGE };
}

export function fieldError(value: string): string {
  if (!value.trim()) return EMPTY_FIELD_MESSAGE;
  return parseLiteral(value).ok ? '' : INVALID_LITERAL_MESSAGE;
}

export function expectedError(value: string): string {
  if (!value.trim()) return '';
  return parseLiteral(value).ok ? '' : EXPECTED_INVALID_MESSAGE;
}

/** Raw JSON textarea fallback for problems that expose no parameter metadata. */
export function rawInputError(value: string): string {
  const parsed = parseLiteral(value);
  if (!parsed.ok || !isPlainObject(parsed.value)) {
    return 'Enter a JSON object with the problem’s parameter names.';
  }
  return '';
}

/**
 * Parameter names and their order come from the case objects the API already
 * returns. JSON preserves insertion order, and the judge builds each case from
 * the problem's `parameterOrder`, so `Object.keys` mirrors the function signature.
 */
export function inputParameterNames(cases: ReadonlyArray<{ input: string }>): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of cases) {
    const parsed = parseLiteral(item.input);
    if (!parsed.ok || !isPlainObject(parsed.value)) continue;
    for (const name of Object.keys(parsed.value)) {
      if (seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

/** Split a case's JSON object into one editable field per parameter. */
export function fieldsFromInput(raw: string, names: ReadonlyArray<string> = []): ParameterField[] {
  const parsed = parseLiteral(raw);
  const source = parsed.ok && isPlainObject(parsed.value) ? parsed.value : undefined;
  const keys = names.length ? names : source ? Object.keys(source) : [];
  return keys.map((name) => ({
    name,
    value: source && Object.hasOwn(source, name) ? formatLiteral(source[name]) : '',
  }));
}

export type BuildInputResult = { ok: true; value: Record<string, unknown> } | { ok: false; errors: Record<string, string> };

/** Convert per-parameter fields back into the JSON object the API expects. */
export function buildInputObject(fields: ReadonlyArray<ParameterField>): BuildInputResult {
  const value: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const error = fieldError(field.value);
    if (error) {
      errors[field.name] = error;
      continue;
    }
    const parsed = parseLiteral(field.value);
    if (parsed.ok) value[field.name] = parsed.value;
    else errors[field.name] = parsed.error;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/**
 * Render an example input the way LeetCode does: one assignment per parameter.
 * When no parameter metadata exists (arrays, scalars, hand-written prose) fall
 * back to pretty JSON or the original text.
 */
export function formatExampleInput(raw: string): string {
  const parsed = parseLiteral(raw.trim());
  if (!parsed.ok) return raw.trim();
  if (isPlainObject(parsed.value)) {
    const entries = Object.entries(parsed.value);
    if (!entries.length) return '{}';
    return entries.map(([name, value]) => name + ' = ' + formatLiteral(value)).join(', ');
  }
  return prettyJson(parsed.value);
}

/** Render an output/expected value as a code literal: `[0,1]`, `"abc"`, `true`. */
export function formatExampleOutput(raw: string): string {
  const parsed = parseLiteral(raw.trim());
  return parsed.ok ? formatLiteral(parsed.value) : raw.trim();
}
