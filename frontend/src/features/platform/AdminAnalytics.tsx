import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, BarChart3, Building2, ClipboardCheck } from 'lucide-react';
import type { PracticeAnalytics, PracticeAnalyticsTrend } from '../../../../shared/src/types/practice';
import { Badge } from '../../ui/Badge';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState } from '../../ui/States';
import { LoadState, MetricStrip, SectionHeader } from '../admin/controls';
import { slugUrl, useResource } from './resource';

const base = '/practice/admin/analytics';
const number = new Intl.NumberFormat();
const buckets = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
const percent = (value: number | null) => value === null ? '—' : value + '%';
const generated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function percentOf(value: number, total: number) {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

function Panel({ title, description, actions, children, className }: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return <section className={'cc-card admin-panel ' + (className ?? '')}>
    <div className="admin-panel__head">
      <div>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="admin-panel__actions">{actions}</div>}
    </div>
    {children}
  </section>;
}

function TrendChart({ title, periods, field, tone = 'accent' }: {
  title: string;
  periods: PracticeAnalyticsTrend['periods'];
  field: 'registrations' | 'submissions';
  tone?: 'accent' | 'violet';
}) {
  const gradient = 'admin-trend-' + useId().replace(/[^a-zA-Z0-9_-]+/g, '');
  const width = 720;
  const height = 210;
  const padX = 12;
  const padTop = 14;
  const padBottom = 24;
  const baseY = height - padBottom;
  const values = periods.map((period) => period[field]);
  const peak = Math.max(1, ...values);
  const span = Math.max(1, periods.length - 1);
  const points = values.map((value, index) => [
    periods.length === 1 ? width / 2 : padX + (index / span) * (width - padX * 2),
    padTop + (1 - value / peak) * (baseY - padTop),
  ] as const);
  const line = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = points.length ? `${line} L ${points[points.length - 1][0].toFixed(1)} ${baseY} L ${points[0][0].toFixed(1)} ${baseY} Z` : '';
  const total = values.reduce((sum, value) => sum + value, 0);
  const monthLabel = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  return <figure className={'admin-chart' + (tone === 'violet' ? ' admin-chart--violet' : '')}>
    <figcaption className="admin-chart__head">
      <div><h4>{title}</h4><p>{number.format(total)} in this window</p></div>
      <span className="admin-chart__peak">Peak <strong>{number.format(peak)}</strong></span>
    </figcaption>
    <div className="admin-chart__canvas">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title + ': ' + number.format(total) + ' total, peak ' + number.format(peak)}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={tone === 'violet' ? 'var(--violet)' : 'var(--accent)'} stopOpacity=".28" />
            <stop offset="100%" stopColor={tone === 'violet' ? 'var(--violet)' : 'var(--accent)'} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((step) => <line key={step} className="admin-chart__grid" x1={padX} x2={width - padX} y1={baseY - (baseY - padTop) * step} y2={baseY - (baseY - padTop) * step} />)}
        <line className="admin-chart__base" x1={padX} x2={width - padX} y1={baseY} y2={baseY} />
        {area && <path className="admin-chart__area" d={area} fill={`url(#${gradient})`} />}
        {points.length > 1 && <path className="admin-chart__line" d={line} />}
        {points.map(([x, y], index) => <circle className="admin-chart__dot" key={periods[index]?.start ?? index} cx={x} cy={y} r={periods.length > 24 ? 2 : 3}>
          <title>{periods[index]?.label}: {number.format(values[index])}</title>
        </circle>)}
      </svg>
      <div className="admin-chart__axis" aria-hidden="true">
        <span>{periods.length ? monthLabel(periods[0].start) : '—'}</span>
        <span>{periods.length ? monthLabel(periods[periods.length - 1].start) : '—'}</span>
      </div>
    </div>
  </figure>;
}

function Trends({ bucket, universityId }: { bucket: PracticeAnalyticsTrend['bucket']; universityId: string }) {
  const query = universityId ? '&universityId=' + encodeURIComponent(universityId) : '';
  const { data, error, reload } = useResource<PracticeAnalyticsTrend>(base + '/trend?bucket=' + bucket + query);
  if (error) return <LoadState error={error} loading={false} retry={reload} />;
  if (!data) return <div className="admin-chart-grid" role="status">
    {[0, 1].map((index) => <div className="admin-chart admin-chart--skeleton" key={index}><Skeleton width="40%" height={14} /><Skeleton width="100%" height={150} radius="md" /></div>)}
    <span className="sr-only">Loading trends…</span>
  </div>;
  return <>
    <div className="admin-chart-grid">
      <TrendChart title="Account registrations" periods={data.periods} field="registrations" />
      <TrendChart title="Practice submissions" periods={data.periods} field="submissions" tone="violet" />
    </div>
    <details className="admin-fold admin-trend-data">
      <summary>View trend data</summary>
      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Trend data">
        <table className="cc-table admin-compact-table">
          <caption>Trend data by {bucket} period</caption>
          <thead><tr>
            <th scope="col">Period (UTC)</th><th scope="col">Accounts</th><th scope="col">Attempts</th><th scope="col">Accepted</th>
          </tr></thead>
          <tbody>{[...data.periods].reverse().map((period) => <tr key={period.start}>
            <th scope="row">{period.label}</th>
            <td className="admin-number">{number.format(period.registrations)}</td>
            <td className="admin-number">{number.format(period.submissions)}</td>
            <td className="admin-number">{number.format(period.accepted)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}

function ProblemRanks({ title, rows, tone }: { title: string; rows: PracticeAnalytics['problems']['mostSolved']; tone?: 'accent' | 'warning' }) {
  const peak = Math.max(1, ...rows.map((row) => row.acceptedCount));
  return <Panel title={title} description="Ranked by accepted submissions." actions={<Badge tone="neutral" size="sm">{rows.length}</Badge>}>
    {rows.length === 0 ? <EmptyState icon={<BarChart3 size={20} />} title="No accepted submissions yet" description="Problem rankings appear once solutions are accepted." />
      : <ol className="admin-rank">
        {rows.map((row, index) => <li className="admin-rank__row" key={row.slug}>
          <span className="admin-rank__place">{String(index + 1).padStart(2, '0')}</span>
          <div className="admin-rank__body">
            <div className="admin-rank__line">
              <Link to={slugUrl(row.slug)}>{row.title}</Link>
              <span>{number.format(row.acceptedCount)} accepted</span>
            </div>
            <span className="admin-rank__track" aria-hidden="true"><span data-tone={tone ?? 'accent'} style={{ width: (row.acceptedCount > 0 ? Math.max(2, (row.acceptedCount / peak) * 100) : 0) + '%' }} /></span>
          </div>
        </li>)}
      </ol>}
  </Panel>;
}

function LanguagePanel({ rows }: { rows: PracticeAnalytics['languages'] }) {
  const peak = Math.max(1, ...rows.map((row) => row.submissions));
  return <Panel title="Languages" description="Submission mix across supported languages." actions={<Badge tone="neutral" size="sm">{rows.length}</Badge>}>
    {rows.length === 0 ? <EmptyState icon={<Activity size={20} />} title="No submissions yet" description="Language usage appears after the first run or submission." />
      : <div className="admin-language-list">
        {rows.map((row) => <div className="admin-language" key={row.language}>
          <span className="admin-language__name">{row.language}</span>
          <span className="admin-language__track" aria-hidden="true"><span style={{ width: (row.submissions > 0 ? Math.max(2, (row.submissions / peak) * 100) : 0) + '%' }} /></span>
          <span className="admin-language__count">{number.format(row.submissions)}</span>
          <span className="admin-language__accepted">{number.format(row.accepted)} accepted · {percentOf(row.accepted, row.submissions)}%</span>
        </div>)}
      </div>}
  </Panel>;
}

function AnalyticsSkeleton() {
  return <div className="admin-analytics" role="status">
    <div className="cc-card admin-panel admin-panel--skeleton">
      <Skeleton width="26%" height={16} /><Skeleton width="100%" height={72} radius="md" />
    </div>
    <div className="admin-chart-grid">
      {[0, 1].map((index) => <div className="cc-card admin-chart admin-chart--skeleton" key={index}><Skeleton width="40%" height={14} /><Skeleton width="100%" height={150} radius="md" /></div>)}
    </div>
    <span className="sr-only">Loading analytics…</span>
  </div>;
}

export function AdminAnalytics() {
  const [universityId, setUniversityId] = useState('');
  const [universities, setUniversities] = useState<PracticeAnalytics['scope']['universities']>([]);
  const query = universityId ? '?universityId=' + encodeURIComponent(universityId) : '';
  const { data, error, reload } = useResource<PracticeAnalytics>(base + query);
  const [bucket, setBucket] = useState<PracticeAnalyticsTrend['bucket']>('daily');
  useEffect(() => {
    if (data?.scope.universities.length) setUniversities(data.scope.universities);
  }, [data]);
  const platformWide = Boolean(data?.scope.platform && !data.scope.universityId);

  const chapterColumns = useMemo<DataColumn<PracticeAnalytics['roadmap']['chapters'][number]>[]>(() => [
    { key: 'title', header: 'Chapter', render: (chapter) => <span className="admin-chapter-name">{chapter.title}</span> },
    { key: 'items', header: 'Items', align: 'end', render: (chapter) => <span className="admin-number">{number.format(chapter.items)}</span> },
    { key: 'solved', header: 'Solved', align: 'end', render: (chapter) => <span className="admin-number">{number.format(chapter.solved)}</span> },
    {
      key: 'completion',
      header: 'Completion',
      // solved is one row per student per solved problem; items is the chapter's problem count.
      render: (chapter) => {
        const possible = chapter.items * (data?.roadmap.students ?? 0);
        const percent = possible ? Math.min(100, chapter.solved / possible * 100) : 0;
        return <span className="admin-mini-progress"><span className="admin-mini-progress__track"><span style={{ width: percent + '%' }} /></span><span>{Math.round(percent)}%</span></span>;
      },
    },
  ], [data?.roadmap.students]);

  const examColumns = useMemo<DataColumn<PracticeAnalytics['exams']['results'][number]>[]>(() => [
    { key: 'title', header: 'Exam', render: (row) => <span className="admin-chapter-name">{row.title}</span> },
    { key: 'releasedAt', header: 'Released', render: (row) => <span className="admin-number">{row.resultsReleasedAt ? row.resultsReleasedAt.slice(0, 10) : '—'}</span> },
    { key: 'candidates', header: 'Candidates', align: 'end', render: (row) => <span className="admin-number">{number.format(row.candidates)}</span> },
    { key: 'passed', header: 'Passed', align: 'end', render: (row) => <span className="admin-number admin-number--success">{number.format(row.passed)}</span> },
    { key: 'failed', header: 'Failed', align: 'end', render: (row) => <span className={row.failed ? 'admin-number admin-number--danger' : 'admin-number'}>{number.format(row.failed)}</span> },
    { key: 'average', header: 'Average', align: 'end', render: (row) => <span className="admin-number">{percent(row.averagePercent)}</span> },
  ], []);

  return <section className="admin-section admin-analytics" data-testid="admin-analytics">
    <SectionHeader
      title={data?.scope.universityName ?? 'Analytics overview'}
      description={data ? (platformWide
        ? 'Platform-wide totals. Choose a university to inspect its scoped analytics.'
        : 'This page only includes students, teachers, classes, practice activity, roadmap progress and exams at this university.') : 'Accounts, practice activity, roadmap progress and exams in one place.'}
      meta={data && <><Badge tone={platformWide ? 'accent' : 'info'}>{platformWide ? 'Platform-wide' : 'University scope'}</Badge><span className="admin-note">Updated {generated.format(new Date(data.generatedAt))}</span></>}
      actions={universities.length > 0
        ? <label className="admin-scope">University
          <select value={universityId} onChange={(event) => setUniversityId(event.target.value)}>
            <option value="">All universities</option>
            {universities.map((school) => <option value={school.id} key={school.id}>{school.name}</option>)}
          </select>
        </label>
        : undefined}
      testId="analytics-header"
    />

    {error && !data && <LoadState error={error} loading={false} retry={reload} />}
    {!data && !error && <AnalyticsSkeleton />}

    {data && <>
      {error && <p className="error" role="alert">{error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={reload}>Retry</button></p>}

      <div className="admin-analytics__columns">
        <Panel title="Accounts" description="Students and teachers, with the active share." className="admin-panel--emphasis">
          <MetricStrip label="Account totals" items={[
            { label: 'Students', value: number.format(data.accounts.students), tone: 'accent' },
            { label: 'Active students', value: number.format(data.accounts.activeStudents), tone: 'success' },
            { label: 'Teachers', value: number.format(data.accounts.teachers), tone: 'accent' },
            { label: 'Active teachers', value: number.format(data.accounts.activeTeachers), tone: 'success' },
            { label: 'Registered today (UTC)', value: number.format(data.accounts.registrationsToday) },
          ]} />
        </Panel>
        <Panel title="Practice" description="Catalogue size and submission outcomes.">
          <MetricStrip label="Practice totals" items={[
            { label: 'Published problems', value: number.format(data.practice.published) },
            { label: 'Submissions', value: number.format(data.practice.submissions) },
            { label: 'Accepted', value: number.format(data.practice.accepted), tone: 'success' },
            { label: 'Acceptance rate', value: percent(data.practice.acceptanceRate), tone: 'accent' },
            { label: 'Never solved', value: number.format(data.problems.neverSolved), tone: 'warning' },
          ]} />
        </Panel>
      </div>

      <div className="admin-analytics__columns">
        <Panel title="Teaching operations" description="Classes and the approval queue.">
          <MetricStrip label="Operations totals" items={[
            { label: 'Classes', value: number.format(data.classes.total) },
            { label: 'Active classes', value: number.format(data.classes.active), tone: 'success' },
            { label: 'Teachers awaiting approval', value: number.format(data.approvals.teachers), tone: data.approvals.teachers ? 'warning' : 'neutral' },
          ]} />
        </Panel>
        <Panel title="Engagement" description="Distinct accounts with at least one practice submission in each window.">
          <MetricStrip label="Engagement totals" items={[
            { label: 'Active in 7 days', value: number.format(data.engagement.active7Days), tone: 'accent' },
            { label: 'Active in 30 days', value: number.format(data.engagement.active30Days) },
            { label: 'Previous week', value: number.format(data.engagement.previous7Days) },
            { label: 'Retained in both weeks', value: number.format(data.engagement.retained), tone: 'success' },
            { label: 'Weekly retention', value: percent(data.engagement.retentionPercent), tone: 'accent' },
          ]} />
        </Panel>
      </div>

      {platformWide && <Panel title="Placement and community" description="Platform-only accounts and reviews, shown in addition to university-scoped numbers.">
        <MetricStrip label="Placement totals" items={[
          { label: 'Recruiters', value: number.format(data.accounts.recruiters) },
          { label: 'Active recruiters', value: number.format(data.accounts.activeRecruiters), tone: 'success' },
          { label: 'Placement team', value: number.format(data.accounts.members) },
          { label: 'Active placement members', value: number.format(data.accounts.activeMembers), tone: 'success' },
          { label: 'Pending recruiter reviews', value: number.format(data.approvals.recruiters), tone: data.approvals.recruiters ? 'warning' : 'neutral' },
          { label: 'Pending officer reviews', value: number.format(data.approvals.officers), tone: data.approvals.officers ? 'warning' : 'neutral' },
        ]} />
      </Panel>}

      <Panel
        title="Trends"
        description="Registrations and practice activity over time. Counts are UTC buckets."
        actions={<div className="admin-segmented" role="group" aria-label="Trend intervals">
          {Object.entries(buckets).map(([key, label]) => <button key={key} type="button" aria-pressed={bucket === key}
            onClick={() => setBucket(key as PracticeAnalyticsTrend['bucket'])}>{label}</button>)}
        </div>}
        className="admin-panel--trends"
      >
        <Trends key={bucket + ':' + universityId} bucket={bucket} universityId={universityId} />
      </Panel>

      <Panel title="Roadmap progress" description="Chapter completion across students in scope." actions={<Badge tone="neutral" size="sm">{data.roadmap.chapters.length} {data.roadmap.chapters.length === 1 ? 'chapter' : 'chapters'}</Badge>}>
        <MetricStrip label="Roadmap totals" items={[
          { label: 'Roadmap items', value: number.format(data.roadmap.items) },
          { label: 'Students with progress', value: number.format(data.roadmap.students), tone: 'accent' },
          { label: 'Solved', value: number.format(data.roadmap.solved), tone: 'success' },
          { label: 'Attempted', value: number.format(data.roadmap.attempted) },
          { label: 'In progress', value: number.format(data.roadmap.inProgress) },
          { label: 'Average completion', value: percent(data.roadmap.completionPercent), tone: 'accent' },
        ]} />
        {data.roadmap.chapters.length > 0 && <DataTable
          rows={data.roadmap.chapters}
          columns={chapterColumns}
          rowKey={(chapter) => chapter.id}
          rowHeader="title"
          caption="Roadmap chapter progress"
          stickyHeader={false}
          data-testid="roadmap-chapters-table"
        />}
      </Panel>

      <Panel
        title="Exams"
        description="Only released results are counted. Exam scores stay separate from practice and roadmap progress."
        actions={<Badge tone="neutral" size="sm">{data.exams.released} released</Badge>}
      >
        <MetricStrip label="Exam totals" items={[
          { label: 'Exams held', value: number.format(data.exams.held) },
          { label: 'Participants', value: number.format(data.exams.participants) },
          { label: 'Candidates started', value: number.format(data.exams.taken) },
          { label: 'Released exams', value: number.format(data.exams.released) },
          { label: 'Passed', value: number.format(data.exams.passed), tone: 'success' },
          { label: 'Failed', value: number.format(data.exams.failed), tone: 'danger' },
          { label: 'Average score', value: percent(data.exams.averagePercent), tone: 'accent' },
        ]} />
        {data.exams.results.length === 0
          ? <EmptyState icon={<ClipboardCheck size={20} />} title="No released exam results yet" description="Results appear here after a teacher releases them." />
          : <DataTable
            rows={data.exams.results}
            columns={examColumns}
            rowKey={(row) => row.id}
            rowHeader="title"
            caption="Released exam results"
            stickyHeader={false}
            data-testid="exam-results-table"
          />}
      </Panel>

      <div className="admin-analytics__columns admin-analytics__columns--ranks">
        <ProblemRanks title="Most solved problems" rows={data.problems.mostSolved} />
        <ProblemRanks title="Least solved problems" rows={data.problems.leastSolved} tone="warning" />
      </div>

      <LanguagePanel rows={data.languages} />

      <div className="admin-analytics__foot">
        <Building2 size={15} aria-hidden="true" />
        <span>Scope: {data.scope.universityName ?? 'All universities'}. Figures are generated on request and never cached.</span>
      </div>
    </>}
  </section>;
}
