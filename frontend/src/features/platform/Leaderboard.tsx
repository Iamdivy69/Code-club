import { useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, GraduationCap, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { LeaderboardPage, LeaderboardRow } from '../../../../shared/src/types/practice';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { useResource } from './resource';
import './learner.css';

type Scope = 'global' | 'college';
const pageSize = 20;

function difficultyBar(row: LeaderboardRow) {
  const total = row.easy + row.medium + row.hard;
  if (!total) return null;
  return <div className="lb-diffbar" aria-hidden="true">
    {row.easy > 0 && <i className="is-easy" style={{ width: `${row.easy / total * 100}%` }} />}
    {row.medium > 0 && <i className="is-medium" style={{ width: `${row.medium / total * 100}%` }} />}
    {row.hard > 0 && <i className="is-hard" style={{ width: `${row.hard / total * 100}%` }} />}
  </div>;
}

function Podium({ rows }: { rows: LeaderboardRow[] }) {
  if (rows.length < 3) return null;
  const order = [rows[1]!, rows[0]!, rows[2]!];
  return <div className="lb-podium" aria-hidden="true">
    {order.map((row, index) => <article key={row.handle} className={'lb-podium__card' + (index === 1 ? ' lb-podium__card--first' : '')}>
      <span className="lb-podium__rank">{row.rank}</span>
      <Avatar name={row.handle} size="sm" tone={index === 1 ? 'accent' : 'neutral'} />
      <span className="lb-podium__name">{row.handle}</span>
      <span className="lb-podium__solved">{row.solved} solved</span>
      <span className="lb-podium__meta">Level {row.level}{row.college ? ' · ' + row.college : ''}</span>
    </article>)}
  </div>;
}

function Rankings({ scope, page, handle, movePage }: {
  scope: Scope; page: number; handle?: string; movePage(page: number): void;
}) {
  const path = '/practice/study/leaderboard/' + (scope === 'college' ? scope : 'global?page=' + page);
  const { data, error, reload } = useResource<LeaderboardPage>(path);
  const title = scope === 'global' ? 'Global rankings' : 'College rankings';
  const totalPages = data ? Math.max(1, Math.ceil(Math.min(data.total, data.capped ? (scope === 'global' ? 500 : 100) : data.total) / (data.limit || pageSize))) : 1;

  if (error) return <ErrorState title="Rankings could not load" message={error} onRetry={reload} />;
  if (!data) return <section className="learn-card" role="status" aria-label={title}>
    <div className="learn-section-head"><div><h2>{title}</h2><p>Loading ranked profiles…</p></div></div>
    <div className="learn-skeleton-lines" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} width="100%" height={34} />)}
    </div>
  </section>;

  return <>
    <section className="learn-card" aria-labelledby="rankings-title">
      <div className="learn-section-head">
        <div>
          <h2 id="rankings-title">{data.college ?? title}</h2>
          <p>{data.total} ranked {data.total === 1 ? 'profile' : 'profiles'} · streak and XP come from verified practice activity.</p>
        </div>
        <span className="lb-pager__note">{scope === 'global' ? 'All colleges' : 'Your college'}</span>
      </div>
      {data.rows.length === 0
        ? <EmptyState
          title="No public profiles yet"
          description={scope === 'college' ? 'Publish your practice profile to start this college board.' : 'Publish your practice profile to enter the global ranking.'}
          icon={<Trophy size={20} />}
          action={<Link className="cc-btn cc-btn--secondary" to="/practice/dashboard?tab=profile">Open profile settings</Link>}
        />
        : <>
          {page === 1 && <Podium rows={data.rows.slice(0, 3)} />}
          <div className="cc-table-wrap lb-table">
            <table className="cc-table" aria-label={title}>
              <caption className="sr-only">{title}</caption>
              <thead><tr>
                <th scope="col" style={{ width: 66 }}>Rank</th>
                <th scope="col">Player</th>
                <th scope="col">Solved</th>
                <th scope="col">Streak</th>
                <th scope="col" style={{ textAlign: 'end' }}>XP</th>
              </tr></thead>
              <tbody>{data.rows.map((row) => {
                const self = Boolean(handle) && handle === row.handle;
                return <tr key={row.handle} className={self ? 'leaderboard-self' : undefined}>
                  <td><span className={'lb-rank' + (row.rank <= 3 ? ' lb-rank--top' : '')}>{row.rank}</span></td>
                  <th scope="row">
                    <div className="lb-player">
                      <Link className="lb-player__link" to={'/practice/p/' + row.handle}>{row.handle}</Link>
                      <small>Level {row.level}{scope === 'global' && row.college ? ' · ' + row.college : ''}<span className="lb-player__mobile-extra"> · {row.xp} XP · {row.streak} d</span></small>
                      {self && <span className="lb-player__you">You</span>}
                    </div>
                  </th>
                  <td>
                    <div className="lb-solved">
                      <strong>{row.solved}</strong>
                      <small>{row.easy}<span aria-hidden="true"> E · </span><span className="sr-only"> easy, </span>{row.medium}<span aria-hidden="true"> M · </span><span className="sr-only"> medium, </span>{row.hard}<span aria-hidden="true"> H</span><span className="sr-only"> hard</span></small>
                      {difficultyBar(row)}
                    </div>
                  </td>
                  <td><span className="lb-streak">{row.streak} d</span></td>
                  <td style={{ textAlign: 'end' }}><span className="lb-xp">{row.xp}</span></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {data.capped && <p className="lb-pager__note">Showing the top {scope === 'global' ? 500 : 100} ranked profiles.</p>}
          {(data.hasNext || page > 1) && <nav className="lb-pager" aria-label="Leaderboard pages">
            <Button variant="secondary" size="sm" icon={<ArrowLeft size={15} />} disabled={page === 1} onClick={() => movePage(page - 1)}>Previous</Button>
            <span className="lb-pager__note" aria-live="polite">Page {page} of {totalPages}</span>
            <Button variant="secondary" size="sm" iconRight={<ArrowRight size={15} />} disabled={!data.hasNext} onClick={() => movePage(page + 1)}>Next</Button>
          </nav>}
        </>}
    </section>
  </>;
}

export function Leaderboard() {
  const { data } = useResource<{ profile: { handle: string } | null }>('/practice/study/profile');
  const [scope, setScope] = useState<Scope>('global');
  const [page, setPage] = useState(1);
  function open(next: Scope) {
    setScope(next);
    setPage(1);
  }

  return <>
    <nav className="learn-tabs" aria-label="Leaderboard scope" data-testid="leaderboard-tabs">
      <button type="button" aria-pressed={scope === 'global'} onClick={() => open('global')}><Globe size={16} aria-hidden="true" /> Global</button>
      <button type="button" aria-pressed={scope === 'college'} onClick={() => open('college')}><GraduationCap size={17} aria-hidden="true" /> My college</button>
    </nav>
    <Rankings key={scope + '/' + page} scope={scope} page={page} handle={data?.profile?.handle} movePage={setPage} />
  </>;
}

export function LeaderboardView() {
  return <main className="learn-page" data-testid="leaderboard-page">
    <PageHeader
      title="Leaderboard"
      subtitle="Global and college rankings built from verified practice solves. Only public profiles appear."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Leaderboard' }]}
      actions={<Link className="cc-btn cc-btn--secondary" to="/practice/dashboard?tab=profile">Profile settings</Link>}
    />
    <Leaderboard />
  </main>;
}
