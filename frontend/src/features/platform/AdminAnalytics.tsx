import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PracticeAnalytics, PracticeAnalyticsTrend } from '../../../../shared/src/types/practice';
import { slugUrl, useResource } from './resource';

const base = '/practice/admin/analytics';
const number = new Intl.NumberFormat();
const buckets = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
const percent = (value: number | null) => value === null ? '—' : value + '%';

function Totals({ metrics }: { metrics: Array<[string, number | string]> }) {
  return <dl className="stat-grid">{metrics.map(([label, value]) => <div className="stat-card" key={label}>
    <dt>{label}</dt><dd><strong>{typeof value === 'number' ? number.format(value) : value}</strong></dd>
  </div>)}</dl>;
}

function TrendChart({ title, periods, field }: {
  title: string;
  periods: PracticeAnalyticsTrend['periods'];
  field: 'registrations' | 'submissions';
}) {
  const peak = Math.max(1, ...periods.map((period) => period[field]));
  return <figure className="analytics-figure">
    <figcaption>{title}</figcaption>
    <div className="analytics-bars" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }}>
      {periods.map((period) => <div key={period.start} title={period.label + ' · ' + number.format(period[field])}>
        <span style={{ height: period[field] / peak * 100 + '%' }} />
      </div>)}
    </div>
    <div className="analytics-axis muted" aria-hidden="true">
      <span>{periods[0]?.start.slice(0, 10)}</span><span>{periods[periods.length - 1]?.start.slice(0, 10)}</span>
    </div>
  </figure>;
}

function Trends({ bucket, universityId }: { bucket: PracticeAnalyticsTrend['bucket']; universityId: string }) {
  const query = (universityId ? '&universityId=' + encodeURIComponent(universityId) : '');
  const { data, error } = useResource<PracticeAnalyticsTrend>(base + '/trend?bucket=' + bucket + query);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p role="status">Loading trends…</p>;
  return <>
    <div className="feature-grid">
      <TrendChart title="Account registrations" periods={data.periods} field="registrations" />
      <TrendChart title="Practice submissions" periods={data.periods} field="submissions" />
    </div>
    <details className="analytics-details">
      <summary>View trend data</summary>
      <table className="analytics-table" style={{ tableLayout: 'fixed' }}>
        <thead style={{ fontSize: '.75rem' }}><tr>
          <th scope="col">Period (UTC)</th><th scope="col" aria-label="New accounts">Accounts</th>
          <th scope="col" aria-label="Practice submissions">Attempts</th><th scope="col">Accepted</th>
        </tr></thead>
        <tbody>{[...data.periods].reverse().map((period) => <tr key={period.start}>
          <th scope="row">{period.label}</th>
          <td>{number.format(period.registrations)}</td><td>{number.format(period.submissions)}</td><td>{number.format(period.accepted)}</td>
        </tr>)}</tbody>
      </table>
    </details>
  </>;
}

function ProblemRanks({ title, rows }: { title: string; rows: PracticeAnalytics['problems']['mostSolved'] }) {
  return <section className="feature-card">
    <h2>{title}</h2>
    {rows.length ? <ol className="analytics-ranking">{rows.map((row) => <li key={row.slug}>
      <Link className="inline-link" to={slugUrl(row.slug)}>{row.title}</Link>
      <span className="muted">{number.format(row.acceptedCount)} accepted</span>
    </li>)}</ol> : <p className="muted">No accepted submissions in the published catalogue.</p>}
  </section>;
}

export function AdminAnalytics() {
  const [universityId, setUniversityId] = useState('');
  const [universities, setUniversities] = useState<PracticeAnalytics['scope']['universities']>([]);
  const query = universityId ? '?universityId=' + encodeURIComponent(universityId) : '';
  const { data, error } = useResource<PracticeAnalytics>(base + query);
  const [bucket, setBucket] = useState<PracticeAnalyticsTrend['bucket']>('daily');
  useEffect(() => {
    if (data?.scope.universities.length) setUniversities(data.scope.universities);
  }, [data]);
  const platformWide = Boolean(data?.scope.platform && !data.scope.universityId);
  const overviewMetrics: Array<[string, number | string]> = data ? [
    ['Student accounts', data.accounts.students], ['Active student accounts', data.accounts.activeStudents],
    ['Teacher accounts', data.accounts.teachers], ['Active teacher accounts', data.accounts.activeTeachers],
    ['Classes', data.classes.total], ['Active classes', data.classes.active],
    ['Registered today (UTC)', data.accounts.registrationsToday], ['Published problems', data.practice.published],
    ['Submissions', data.practice.submissions], ['Accepted submissions', data.practice.accepted],
    ['Acceptance rate', percent(data.practice.acceptanceRate)], ['Problems never solved', data.problems.neverSolved],
    ['Teachers awaiting approval', data.approvals.teachers],
    ...(platformWide ? [
      ['Recruiter accounts', data.accounts.recruiters] as [string, number | string],
      ['Active recruiters', data.accounts.activeRecruiters] as [string, number | string],
      ['Placement team members', data.accounts.members] as [string, number | string],
      ['Active placement members', data.accounts.activeMembers] as [string, number | string],
      ['Pending recruiter reviews', data.approvals.recruiters] as [string, number | string],
      ['Pending officer reviews', data.approvals.officers] as [string, number | string],
    ] : []),
  ] : [];
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="feature-card">
      <h2>{data?.scope.universityName ?? 'Analytics overview'}</h2>
      {universities.length > 0 && <label className="analytics-scope">University
        <select value={universityId} onChange={(event) => setUniversityId(event.target.value)}>
          <option value="">All universities</option>
          {universities.map((school) => <option value={school.id} key={school.id}>{school.name}</option>)}
        </select>
      </label>}
      {data ? <p className="muted">{data.scope.universityName
        ? 'This page only includes students, teachers, classes, practice activity, roadmap progress and exams at this university.'
        : 'Platform-wide totals. Choose a university to inspect its scoped analytics.'}</p>
        : !error && <p role="status">Loading analytics…</p>}
      {data && <Totals metrics={overviewMetrics} />}
    </section>
    {data && <>
      <section className="feature-card">
        <h2>Engagement</h2>
        <p className="muted">Counts distinct accounts with at least one Practice submission in each window.</p>
        <Totals metrics={[
          ['Active in the last 7 days', data.engagement.active7Days], ['Active in the last 30 days', data.engagement.active30Days],
          ['Active in the preceding week', data.engagement.previous7Days], ['Active in both weeks', data.engagement.retained],
          ['Weekly retention', percent(data.engagement.retentionPercent)],
        ]} />
      </section>
      <section className="feature-card">
        <h2>Roadmap progress</h2>
        <Totals metrics={[
          ['Roadmap items', data.roadmap.items], ['Students with progress', data.roadmap.students],
          ['Solved', data.roadmap.solved], ['Attempted', data.roadmap.attempted], ['In progress', data.roadmap.inProgress],
          ['Average completion', percent(data.roadmap.completionPercent)],
        ]} />
        {data.roadmap.chapters.length > 0 && <table className="analytics-table">
          <thead><tr><th scope="col">Chapter</th><th scope="col">Items</th><th scope="col">Solved</th></tr></thead>
          <tbody>{data.roadmap.chapters.map((chapter) => <tr key={chapter.id}>
            <th scope="row">{chapter.title}</th><td>{number.format(chapter.items)}</td><td>{number.format(chapter.solved)}</td>
          </tr>)}</tbody>
        </table>}
      </section>
      <section className="feature-card">
        <h2>Exams</h2>
        <p className="muted">Exam scores stay separate from practice and roadmap progress. Only released results are counted.</p>
        <Totals metrics={[
          ['Exams held', data.exams.held], ['Participants', data.exams.participants],
          ['Candidates started', data.exams.taken], ['Released exams', data.exams.released],
          ['Passed', data.exams.passed], ['Failed', data.exams.failed],
          ['Average released score', percent(data.exams.averagePercent)],
        ]} />
        {data.exams.results.length === 0 ? <p className="muted">No released exam results yet.</p>
          : <table className="analytics-table">
            <thead><tr><th scope="col">Exam</th><th scope="col">Released</th><th scope="col">Candidates</th>
              <th scope="col">Passed</th><th scope="col">Failed</th><th scope="col">Average</th></tr></thead>
            <tbody>{data.exams.results.map((row) => <tr key={row.id}>
              <th scope="row">{row.title}</th>
              <td>{row.resultsReleasedAt ? row.resultsReleasedAt.slice(0, 10) : '—'}</td>
              <td>{number.format(row.candidates)}</td><td>{number.format(row.passed)}</td>
              <td>{number.format(row.failed)}</td><td>{percent(row.averagePercent)}</td>
            </tr>)}</tbody>
          </table>}
      </section>
    </>}
    <section className="feature-card feature-form">
      <h2>Trends</h2>
      <div className="inline-controls analytics-intervals" role="group" aria-label="Trend intervals">{Object.entries(buckets).map(([key, label]) =>
        <button className="button" type="button" key={key} aria-pressed={bucket === key}
          onClick={() => setBucket(key as PracticeAnalyticsTrend['bucket'])}>{label}</button>)}</div>
      <Trends key={bucket + universityId} bucket={bucket} universityId={universityId} />
    </section>
    {data && <>
      <div className="feature-grid">
        <ProblemRanks title="Most solved problems" rows={data.problems.mostSolved} />
        <ProblemRanks title="Least solved problems" rows={data.problems.leastSolved} />
      </div>
      <section className="feature-card">
        <h2>Languages</h2>
        {data.languages.length ? <table className="analytics-table">
          <thead><tr><th scope="col">Language</th><th scope="col">Submissions</th><th scope="col">Accepted</th></tr></thead>
          <tbody>{data.languages.map((row) => <tr key={row.language}>
            <th scope="row">{row.language}</th><td>{number.format(row.submissions)}</td><td>{number.format(row.accepted)}</td>
          </tr>)}</tbody>
        </table> : <p className="muted">No submissions yet.</p>}
      </section>
    </>}
  </>;
}
