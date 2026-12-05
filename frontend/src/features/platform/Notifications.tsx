import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import type { NotificationPage } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { useResource } from './resource';
import './learner.css';

const inbox = '/practice/notifications';
const updated = 'practice-notifications-updated';
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

async function markRead(id?: string) {
  await api.post(inbox + (id ? '/' + id + '/read' : '/read-all'));
  window.dispatchEvent(new Event(updated));
}

export function NotificationLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    function load() {
      if (document.visibilityState === 'hidden') return;
      request?.abort();
      const active = new AbortController();
      request = active;
      api.get<{ count: number }>(inbox + '/unread-count', { signal: active.signal })
        .then(({ data }) => { if (!active.signal.aborted) setCount(data.count); }).catch(() => {});
    }
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener(updated, load);
    document.addEventListener('visibilitychange', load);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener(updated, load);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const label = count ? count + (count === 1 ? ' unread notification' : ' unread notifications') : 'Notifications';
  return <NavLink to={inbox} className={className} aria-label={label} title={label}>
    <span className="notification-link">{compact ? <Bell size={19} /> : 'Notifications'}
      {count > 0 && <span className="notification-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </span>
  </NavLink>;
}

function InboxPage({ unread, cursors, setCursors }: { unread: boolean; cursors: string[]; setCursors(cursors: string[]): void }) {
  const before = cursors[cursors.length - 1];
  const feed = useResource<NotificationPage>(inbox + '?unread=' + unread + (before ? '&before=' + before : ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    window.addEventListener(updated, feed.reload);
    return () => window.removeEventListener(updated, feed.reload);
  }, [feed.reload]);

  async function read(id?: string) {
    setBusy(true);
    setError('');
    try { await markRead(id); }
    catch (reason) { setError(errorMessage(reason, 'Could not update notifications.')); }
    finally { setBusy(false); }
  }

  const unreadCount = feed.data?.notifications.filter((notice) => notice.readAt === null).length ?? 0;

  return <section className="learn-card" aria-label="Inbox" data-testid="notification-inbox">
    <div className="learn-section-head">
      <div>
        <h2><Inbox size={18} aria-hidden="true" /> Inbox</h2>
        <p>{feed.data ? `${unreadCount} unread in this view · updates arrive automatically.` : 'Updates about reviews, results and invites.'}</p>
      </div>
      <Button variant="secondary" size="sm" icon={<CheckCheck size={15} />} onClick={() => void read()} disabled={busy}>Mark all as read</Button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {feed.error && <ErrorState title="Notifications could not load" message={feed.error} onRetry={feed.reload} />}
    {!feed.data && !feed.error && <div className="learn-skeleton-lines" role="status" aria-label="Loading notifications">
      {[0, 1, 2].map((row) => <Skeleton key={row} width="100%" height={64} />)}
      <span className="sr-only">Loading notifications…</span>
    </div>}
    {feed.data?.notifications.length === 0 && <EmptyState
      title={unread ? 'You’re all caught up.' : 'You have no notifications here yet.'}
      description={unread ? 'New reviews, results and replies will appear here.' : 'Notifications about your practice activity will appear here.'}
      icon={<Bell size={20} />}
    />}
    {feed.data && feed.data.notifications.length > 0 && <div className="ntf-list">
      {feed.data.notifications.map((notice) => {
        const isUnread = notice.readAt === null;
        return <article className={'ntf-entry notification-entry' + (isUnread ? ' ntf-entry--unread' : '')} key={notice.id}>
          <span className="ntf-entry__icon" aria-hidden="true"><Bell size={16} /></span>
          <div className="ntf-entry__body">
            <div className="ntf-entry__top">
              <h3>{notice.title}</h3>
              {isUnread && <Badge tone="accent" size="sm">Unread</Badge>}
              <time className="ntf-entry__time" dateTime={notice.createdAt}>{timestamp.format(new Date(notice.createdAt))}</time>
            </div>
            <p>{notice.message}</p>
            <div className="ntf-entry__actions">
              <Link className="learn-link ntf-entry__open" to={notice.link} onClick={() => {
                if (isUnread) void markRead(notice.id).catch(() => {});
              }}>Open</Link>
              {isUnread && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void read(notice.id)}>Mark as read</Button>}
            </div>
          </div>
        </article>;
      })}
    </div>}
    {(cursors.length > 0 || feed.data?.next) && <div className="lb-pager">
      <Button variant="secondary" size="sm" disabled={cursors.length === 0} onClick={() => setCursors(cursors.slice(0, -1))}>Newer</Button>
      {feed.data?.next && <Button variant="secondary" size="sm" onClick={() => setCursors([...cursors, feed.data!.next!])}>Older</Button>}
    </div>}
  </section>;
}

export function Notifications() {
  const [unread, setUnread] = useState(false);
  const [cursors, setCursors] = useState<string[]>([]);
  function filter(next: boolean) { setUnread(next); setCursors([]); }
  return <main className="learn-page" data-testid="notifications-page">
    <PageHeader
      title="Notifications"
      subtitle="Review decisions, exam results, invites and replies in one place."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Notifications' }]}
    />
    <nav className="learn-tabs" aria-label="Inbox filter">
      <button type="button" aria-pressed={!unread} onClick={() => filter(false)}>All</button>
      <button type="button" aria-pressed={unread} onClick={() => filter(true)}>Unread</button>
    </nav>
    <InboxPage key={String(unread) + ':' + cursors.length} unread={unread} cursors={cursors} setCursors={setCursors} />
  </main>;
}
