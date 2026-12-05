import type { ReactNode } from 'react';
import { cx } from './utils';

export type StatTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  className?: string;
  'data-testid'?: string;
}

/** A single number with its label. Deliberately not a card: borders are shared. */
export function Stat({ label, value, hint, icon, tone = 'neutral', className, 'data-testid': testId }: StatProps) {
  return (
    <div className={cx('cc-stat', `cc-stat--${tone}`, className)} data-testid={testId}>
      <div className="cc-stat__top">
        <span className="cc-stat__label">{label}</span>
        {icon && <span className="cc-stat__icon" aria-hidden="true">{icon}</span>}
      </div>
      <strong className="cc-stat__value">{value}</strong>
      {hint && <span className="cc-stat__hint">{hint}</span>}
    </div>
  );
}
