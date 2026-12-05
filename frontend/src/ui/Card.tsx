import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './utils';

export type CardTone = 'surface' | 'panel' | 'flat';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  padding?: CardPadding;
  interactive?: boolean;
}

export function Card({ tone = 'surface', padding = 'md', interactive = false, className, children, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={cx('cc-card', `cc-card--${tone}`, `cc-card--pad-${padding}`, interactive && 'cc-card--interactive', className)}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx('cc-card__header', className)}>
      <div className="cc-card__heading">
        <h2>{title}</h2>
        {description && <p className="cc-card__description">{description}</p>}
      </div>
      {actions && <div className="cc-card__actions">{actions}</div>}
    </div>
  );
}

export function CardFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('cc-card__footer', className)}>{children}</div>;
}
