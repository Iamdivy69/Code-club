import { useState, type FormEvent, type ReactNode } from 'react';
import type { AdminPagination, AdminUniversity, AdminUsers } from '../../../../shared/src/types/practice';
import { errorMessage } from '../../app/api';
import { Button } from '../../ui/Button';
import { Pagination } from '../../ui/Pagination';
import { Skeleton } from '../../ui/Skeleton';
import { ErrorState } from '../../ui/States';
import { cx } from '../../ui/utils';
import { useResource } from '../platform/resource';

export const adminApi = '/practice/admin';

/** One pagination rhythm for the console: record count on the left, pages on the right. */
export function Pages({ pagination, change }: { pagination?: AdminPagination; change(page: number): void }) {
  if (!pagination || pagination.totalPages < 2) return null;
  return (
    <div className="admin-pagination-row">
      <p className="admin-pagination-row__count">
        <strong>{pagination.total}</strong> {pagination.total === 1 ? 'record' : 'records'} · page {pagination.page} of {pagination.totalPages}
      </p>
      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        onPageChange={change}
        ariaLabel="Administration pages"
      />
    </div>
  );
}

export function LoadState({ error, loading, retry, rows = 3 }: {
  error: string;
  loading: boolean;
  retry(): void;
  rows?: number;
}) {
  if (error) return <ErrorState message={error} onRetry={retry} retryLabel="Retry" />;
  if (!loading) return null;
  return (
    <div className="admin-loading" role="status">
      {Array.from({ length: rows }, (_, index) => (
        <div className="admin-loading__row" key={index}>
          <Skeleton width="34%" height={14} radius="sm" />
          <Skeleton width="62%" height={10} radius="sm" />
        </div>
      ))}
      <span className="sr-only">Loading administration data…</span>
    </div>
  );
}

/** Section heading used inside the console. Keeps one h1 (the console title) per page. */
export function SectionHeader({ title, description, meta, actions, testId }: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  testId?: string;
}) {
  return (
    <header className="admin-section__head" data-testid={testId}>
      <div className="admin-section__heading">
        <div className="admin-section__title-row">
          <h2>{title}</h2>
          {meta}
        </div>
        {description && <p className="admin-section__description">{description}</p>}
      </div>
      {actions && <div className="admin-section__actions">{actions}</div>}
    </header>
  );
}

/** A compact readout strip. Deliberately one surface with hairlines, not a card grid. */
export function MetricStrip({ items, label }: {
  items: Array<{ label: ReactNode; value: ReactNode; tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; hint?: ReactNode }>;
  label: string;
}) {
  return (
    <dl className="admin-metrics" aria-label={label}>
      {items.map((item, index) => (
        <div className="admin-metrics__cell" key={index} data-tone={item.tone ?? 'neutral'}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.hint && <span className="admin-metrics__hint">{item.hint}</span>}
        </div>
      ))}
    </dl>
  );
}

/** Admin form: the kit's field rhythm, a real submit button and inline feedback. */
export function AdminForm({ title, description, submit, action, onDone, children, variant = 'primary', testId }: {
  title?: ReactNode;
  description?: ReactNode;
  submit: string;
  action(fields: FormData): Promise<void>;
  onDone?(): void;
  children: ReactNode;
  variant?: 'primary' | 'danger' | 'secondary';
  testId?: string;
}) {
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const fields = new FormData(element);
    setFailed(false);
    setMessage('');
    setBusy(true);
    try {
      await action(fields);
      element.reset();
      onDone?.();
      setMessage('Saved.');
    } catch (reason) {
      setFailed(true);
      setMessage(errorMessage(reason, reason instanceof SyntaxError ? 'Enter valid JSON.' : 'The change could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={cx('cc-card', 'admin-form')} onSubmit={handle} data-testid={testId}>
      {(title || description) && (
        <div className="admin-form__head">
          {title && <h3>{title}</h3>}
          {description && <p>{description}</p>}
        </div>
      )}
      <div className="admin-form__fields">{children}</div>
      <div className="admin-form__foot">
        <Button type="submit" variant={variant} loading={busy}>{submit}</Button>
        {message && <p className={failed ? 'error' : 'muted'} role={failed ? 'alert' : 'status'}>{message}</p>}
      </div>
    </form>
  );
}

export function UniversityOptions({ universities }: { universities?: AdminUniversity[] }) {
  return <><option value="">Choose a university</option>
    {universities?.filter((row) => row.isActive).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
  </>;
}

export function TeacherPicker({ universityId, current }: { universityId?: string; current?: { userId: string; name: string } | null }) {
  const [search, setSearch] = useState('');
  const [teacher, setTeacher] = useState(current?.userId ?? '');
  const query = new URLSearchParams({ role: 'TEACHER', isActive: 'true', approvalStatus: 'APPROVED', search });
  if (universityId) query.set('universityId', universityId);
  const results = useResource<AdminUsers>(adminApi + '/users?' + query);
  const teachers = results.data?.users.filter((user) => user.emailVerified) ?? [];
  return <>
    <label>Find a teacher
      <input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
    </label>
    <label>Primary teacher
      <select name="teacherId" required value={teacher} onChange={(event) => setTeacher(event.target.value)}>
        <option value="">Choose an approved teacher</option>
        {current && !teachers.some((row) => row.userId === current.userId) && <option value={current.userId}>{current.name}</option>}
        {teachers.map((row) => <option key={row.userId} value={row.userId}>{row.name} ({row.email})</option>)}
      </select>
    </label>
    <LoadState error={results.error} loading={!results.data} retry={results.reload} rows={2} />
  </>;
}
