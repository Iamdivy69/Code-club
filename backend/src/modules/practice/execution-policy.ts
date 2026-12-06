import { readFileSync } from 'node:fs';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { languageKey } from './languages.js';

export type ReleasedCatalogue = Map<string, { contentDigest: string; languages: Set<string> }>;
type CatalogueRef = { sourceSlug: string; contentDigest: string } | null | undefined;

const releasedFile = z.object({
  version: z.literal(1),
  entries: z.record(z.string().min(1).max(200), z.object({
    contentDigest: z.string().regex(/^[0-9a-f]{64}$/),
    languages: z.array(languageKey).min(1),
  })),
});

/** Loads the digest-bound release allowlist once at startup. A configured file must be valid. */
export function loadReleasedCatalogue(file: string): ReleasedCatalogue {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error('PRACTICE_RELEASED_CATALOGUE_FILE could not be read: ' + file);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('PRACTICE_RELEASED_CATALOGUE_FILE is not valid JSON: ' + file);
  }
  const result = releasedFile.safeParse(parsed);
  if (!result.success) {
    throw new Error('PRACTICE_RELEASED_CATALOGUE_FILE is invalid (' + result.error.issues[0]?.message + '): ' + file);
  }
  return new Map(Object.entries(result.data.entries).map(([slug, entry]) => [
    slug, { contentDigest: entry.contentDigest, languages: new Set<string>(entry.languages) },
  ]));
}

export function executionPolicy(released: ReleasedCatalogue = new Map()) {
  const entry = (catalogue: CatalogueRef) => {
    if (!catalogue) return undefined;
    const item = released.get(catalogue.sourceSlug);
    return item && item.contentDigest === catalogue.contentDigest ? item : undefined;
  };
  return {
    releasedOrOriginal(): Prisma.PracticeProblemContractWhereInput {
      const entries = [...released].filter(([, item]) => item.languages.size > 0)
        .map(([sourceSlug, { contentDigest }]) => ({ sourceSlug, contentDigest }));
      // Prisma ignores an empty OR, which would turn "matches no entry" into "matches any catalogue
      // row". Short-circuit so an empty allowlist admits original problems only.
      if (!entries.length) return { catalogue: { is: null } };
      return {
        OR: [
          { catalogue: { is: null } },
          { catalogue: { is: { OR: entries } } },
        ],
      };
    },
    /** true when this imported problem cannot run at all */
    pending: (catalogue: CatalogueRef) => Boolean(catalogue) && !entry(catalogue),
    /** languages allowed for an imported problem; undefined means "not imported, all languages" */
    languages: (catalogue: CatalogueRef) => catalogue ? [...(entry(catalogue)?.languages ?? [])] : undefined,
    /** languages to show in listings: unreleased or original problems keep all starters */
    listed(catalogue: CatalogueRef, available: string[]) {
      const item = entry(catalogue);
      return item ? available.filter((language) => item.languages.has(language)) : available;
    },
    require(catalogue: CatalogueRef, language: string) {
      if (!catalogue) return;
      const item = entry(catalogue);
      if (!item) throw new AppError(409, 'CATALOGUE_EXECUTION_PENDING',
        'This imported problem is not released for code execution yet.');
      if (!item.languages.has(language)) throw new AppError(400, 'LANGUAGE_UNAVAILABLE',
        'This language is not released for this imported problem yet.');
    },
  };
}

export type ExecutionPolicy = ReturnType<typeof executionPolicy>;
