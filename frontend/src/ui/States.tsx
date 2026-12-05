import type { ReactNode } from 'react';
import { AlertTriangle, Compass } from 'lucide-react';
import { Button } from './Button';
import { cx } from './utils';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
  'data-testid'?: string;
}

export function EmptyState({ title, description, icon, action, className, 'data-testid': testId }: EmptyStateProps) {
  return (
    <div className={cx('cc-empty', className)} data-testid={testId}>
      <span className="cc-empty__icon" aria-hidden="true">{icon ?? <Compass size={22} />}</span>
      <div className="cc-empty__copy">
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="cc-empty__action">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  message: ReactNode;
  onRetry?(): void;
  retryLabel?: string;
  className?: string;
  'data-testid'?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
  className,
  'data-testid': testId,
}: ErrorStateProps) {
  return (
    <div className={cx('cc-error-state', className)} role="alert" data-testid={testId}>
      <span className="cc-error-state__icon" aria-hidden="true"><AlertTriangle size={22} /></span>
      <div className="cc-error-state__copy">
        <h3>{title}</h3>
        <p>{message}</p>
      </div>
      {onRetry && <Button variant="secondary" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}
