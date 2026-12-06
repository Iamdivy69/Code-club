import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { executionPolicy, loadReleasedCatalogue } from '../src/modules/practice/execution-policy.js';

const digest = 'a'.repeat(64);
const other = 'b'.repeat(64);
const imported = { sourceSlug: 'contains-duplicate', contentDigest: digest };

describe('execution policy', () => {
  it('renders an empty allowlist as originals-only instead of matching every import', () => {
    expect(executionPolicy().releasedOrOriginal()).toEqual({ catalogue: { is: null } });
    expect(executionPolicy(new Map()).releasedOrOriginal()).toEqual({ catalogue: { is: null } });
  });

  it('blocks every imported problem when nothing is released and allows originals', () => {
    const policy = executionPolicy();
    expect(policy.pending(imported)).toBe(true);
    expect(policy.pending(null)).toBe(false);
    expect(policy.pending(undefined)).toBe(false);
    expect(policy.languages(null)).toBeUndefined();
    expect(() => policy.require(imported, 'python')).toThrow(expect.objectContaining({ code: 'CATALOGUE_EXECUTION_PENDING' }));
    expect(() => policy.require(null, 'python')).not.toThrow();
  });

  it('allows a listed language and blocks an unlisted one for a matching digest', () => {
    const policy = executionPolicy(new Map([['contains-duplicate', { contentDigest: digest, languages: new Set(['python', 'java']) }]]));
    expect(policy.pending(imported)).toBe(false);
    expect(policy.languages(imported)).toEqual(['python', 'java']);
    expect(() => policy.require(imported, 'python')).not.toThrow();
    expect(() => policy.require(imported, 'cpp')).toThrow(expect.objectContaining({ code: 'LANGUAGE_UNAVAILABLE', statusCode: 400 }));
  });

  it('blocks a slug whose content changed after verification', () => {
    const policy = executionPolicy(new Map([['contains-duplicate', { contentDigest: digest, languages: new Set(['python']) }]]));
    expect(policy.pending({ ...imported, contentDigest: other })).toBe(true);
    expect(policy.languages({ ...imported, contentDigest: other })).toEqual([]);
    expect(() => policy.require({ ...imported, contentDigest: other }, 'python')).toThrow(expect.objectContaining({ code: 'CATALOGUE_EXECUTION_PENDING' }));
  });

  it('lists every starter for a read-only import and only released languages otherwise', () => {
    const available = ['python', 'java', 'cpp'];
    const released = executionPolicy(new Map([['contains-duplicate', { contentDigest: digest, languages: new Set(['python']) }]]));
    expect(executionPolicy().listed(imported, available)).toEqual(available);
    expect(executionPolicy().listed(undefined, available)).toEqual(available);
    expect(released.listed(imported, available)).toEqual(['python']);
    expect(released.listed({ ...imported, contentDigest: other }, available)).toEqual(available);
  });

  it('loads a valid file and rejects a missing or invalid one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'codeclub-released-'));
    try {
      const file = join(dir, 'released-catalogue.json');
      writeFileSync(file, JSON.stringify({ version: 1, entries: {
        'contains-duplicate': { contentDigest: digest, languages: ['python', 'java'] },
      } }));
      const loaded = loadReleasedCatalogue(file);
      expect(loaded.get('contains-duplicate')).toEqual({ contentDigest: digest, languages: new Set(['python', 'java']) });

      writeFileSync(file, JSON.stringify({ version: 1, entries: {
        'contains-duplicate': { contentDigest: 'too-short', languages: ['python'] },
      } }));
      expect(() => loadReleasedCatalogue(file)).toThrow(/PRACTICE_RELEASED_CATALOGUE_FILE is invalid/);

      expect(() => loadReleasedCatalogue(join(dir, 'missing.json'))).toThrow(/PRACTICE_RELEASED_CATALOGUE_FILE could not be read/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
