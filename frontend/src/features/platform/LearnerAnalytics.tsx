import { useState } from 'react';
import { BarChart3, Languages, ListChecks, Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { LearnerAnalytics as Analytics } from '../../../../shared/src/types/practice';
import { ExamProgressSection } from '../exams/ExamProgress';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ProgressBar } from '../../ui/Progress';
import { Skeleton } from '../../ui/Skeleton';
import { Stat } from '../../ui/Stat';
import { CoachingInsights } from './CoachingInsights';
import { slugUrl, useResource } from './resource';
import './learner.css';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const daysLabel = (count: number) => number.format(count) + (count === 1 ? ' day' : ' days');
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SolveVelocity({ weeks }: { weeks: Analytics['weeks'] }) {
  if (!weeks.length) return <section className="learn-card feature-card" aria-labelledby="weekly-title">
    <div className="learn-section-head"><div><h2 id="weekly-title"><BarChart3 size={18} aria-hidden="true" /> Weekly solves</h2><p>No weekly solve data is available yet.</p></div></div>
  </section>;
  const peak = Math.max(1, ...weeks.map((week) => week.solved));
  const total = weeks.reduce((sum, week) => sum + week.solved, 0);
  const label = (week: Analytics['weeks'][number]) => day.format(new Date(week.start)) + ' – ' + day.format(new Date(week.end));
  return <section className="learn-card feature-card" aria-labelledby="weekly-title">
    <div className="learn-section-head">
      <div>
        <h2 id="weekly-title"><BarChart3 size={18} aria-hidden="true" /> Weekly solves</h2>
        <p>{number.format(total)} first solves in the past 8 weeks (IST)</p>
      </div>
      <Badge tone="accent" size="sm">8 weeks</Badge>
    </div>
    <figure className="analytics-figure" aria-hidden="true">
      <div className="analytics-bars" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((week) => <div key={week.start} title={label(week) + ' · ' + week.solved + ' solved'}>
          <span style={{ height: week.solved / peak * 100 + '%' }} />
        </div>)}
      </div>
      <div className="analytics-axis muted"><span>{day.format(new Date(weeks[0]!.start))}</span>
        <span>{day.format(new Date(weeks[weeks.length - 1]!.end))}</span></div>
    </figure>
    <details className="analytics-details">
      <summary>View weekly totals</summary>
      <table className="analytics-table">
        <thead><tr><th scope="col">Week (IST)</th><th scope="col">Problems solved</th></tr></thead>
        <tbody>{weeks.map((week) => <tr key={week.start}><th scope="row">{label(week)}</th><td>{week.solved}</td></tr>)}</tbody>
      </table>
    </details>
  </section>;
}

function TopicRows({ topics }: { topics: Analytics['topics'] }) {
  return <ul className="learner-distribution">{topics.map(({ topic, solved, available, covered }) => <li className="analytics-topic" key={topic}>
    <div className="analytics-topic__row"><strong>{topic}</strong><span>{number.format(solved)} solved</span></div>
    {available > 0 && <>
      <div className="learner-meter" aria-hidden="true"><span style={{ width: covered / available * 100 + '%' }} /></div>
      <p>{number.format(covered)} of {number.format(available)} available problems solved</p>
    </>}
  </li>)}</ul>;
}

function RecentSubmissions({ rows }: { rows: Analytics['recent'] }) {
  const [expanded, setExpanded] = useState(false);
  return <section className="learn-card feature-card" aria-labelledby="recent-title">
    <div className="learn-section-head">
      <div><h2 id="recent-title"><ListChecks size={18} aria-hidden="true" /> Recent submissions</h2><p>Your latest graded runs, newest first.</p></div>
    </div>
    {rows.length === 0
      ? <p className="muted">Your graded submissions will appear here.</p>
      : <ul className="analytics-recent" id="learner-recent-submissions">{rows.slice(0, expanded ? rows.length : 5).map((row) => <li className="analytics-recent__row" key={row.id}>
        <div className="analytics-recent__main">
          {row.slug ? <Link className="learn-link" to={slugUrl(row.slug)}>{row.title}</Link> : <strong>{row.title}</strong>}
          <p>{row.language} · <time dateTime={row.createdAt}>{timestamp.format(new Date(row.createdAt))}</time></p>
        </div>
        <Badge tone={row.verdict === 'Accepted' ? 'success' : 'neutral'} size="sm">{row.verdict}</Badge>
      </li>)}</ul>}
    {rows.length > 5 && <div className="learn-inline"><Button variant="secondary" size="sm" aria-controls="learner-recent-submissions"
      aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
      {expanded ? 'Show fewer submissions' : 'Show ' + (rows.length - 5) + ' more submissions'}
    </Button></div>}
  </section>;
}

export function LearnerAnalytics() {
  const { data, error, reload } = useResource<Analytics>('/practice/study/analytics');
  if (error) return <div className="learn-card" role="alert"><p className="error">{error}</p><Button variant="secondary" onClick={reload}>Try again</Button></div>;
  if (!data) return <div className="learn-card">
    <div aria-hidden="true">
      <Skeleton width="32%" height={24} /><Skeleton width="100%" height={7} /><div className="learn-skeleton-lines"><Skeleton width="100%" height={36} /><Skeleton width="100%" height={36} /></div>
    </div>
    <p className="sr-only" role="status">Loading learner analytics…</p>
  </div>;
  const { progress, submissions, topics, languages, weeks, recent, exams } = data;
  const metrics: Array<[string, string, 'success' | 'accent' | 'danger' | 'warning']> = [
    ['Problems solved', number.format(progress.solved), 'success'],
    ['Graded submissions', number.format(submissions.total), 'accent'],
    ['Acceptance rate', submissions.rate === null ? '—' : number.format(submissions.rate) + '%', 'accent'],
    ['Mean accepted runtime', submissions.averageRuntimeMs === null ? '—' : number.format(submissions.averageRuntimeMs) + ' ms', 'warning'],
    ['Current streak', daysLabel(progress.streak.current), 'danger'],
    ['Best streak', daysLabel(progress.streak.best), 'danger'],
  ];
  return <div className="learn-stack" data-testid="learner-analytics">
    <section className="learn-card" aria-labelledby="analytics-title">
      <div className="learn-section-head">
        <div>
          <h2 id="analytics-title"><Target size={18} aria-hidden="true" /> Learner analytics</h2>
          <p>A read on consistency, accuracy and the topics that need the next session.</p>
        </div>
        <Link className="learn-link" to="/practice/dashboard?tab=profile">Profile settings</Link>
      </div>
      <div className="analytics-level">
        <div className="analytics-level__row">
          <div className="analytics-level__rank"><strong>Level {progress.level}</strong><span>{progress.rank}</span></div>
          <span className="analytics-level__xp">{number.format(progress.xp)} XP</span>
        </div>
        <ProgressBar value={progress.xpCurrent} max={Math.max(progress.xpNeeded, 1)} label={`Level ${progress.level + 1} progress`} />
        <p className="muted">{number.format(progress.xpCurrent)} of {number.format(progress.xpNeeded)} XP toward level {progress.level + 1}</p>
      </div>
      <div className="analytics-strip">
        {metrics.map(([label, value, tone]) => <Stat key={label} label={label} value={value} tone={tone} />)}
      </div>
    </section>
    <CoachingInsights />
    <ExamProgressSection exams={exams} />
    <div className="analytics-split">
      <SolveVelocity weeks={weeks} />
      <section className="learn-card feature-card" aria-labelledby="languages-title">
        <div className="learn-section-head">
          <div><h2 id="languages-title"><Languages size={18} aria-hidden="true" /> Languages used</h2><p>Where your submissions actually run.</p></div>
        </div>
        {languages.length === 0 ? <p className="muted">Submit a solution to see your language usage.</p>
          : <ul className="learner-distribution">{languages.map(({ key, label, submissions: count }) => <li key={key}>
            <div className="feature-row"><strong>{label}</strong><span>{number.format(count)} {count === 1 ? 'submission' : 'submissions'}</span></div>
            <div className="learner-meter" aria-hidden="true"><span style={{ width: count / Math.max(submissions.total, 1) * 100 + '%' }} /></div>
          </li>)}</ul>}
      </section>
    </div>
    <section className="learn-card" aria-labelledby="topics-title">
      <div className="learn-section-head">
        <div><h2 id="topics-title"><Target size={18} aria-hidden="true" /> Topic coverage</h2><p>Solved problems against the published catalogue, by topic.</p></div>
      </div>
      {topics.length === 0 ? <p className="muted">Topic coverage will appear as the catalogue grows.</p> : <TopicRows topics={topics.slice(0, 8)} />}
      {topics.length > 8 && <details className="analytics-details"><summary>More topics</summary>
        <TopicRows topics={topics.slice(8)} />
      </details>}
    </section>
    <RecentSubmissions rows={recent} />
  </div>;
}
