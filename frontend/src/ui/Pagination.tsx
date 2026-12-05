import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx } from './utils';

export interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange(page: number): void;
  ariaLabel?: string;
  siblings?: number;
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

type PageToken = number | 'gap-start' | 'gap-end';

function pageTokens(page: number, total: number, siblings: number): PageToken[] {
  const window = siblings * 2 + 5;
  if (total <= window) return Array.from({ length: total }, (_, index) => index + 1);
  const left = Math.max(2, page - siblings);
  const right = Math.min(total - 1, page + siblings);
  const result: PageToken[] = [1];
  if (left > 2) result.push('gap-start');
  for (let value = left; value <= right; value += 1) result.push(value);
  if (right < total - 1) result.push('gap-end');
  result.push(total);
  return result;
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  ariaLabel = 'Pagination',
  siblings = 1,
  disabled = false,
  className,
  'data-testid': testId,
}: PaginationProps) {
  const total = Math.max(1, Math.floor(totalPages));
  const current = Math.min(Math.max(1, Math.floor(page)), total);
  if (total <= 1) return null;
  const go = (next: number) => {
    if (disabled) return;
    const target = Math.min(total, Math.max(1, next));
    if (target !== current) onPageChange(target);
  };
  return (
    <nav className={cx('cc-pagination', className)} aria-label={ariaLabel} data-testid={testId}>
      <button
        type="button"
        className="cc-pagination__step"
        onClick={() => go(current - 1)}
        disabled={disabled || current === 1}
        aria-label="Previous page"
      >
        <ChevronLeft size={16} aria-hidden="true" />
        <span className="cc-pagination__step-label">Previous</span>
      </button>
      <ol className="cc-pagination__pages">
        {pageTokens(current, total, siblings).map((token) => (
          typeof token === 'number'
            ? (
              <li key={token}>
                <button
                  type="button"
                  className={cx('cc-pagination__page', token === current && 'cc-pagination__page--current')}
                  aria-label={`Page ${token}`}
                  aria-current={token === current ? 'page' : undefined}
                  disabled={disabled}
                  onClick={() => go(token)}
                >
                  {token}
                </button>
              </li>
            )
            : <li key={token} className="cc-pagination__gap" aria-hidden="true">…</li>
        ))}
      </ol>
      <button
        type="button"
        className="cc-pagination__step"
        onClick={() => go(current + 1)}
        disabled={disabled || current === total}
        aria-label="Next page"
      >
        <span className="cc-pagination__step-label">Next</span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}
