import { useMemo, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cx } from './utils';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface DataColumn<T> {
  key: string;
  header: ReactNode;
  render(row: T, index: number): ReactNode;
  sortable?: boolean;
  sortValue?(row: T): string | number | null | undefined;
  align?: 'start' | 'center' | 'end';
  width?: string;
  className?: string;
  headerClassName?: string;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey(row: T): string;
  /** Optional column key to render as a row header (`th scope="row"`). */
  rowHeader?: string;
  caption: string;
  loading?: boolean;
  loadingRows?: number;
  empty?: ReactNode;
  stickyHeader?: boolean;
  sort?: SortState | null;
  defaultSort?: SortState | null;
  onSortChange?(sort: SortState | null): void;
  rowProps?(row: T, index: number): HTMLAttributes<HTMLTableRowElement> & { [key: `data-${string}`]: string | undefined };
  className?: string;
  'data-testid'?: string;
}

function compareValues(a: string | number | null | undefined, b: string | number | null | undefined): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Semantic table: sortable headers expose aria-sort, the header is sticky,
 * rows are hover-highlighted but never zebra-striped, and loading uses skeleton
 * rows so the column rhythm does not jump.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowHeader,
  caption,
  loading = false,
  loadingRows = 6,
  empty,
  stickyHeader = true,
  sort,
  defaultSort = null,
  onSortChange,
  rowProps,
  className,
  'data-testid': testId,
}: DataTableProps<T>) {
  const [internalSort, setInternalSort] = useState<SortState | null>(defaultSort);
  const current = sort === undefined ? internalSort : sort;

  const sortedRows = useMemo(() => {
    if (!current) return rows;
    const column = columns.find((item) => item.key === current.key);
    if (!column) return rows;
    const direction = current.direction === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = column.sortValue ? column.sortValue(a) : (a as Record<string, unknown>)[column.key] as string | number | null | undefined;
      const bv = column.sortValue ? column.sortValue(b) : (b as Record<string, unknown>)[column.key] as string | number | null | undefined;
      return compareValues(av, bv) * direction;
    });
  }, [rows, columns, current]);

  function toggle(column: DataColumn<T>) {
    if (!column.sortable) return;
    const next: SortState = current?.key === column.key
      ? { key: column.key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key: column.key, direction: 'asc' };
    if (sort === undefined) setInternalSort(next);
    onSortChange?.(next);
  }

  function ariaSort(column: DataColumn<T>): 'ascending' | 'descending' | 'none' | undefined {
    if (!column.sortable) return undefined;
    if (current?.key !== column.key) return 'none';
    return current.direction === 'asc' ? 'ascending' : 'descending';
  }

  return (
    <div className={cx('cc-table-wrap', stickyHeader && 'cc-table-wrap--sticky', className)} data-testid={testId} tabIndex={0} role="region" aria-label={caption}>
      <table className="cc-table" aria-busy={loading || undefined}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const sorted = current?.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  style={column.width ? { width: column.width } : undefined}
                  className={cx(
                    column.align && `cc-table__cell--${column.align}`,
                    column.headerClassName,
                  )}
                  aria-sort={ariaSort(column)}
                >
                  {column.sortable ? (
                    <button
                      type="button"
                      className={cx('cc-table__sort', sorted && 'cc-table__sort--active')}
                      onClick={() => toggle(column)}
                    >
                      <span>{column.header}</span>
                      {sorted
                        ? current?.direction === 'asc'
                          ? <ArrowUp size={13} aria-hidden="true" />
                          : <ArrowDown size={13} aria-hidden="true" />
                        : <ArrowUpDown size={13} aria-hidden="true" className="cc-table__sort-idle" />}
                    </button>
                  ) : column.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: loadingRows }, (_, row) => (
              <tr key={`skeleton-${row}`} className="cc-table__row cc-table__row--skeleton">
                {columns.map((column) => (
                  <td key={column.key} className={cx(column.align && `cc-table__cell--${column.align}`, column.className)}>
                    <span className="cc-skeleton cc-skeleton--inline" aria-hidden="true" />
                  </td>
                ))}
              </tr>
            ))
            : sortedRows.map((row, index) => {
              const props = rowProps?.(row, index);
              return (
                <tr key={rowKey(row)} {...props} className={cx('cc-table__row', props?.className)}>
                  {columns.map((column) => column.key === rowHeader
                    ? <th
                      key={column.key}
                      scope="row"
                      className={cx(column.align && `cc-table__cell--${column.align}`, column.className)}
                    >
                      {column.render(row, index)}
                    </th>
                    : <td
                      key={column.key}
                      className={cx(column.align && `cc-table__cell--${column.align}`, column.className)}
                    >
                    {column.render(row, index)}
                  </td>)}
                </tr>
              );
            })}
          {!loading && sortedRows.length === 0 && (
            <tr className="cc-table__row cc-table__row--empty">
              <td colSpan={columns.length}>{empty ?? <span className="muted">Nothing to show yet.</span>}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
