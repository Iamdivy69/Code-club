import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cx } from './utils';

export interface BreadcrumbItem {
  label: ReactNode;
  to?: string;
}

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  meta?: ReactNode;
  className?: string;
  'data-testid'?: string;
}

/** One header rhythm for every page: breadcrumb (optional), title, subtitle, actions. */
export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumbs,
  meta,
  className,
  'data-testid': testId = 'page-header',
}: PageHeaderProps) {
  return (
    <header className={cx('cc-page-header', className)} data-testid={testId}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav className="cc-breadcrumbs" aria-label="Breadcrumb">
          <ol>
            {breadcrumbs.map((item, index) => (
              <li key={index}>
                {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}>{item.label}</span>}
                {index < breadcrumbs.length - 1 && <ChevronRight size={12} aria-hidden="true" />}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="cc-page-header__row">
        <div className="cc-page-header__heading">
          <h1>{title}</h1>
          {subtitle && <p className="cc-page-header__subtitle">{subtitle}</p>}
          {meta && <div className="cc-page-header__meta">{meta}</div>}
        </div>
        {actions && <div className="cc-page-header__actions">{actions}</div>}
      </div>
    </header>
  );
}
