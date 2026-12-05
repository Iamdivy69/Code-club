import { useState } from 'react';
import { ChevronLeft, ChevronRight, History } from 'lucide-react';
import type { PracticeAuditPage } from '../../../../shared/src/types/practice';
import { Avatar } from '../../ui/Avatar';
import { Badge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState } from '../../ui/States';
import { SectionHeader } from '../admin/controls';
import { useResource } from './resource';

const areaLabels = { catalogue: 'Problem bank', community: 'Community', placement: 'Placement', membership: 'Membership', accounts: 'Accounts' };
const areaTones: Record<string, BadgeTone> = {
  catalogue: 'accent',
  community: 'violet',
  placement: 'orange',
  membership: 'success',
  accounts: 'warning',
};
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const actionLabels: Record<string, string> = {
  ADMIN_UPDATE_USER: 'Account updated',
  ADMIN_CHANGE_ROLE: 'Role changed',
  ADMIN_APPROVE_USER: 'Teacher approved',
  ADMIN_REJECT_USER: 'Teacher rejected',
  ADMIN_DEACTIVATE_USER: 'Account deactivated',
};

function actionLabel(action: string) {
  const known = actionLabels[action];
  if (known) return known;
  const words = action.replace(/^(ADMIN|PRACTICE)_/, '').replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function stateTone(state: string): BadgeTone {
  const value = state.toUpperCase();
  if (value.includes('REJECT') || value.includes('INACTIVE') || value.includes('FAIL')) return 'danger';
  if (value.includes('PENDING') || value.includes('WARN')) return 'warning';
  if (value.includes('APPROV') || value.includes('ACTIVE') || value.includes('PUBLISH')) return 'success';
  return 'neutral';
}

function EventState({ value }: { value: string }) {
  const payload = value.trim();
  if (payload.length > 60 || payload.startsWith('{') || payload.startsWith('[')) {
    return <details className="admin-event__payload">
      <summary>Event details</summary>
      <pre>{payload}</pre>
    </details>;
  }
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(payload)) {
    return <code className="admin-event__state">Ref {payload}</code>;
  }
  return <Badge tone={stateTone(value)} size="sm">{value.toLowerCase()}</Badge>;
}

function EventReason({ value }: { value: string }) {
  const payload = value.trim();
  if (payload.length > 90 || payload.startsWith('{') || payload.startsWith('[')) {
    return <details className="admin-event__payload">
      <summary>Reason details</summary>
      <pre>{payload}</pre>
    </details>;
  }
  return <p className="admin-event__reason">{value}</p>;
}

function EventPage({ area, before, previous, next }: {
  area: string;
  before?: string;
  previous?: () => void;
  next(cursor: string): void;
}) {
  const query = new URLSearchParams();
  if (area) query.set('area', area);
  if (before) query.set('before', before);
  const audit = useResource<PracticeAuditPage>('/practice/admin/audit?' + query.toString());
  return <>
    {audit.error && <p className="error" role="alert">{audit.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={audit.reload}>Retry</button></p>}
    {!audit.data && !audit.error && <div className="admin-timeline admin-timeline--skeleton" role="status">
      {[0, 1, 2].map((item) => <div className="admin-event" key={item}>
        <span className="admin-event__rail" aria-hidden="true"><span className="admin-event__dot" /></span>
        <div className="admin-event__body"><Skeleton width="36%" height={14} /><Skeleton width="64%" height={10} /><Skeleton width="48%" height={10} /></div>
      </div>)}
      <span className="sr-only">Loading audit log…</span>
    </div>}

    {audit.data?.entries.length === 0 && <EmptyState
      icon={<History size={20} />}
      title="No audit entries"
      description={area ? 'Nothing has been recorded in this area yet.' : 'Administrative changes will appear here as they happen.'}
    />}

    {audit.data && audit.data.entries.length > 0 && <ol className="admin-timeline">
      {audit.data.entries.map((entry) => <li className="admin-event" key={entry.id}>
        <span className="admin-event__rail" aria-hidden="true"><span className="admin-event__dot" data-area={entry.area} /></span>
        <article className="admin-event__body">
          <div className="admin-event__head">
            <div className="admin-event__title">
              <h3>{actionLabel(entry.action)}</h3>
              <Badge tone={areaTones[entry.area] ?? 'neutral'} size="sm">{areaLabels[entry.area]}</Badge>
            </div>
            <time dateTime={entry.createdAt}>{timestamp.format(new Date(entry.createdAt))}</time>
          </div>
          <div className="admin-event__target">
            {entry.target.label ?? entry.target.type ?? areaLabels[entry.area]}
            {entry.target.state && <EventState value={entry.target.state} />}
          </div>
          {entry.target.reason && <EventReason value={entry.target.reason} />}
          {!entry.target.label && entry.target.id && <p className="admin-event__id">Target <code>{entry.target.id}</code></p>}
          <div className="admin-event__actor">
            <Avatar name={entry.actor?.name ?? 'Former account'} size="sm" tone="neutral" />
            <div><strong>{entry.actor?.name ?? 'Former account'}</strong><span>{entry.actor?.email ?? 'No longer active'}</span></div>
          </div>
        </article>
      </li>)}
    </ol>}

    {(previous || audit.data?.next) && <nav className="admin-audit__pager" aria-label="Audit log pages">
      {previous && <Button variant="secondary" icon={<ChevronLeft size={15} />} onClick={previous}>Newer entries</Button>}
      {audit.data?.next && <Button variant="secondary" iconRight={<ChevronRight size={15} />} onClick={() => next(audit.data!.next!)}>Older entries</Button>}
    </nav>}
  </>;
}

export function AdminAudit() {
  const [area, setArea] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const before = cursors[cursors.length - 1];
  return <section className="admin-section" data-testid="admin-audit">
    <SectionHeader
      title="Audit log"
      description="Every administrative change is recorded with its actor, target and reason. Newest entries come first."
      meta={<Badge tone="neutral">{area ? areaLabels[area as keyof typeof areaLabels] : 'All areas'}</Badge>}
      actions={<label className="admin-scope">Area
        <select value={area} onChange={(event) => { setArea(event.target.value); setCursors([]); }}>
          <option value="">All areas</option>
          {Object.entries(areaLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </label>}
    />
    <EventPage key={area + ':' + before} area={area} before={before}
      previous={cursors.length ? () => setCursors((rows) => rows.slice(0, -1)) : undefined}
      next={(cursor) => setCursors((rows) => [...rows, cursor])} />
  </section>;
}
