import { Prisma } from '@prisma/client';

/**
 * True when `error` is a unique-constraint violation that involves every named column.
 * Prisma reports the violated columns as `meta.target` (an array, or a constraint name string)
 * on the query engine. With the pg driver adapter it omits `target` and names the constraint in
 * `meta.driverAdapterError.cause.constraint` instead, so both shapes are read here.
 */
export function isUniqueViolation(error: unknown, ...columns: string[]): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false;
  const meta = error.meta as { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: unknown; fields?: unknown } } } } | undefined;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  const named = [meta?.target, constraint?.fields].find(Array.isArray) as unknown[] | undefined;
  if (named) return columns.every((column) => named.includes(column));
  const label = [meta?.target, constraint?.index].find((value) => typeof value === 'string') as string | undefined;
  return label !== undefined && columns.every((column) => label.includes(column));
}
