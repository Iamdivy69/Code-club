import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ChevronRight, ClipboardCheck, Download, FileWarning, Radio, RefreshCw, ShieldAlert, Timer, UserPlus,
} from 'lucide-react';
import type { ExamDashboard, ExamRoster, ExamStaffCandidate, ExamStaffDetail, ExamStaffResults } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Avatar } from '../../ui/Avatar';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressBar } from '../../ui/Progress';
import {
  clockLabel, dateLabel, ExamBack, ExamError, ExamStatus, markLabel, staffRoot, useExamResource, useServerClock,
} from './common';
import { cx } from '../../ui/utils';

function candidateUrl(base: string, id: string) { return base + '/candidates/' + id; }

/* The results table already carries its year in the exam header; a shorter
   submitted stamp keeps the Status badge visible next to the pinned action. */
const submittedFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function DecisionBadge({ decision }: { decision: 'PASS' | 'FAIL' | null }) {
  return decision
    ? <Badge tone={decision === 'PASS' ? 'success' : 'danger'}>{decision}</Badge>
    : <span className="muted">—</span>;
}

function RegradeList({ data, base, refresh }: { data: ExamDashboard; base: string; refresh(): void }) {
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  if (!data.failedAttempts.length) return null;
  async function regrade(id: string) {
    setPending(id);
    setError('');
    try { await api.post(base + '/attempts/' + id + '/regrade', {}); refresh(); }
    catch (reason) { setError(errorMessage(reason, 'Could not queue the re-grade.')); }
    finally { setPending(''); }
  }
  return <section className="exam-panel exam-regrade">
    <div className="exam-panel__head">
      <div><h2><FileWarning size={18} aria-hidden="true" /> Grading failed</h2>
        <p className="muted">These attempts failed permanently. They never block results release; re-grade them when the runner is available.</p></div>
    </div>
    <ul className="exam-regrade-list">{data.failedAttempts.map((attempt) => <li key={attempt.id}>
      <div><strong>{data.candidates.find((row) => row.id === attempt.userId)?.name ?? 'Candidate'}</strong>
        <span className="muted">{data.problems.find((row) => row.id === attempt.problemId)?.title ?? 'Problem'}</span></div>
      <Button size="sm" icon={<RefreshCw size={14} />} disabled={Boolean(pending)} onClick={() => void regrade(attempt.id)}>
        {pending === attempt.id ? 'Queueing…' : 'Re-grade'}
      </Button>
    </li>)}</ul>
    <ExamError message={error} />
  </section>;
}

function AddCandidate({ base, refresh }: { base: string; refresh(): void }) {
  const roster = useExamResource<ExamRoster>(base + '/roster');
  const [studentId, setStudent] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const available = roster.data?.students.filter((row) => !row.enrolled) ?? [];
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setMessage('');
    try {
      await api.post(base + '/candidates', { studentId, extensionMinutes: Number(form.get('minutes')), reason });
      setStudent('');
      setReason('');
      setMessage('Candidate added.');
      roster.refresh();
      refresh();
    } catch (issue) { setError(errorMessage(issue, 'Could not add the candidate.')); }
    finally { setPending(false); }
  }
  return <details className="exam-panel exam-fold">
    <summary><span><UserPlus size={17} aria-hidden="true" /> Add a candidate after check-in closed</span><span className="exam-fold__count">{available.length} eligible</span></summary>
    <p className="muted">Automatic enrolment stops at the late-join cut-off. Adding a student here is audited and grants the extension below.</p>
    <form className="exam-actions exam-extend" onSubmit={add}>
      <label className="exam-field">Student<select required value={studentId} onChange={(event) => setStudent(event.target.value)}>
        <option value="">Choose a student</option>
        {available.map((row) => <option key={row.id} value={row.id}>{row.name}{row.registerNumber ? ' (' + row.registerNumber + ')' : ''}</option>)}
      </select></label>
      <label className="exam-field">Extension (minutes)<input name="minutes" required type="number" min={0} max={720} defaultValue={10} /></label>
      <label className="exam-field">Reason<input required maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <Button type="submit" disabled={pending || !studentId || !reason.trim()} loading={pending}>{pending ? 'Adding…' : 'Add candidate'}</Button>
    </form>
    <p className="muted">{available.length} eligible {available.length === 1 ? 'student is' : 'students are'} not enrolled.</p>
    <ExamError message={error || roster.error} />{message && <p role="status">{message}</p>}
  </details>;
}

function ExamActions({ data, base, refresh }: { data: ExamDashboard; base: string; refresh(): void }) {
  const [candidateId, setCandidate] = useState('');
  const [minutes, setMinutes] = useState(10);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const confirmation = useRef<HTMLDialogElement>(null);
  const live = data.exam.status === 'SCHEDULED' || data.exam.status === 'LIVE';
  async function act(path: string, body: object, success: string) {
    setPending(true);
    setError('');
    setMessage('');
    try {
      await api.post(base + '/' + path, body);
      setMessage(success);
      refresh();
    } catch (reason) { setError(errorMessage(reason, 'Could not update the exam.')); }
    finally { setPending(false); }
  }
  function extend(event: FormEvent) {
    event.preventDefault();
    void act('extend', { minutes, ...(candidateId && { candidateId }) }, 'Time extended.');
  }
  return <>
    <div className="exam-actionbar">
      <div className="exam-actionbar__primary">
        {data.canManage && data.exam.status === 'DRAFT' && <>
          <Link className="cc-btn cc-btn--secondary" to={base + '/edit'}>Edit draft</Link>
          <Button variant="primary" disabled={pending} onClick={() => void act('schedule', {}, 'Exam scheduled.')}>Schedule exam</Button>
        </>}
        {data.exam.status !== 'DRAFT' && <Link className="cc-btn cc-btn--secondary" to={base + '/results'}>Results</Link>}
        {live && data.canManage && <Button variant="danger" disabled={pending} onClick={() => confirmation.current?.showModal()}>End exam early</Button>}
      </div>
      {live && <details className="exam-actionbar__extend">
        <summary><Timer size={15} aria-hidden="true" /> Extend time</summary>
        <form className="exam-actions exam-extend" onSubmit={extend}>
          <label className="exam-field">Extend time for<select value={candidateId} onChange={(event) => setCandidate(event.target.value)}>
            <option value="">All eligible candidates</option>
            {data.candidates.filter(({ status }) => status === 'NOT_STARTED' || status === 'IN_PROGRESS').map((row) =>
              <option key={row.id} value={row.id}>{row.name}{row.registerNumber ? ' (' + row.registerNumber + ')' : ''}</option>)}
          </select></label>
          <label className="exam-field">Additional minutes<input required type="number" min={1} max={120} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} /></label>
          <Button type="submit" disabled={pending}>Extend time</Button>
        </form>
      </details>}
    </div>
    <ExamError message={error} />{message && <p role="status">{message}</p>}
    <dialog ref={confirmation} className="cc-dialog exam-dialog" aria-labelledby="end-exam-title">
      <div className="cc-dialog__surface">
        <header className="cc-dialog__header"><div className="cc-dialog__heading">
          <h2 id="end-exam-title">End this exam now?</h2>
          <p className="cc-dialog__description">Check-in closes and active candidates run out of time immediately.</p>
        </div></header>
        <div className="cc-dialog__body"><p>Final submissions already in flight can still finish within the submit grace. You can release results once grading settles.</p></div>
        <form method="dialog" className="cc-dialog__footer">
          <button className="cc-btn cc-btn--secondary" autoFocus>Keep open</button>
          <button className="cc-btn cc-btn--danger" onClick={() => void act('end', {}, 'Exam ending. Waiting for final submissions.')}>End exam</button>
        </form>
      </div>
    </dialog>
  </>;
}

function CandidateName({ row, base }: { row: ExamStaffCandidate; base: string }) {
  return <span className="exam-candidate">
    <Avatar name={row.name} size="sm" tone="accent" />
    <span className="exam-candidate__copy">
      <Link className="exam-candidate__name" to={candidateUrl(base, row.id)}>{row.name}</Link>
      {row.registerNumber && <small className="muted">{row.registerNumber}</small>}
    </span>
  </span>;
}

function MetricStrip({ data }: { data: ExamDashboard }) {
  const metrics: Array<[string, number, 'neutral' | 'accent' | 'success' | 'warning' | 'danger']> = [
    ['Enrolled', data.counts.enrolled, 'neutral'],
    ['Joined', data.counts.joined, 'neutral'],
    ['Started', data.counts.started, data.counts.started ? 'accent' : 'neutral'],
    ['Submitted', data.counts.submitted, data.counts.submitted ? 'success' : 'neutral'],
    ['Grading', data.counts.pendingGrading, data.counts.pendingGrading ? 'warning' : 'neutral'],
    ['Grading failed', data.counts.failedGrading, data.counts.failedGrading ? 'danger' : 'neutral'],
    ['Unreviewed', data.counts.unreviewed, data.counts.unreviewed ? 'warning' : 'neutral'],
  ];
  return <dl className="exam-metrics">
    {metrics.map(([label, count, tone]) => <div key={label} data-tone={tone}>
      <dt>{label}</dt>
      <dd>{count}</dd>
    </div>)}
  </dl>;
}

export function LiveExam() {
  const { examId } = useParams();
  const base = staffRoot + '/' + examId;
  const { data, error, refresh } = useExamResource<ExamDashboard>(base + '/live', 5_000);
  const now = useServerClock(data?.serverNow);
  const columns = useMemo<DataColumn<ExamStaffCandidate>[]>(() => data ? [
    { key: 'candidate', header: 'Candidate', render: (row) => <CandidateName row={row} base={base} /> },
    { key: 'class', header: 'Class', render: (row) => <span className="exam-classes">{row.classNames.join(', ') || '—'}</span> },
    { key: 'status', header: 'Status', render: (row) => <ExamStatus status={row.status} /> },
    { key: 'time', header: 'Time left', render: (row) => <span className="exam-mono">{row.status === 'IN_PROGRESS' && row.deadline ? clockLabel(row.deadline, now) : '—'}</span> },
    { key: 'progress', header: 'Progress', render: (row) => <span className="exam-progress-cell">
      <span>{row.problemsSolved} / {data.problems.length}</span>
      <ProgressBar value={row.problemsSolved} max={Math.max(data.problems.length, 1)} label={`${row.name} progress`} />
    </span> },
    { key: 'score', header: 'Score', align: 'end', render: (row) => <span className="exam-mono">{markLabel(row.score)}</span> },
    { key: 'events', header: 'Integrity', render: (row) => <span className="exam-events-cell">
      <span className="exam-mono">{row.eventCount}</span>
      {row.flagged && <Badge tone="warning" size="sm" icon={<ShieldAlert size={11} aria-hidden="true" />}>Flagged</Badge>}
    </span> },
  ] : [], [base, data, now]);
  return <main className="exam-page exam-dashboard-page">
    <ExamBack />
    <PageHeader
      title={data?.exam.title ?? 'Exam dashboard'}
      subtitle={data ? `${dateLabel(data.exam.startsAt)} · ${data.exam.durationMinutes} ${data.exam.durationMinutes === 1 ? 'minute' : 'minutes'} per candidate · ${data.problems.length} ${data.problems.length === 1 ? 'problem' : 'problems'}` : undefined}
      meta={data && <ExamStatus status={data.exam.status} />}
    />
    <ExamError message={error} />
    {!data && !error && <p role="status">Loading exam dashboard...</p>}
    {data && <>
      {!data.canManage && <p className="exam-note">You are running this exam for your class. Content and schedule are managed by its creator.</p>}
      <ExamActions data={data} base={base} refresh={refresh} />
      {data.exam.status === 'DRAFT' ? <section className="exam-panel">
        <div className="exam-panel__head"><div><h2>Problems in this draft</h2><p className="muted">Schedule the exam when the draft is ready for candidates.</p></div></div>
        <ol className="exam-review-problems">{data.problems.map((problem) => <li key={problem.id}><span>{problem.title}</span><strong>{markLabel(problem.marks)} marks</strong></li>)}</ol>
      </section> : <>
        <MetricStrip data={data} />
        <section className="exam-panel exam-live-panel">
          <div className="exam-live-panel__head">
            <div><h2><Radio size={18} aria-hidden="true" /> Candidates</h2>
              <p className="muted">Live status, progress and integrity events refresh every five seconds.</p></div>
            {data.exam.status === 'LIVE' && <Badge tone="accent" dot>Live now</Badge>}
          </div>
          <DataTable
            rows={data.candidates}
            columns={columns}
            rowKey={(row) => row.id}
            rowHeader="candidate"
            caption={'Candidates in ' + data.exam.title}
            empty={<span className="muted">No candidates are enrolled yet.</span>}
            data-testid="exam-candidates"
          />
        </section>
        {(data.exam.status === 'SCHEDULED' || data.exam.status === 'LIVE') && <AddCandidate base={base} refresh={refresh} />}
        <RegradeList data={data} base={base} refresh={refresh} />
      </>}
    </>}
  </main>;
}

export function StaffExamResults() {
  const { examId } = useParams();
  const base = staffRoot + '/' + examId;
  const { data, error, refresh } = useExamResource<ExamStaffResults>(base + '/results', 5_000);
  const [pending, setPending] = useState(false);
  const [actionError, setError] = useState('');
  const unreviewed = data?.candidates.filter((row) => !row.reviewed && (row.status === 'SUBMITTED' || row.status === 'AUTO_SUBMITTED')) ?? [];
  const columns = useMemo<DataColumn<ExamStaffCandidate>[]>(() => data ? [
    { key: 'candidate', header: 'Candidate', render: (row) => <CandidateName row={row} base={base} /> },
    { key: 'class', header: 'Class', render: (row) => <span className="exam-classes">{row.classNames.join(', ') || '—'}</span> },
    ...data.problems.map((problem) => ({
      key: 'mark-' + problem.id,
      header: <span className="exam-th-problem">{problem.title}<small>{markLabel(problem.marks)} marks</small></span>,
      align: 'end' as const,
      render: (row: ExamStaffCandidate) => {
        const mark = data.marks[row.id]?.find((entry) => entry.problemId === problem.id);
        if (!mark) return <span className="muted">—</span>;
        return <span className="exam-mark-pair" title={mark.verdict ?? 'No submission'}>
          <span className="sr-only">Suggested </span><span className="muted">{markLabel(mark.awarded)}</span>
          <span className="exam-mark-pair__arrow" aria-hidden="true">/</span>
          <span className="sr-only"> final </span><strong>{markLabel(mark.finalAwarded)}</strong>
        </span>;
      },
    })),
    { key: 'total', header: 'Total', align: 'end', render: (row) => <span className="exam-mark-pair">
      <span className="sr-only">Suggested total </span><span className="muted">{markLabel(row.score)}</span><span className="exam-mark-pair__arrow" aria-hidden="true">/</span><span className="sr-only"> final total </span><strong>{markLabel(row.finalScore)}</strong>
    </span> },
    { key: 'decision', header: 'Decision', render: (row) => <DecisionBadge decision={row.decision} /> },
    { key: 'reviewed', header: 'Reviewed', render: (row) => row.reviewed ? <span className="accepted">Yes</span> : <Badge tone="warning" size="sm">No</Badge> },
    { key: 'events', header: 'Integrity', align: 'end', render: (row) => <span className="exam-mono">{row.eventCount}</span> },
    { key: 'submitted', header: 'Submitted', render: (row) => <span className="exam-mono exam-nowrap">{row.submittedAt ? submittedFormat.format(new Date(row.submittedAt)) : '—'}</span> },
    { key: 'status', header: 'Status', render: (row) => <ExamStatus status={row.status} /> },
    { key: 'review', header: <span className="sr-only">Actions</span>, render: (row) => <Link className="cc-btn cc-btn--ghost cc-btn--sm" aria-label={'Review ' + row.name} to={candidateUrl(base, row.id)}>Review</Link> },
  ] : [], [base, data]);
  async function run(action: 'export' | 'release') {
    setPending(true);
    setError('');
    try {
      if (action === 'export') {
        const response = await api.get<Blob>(base + '/results.csv', { responseType: 'blob' });
        const url = URL.createObjectURL(response.data);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'exam-' + examId + '.csv';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      } else {
        await api.post(base + '/release', { release: data?.exam.status !== 'RESULTS_RELEASED' });
        refresh();
      }
    } catch (reason) { setError(errorMessage(reason, 'Could not ' + (action === 'export' ? 'download the CSV.' : 'update results release.'))); }
    finally { setPending(false); }
  }
  const released = data?.exam.status === 'RESULTS_RELEASED';
  return <main className="exam-page exam-results-page">
    <ExamBack to={base}>Exam dashboard</ExamBack>
    <PageHeader
      title={data ? data.exam.title + ' results' : 'Exam results'}
      subtitle={data ? `${data.candidates.length} candidates · ${data.problems.length} ${data.problems.length === 1 ? 'problem' : 'problems'} · suggested and final marks side by side` : undefined}
      meta={data && <ExamStatus status={data.exam.status} />}
      actions={<>
        <Button variant="secondary" icon={<Download size={16} />} disabled={pending || !data} onClick={() => void run('export')}>Download CSV</Button>
        {data && data.canManage && ['ENDED', 'RESULTS_RELEASED'].includes(data.exam.status) && <Button variant="primary" disabled={pending || Boolean(data.counts.pendingGrading)} loading={pending} onClick={() => void run('release')}>
          {released ? 'Unrelease results' : 'Release results'}
        </Button>}
      </>}
    />
    <ExamError message={error || actionError} />
    {data && <>
      {data.counts.pendingGrading > 0 && <div className="exam-banner exam-banner--info" role="status">
        <RefreshCw size={18} aria-hidden="true" /><span>{data.counts.pendingGrading} {data.counts.pendingGrading === 1 ? 'submission is' : 'submissions are'} still grading. Release becomes available once the queue settles.</span>
      </div>}
      {data.counts.failedGrading > 0 && <div className="exam-banner exam-banner--warning" role="status">
        <AlertTriangle size={18} aria-hidden="true" /><span>{data.counts.failedGrading} attempts could not be graded. Re-grade them below; they do not block release.</span>
      </div>}
      {unreviewed.length > 0 && <div className="exam-banner exam-banner--warning" role="status">
        <ClipboardCheck size={18} aria-hidden="true" />
        <span><strong>{unreviewed.length} {unreviewed.length === 1 ? 'candidate is' : 'candidates are'} unreviewed.</strong>{' '}
          Release will publish the suggested score for {unreviewed.map((row) => row.name).join(', ')}.</span>
      </div>}
      <section className="exam-panel exam-results-panel">
        <div className="exam-results-legend">
          <span><i className="is-suggested" aria-hidden="true" /> Suggested</span>
          <span><i className="is-final" aria-hidden="true" /> Final</span>
          <span className="muted">Problem columns show suggested / final marks.</span>
        </div>
        <DataTable
          rows={data.candidates}
          columns={columns}
          rowKey={(row) => row.id}
          rowHeader="candidate"
          caption={data.exam.title + ' results'}
          empty={<span className="muted">No candidates are enrolled in this exam.</span>}
          data-testid="exam-results"
          className="exam-results-table"
        />
      </section>
      <RegradeList data={data} base={base} refresh={refresh} />
    </>}
    {!data && !error && <p role="status">Loading results...</p>}
  </main>;
}

const eventLabels = { FULLSCREEN_EXIT: 'Exited fullscreen', TAB_HIDDEN: 'Left exam tab', FOCUS_LOST: 'Window lost focus',
  PASTE: 'Pasted', COPY: 'Copied', RECONNECT: 'Reconnected', DEVTOOLS_SUSPECT: 'Possible developer tools activity' };

function GradeForm({ data, target, refresh }: { data: ExamStaffDetail; target: string; refresh(): void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(data.problems.map((problem) => {
    const mark = data.marks.find((row) => row.problemId === problem.id);
    return [problem.id, mark?.finalMarks === null || mark?.finalMarks === undefined ? '' : String(mark.finalMarks)];
  })));
  const [decision, setDecision] = useState(data.candidate.decision ?? '');
  const [comment, setComment] = useState(data.candidate.comment ?? '');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      await api.put(target + '/grades', {
        marks: data.problems.map((problem) => ({ problemId: problem.id,
          marks: values[problem.id]?.trim() ? Number(values[problem.id]) : null })),
        decision: decision || null, comment,
      });
      setMessage('Final marks saved.');
      refresh();
    } catch (reason) { setError(errorMessage(reason, 'Could not save the final marks.')); }
    finally { setPending(false); }
  }
  const suggested = data.marks.reduce((sum, mark) => sum + mark.suggested, 0);
  return <section className="exam-panel exam-grade">
    <div className="exam-panel__head">
      <div><h2>Final marks</h2>
        <p className="muted">The automatic score is only a suggestion. Leave a problem blank to publish its suggested score.
          {data.candidate.reviewedAt && ' Last reviewed ' + dateLabel(data.candidate.reviewedAt) + '.'}</p></div>
      <Badge tone="neutral">{markLabel(suggested)} suggested</Badge>
    </div>
    <form className="exam-grade-form" onSubmit={save}>
      <div className="cc-table-wrap"><table className="cc-table exam-grade-table">
        <caption className="sr-only">Final marks by problem</caption>
        <thead><tr><th scope="col">Problem</th><th scope="col">Verdict</th><th scope="col">Hidden tests</th><th scope="col">Suggested</th><th scope="col">Final marks</th></tr></thead>
        <tbody>{data.problems.map((problem) => {
          const mark = data.marks.find((row) => row.problemId === problem.id);
          return <tr key={problem.id}>
            <th scope="row">{problem.title}<span className="muted"> of {problem.marks}</span></th>
            <td>{mark?.verdict ?? <span className="muted">No submission</span>}</td>
            <td>{mark?.hiddenTotal ? `${mark.hiddenPassed ?? 0} / ${mark.hiddenTotal}` : '—'}</td>
            <td className="exam-mono">{markLabel(mark?.suggested ?? 0)}</td>
            <td><input aria-label={'Final marks for ' + problem.title} type="number" min={0} max={problem.marks} step="0.01"
              value={values[problem.id] ?? ''} placeholder="Suggested" onChange={(event) => setValues((rows) => ({ ...rows, [problem.id]: event.target.value }))} /></td>
          </tr>;
        })}</tbody>
      </table></div>
      <div className="exam-grade-fields">
        <label className="exam-field">Decision<select value={decision} onChange={(event) => setDecision(event.target.value)}>
          <option value="">No decision</option><option value="PASS">PASS</option><option value="FAIL">FAIL</option>
        </select></label>
        <label className="exam-field">Comment<textarea rows={4} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)}
          placeholder="Optional note shown to the candidate with the released result." /></label>
      </div>
      <div className="exam-grade-actions">
        <Button type="submit" variant="primary" disabled={pending} loading={pending}>{pending ? 'Saving…' : 'Save final marks'}</Button>
        <ExamError message={error} />{message && <p role="status">{message}</p>}
      </div>
    </form>
  </section>;
}

export function StaffCandidate() {
  const { examId, candidateId } = useParams();
  const base = staffRoot + '/' + examId;
  const target = candidateUrl(base, candidateId!);
  const [page, setPage] = useState(0);
  const { data, error, refresh } = useExamResource<ExamStaffDetail>(target + '?offset=' + page * 50, 0, true);
  const [reason, setReason] = useState('');
  const [actionError, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function changeStatus(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await api.post(target + '/status', { disqualified: data?.candidate.status !== 'DISQUALIFIED', reason });
      setReason('');
      refresh();
    } catch (issue) { setError(errorMessage(issue, 'Could not update the candidate.')); }
    finally { setPending(false); }
  }
  return <main className="exam-page exam-candidate-page">
    <ExamBack to={base}>Exam dashboard</ExamBack>
    <ExamError message={error || actionError} />
    {data && <>
      <PageHeader
        title={data.candidate.name}
        subtitle={[data.candidate.registerNumber, data.candidate.classNames.join(', ')].filter(Boolean).join(' · ')}
        meta={<><ExamStatus status={data.candidate.status} />
          <Badge tone="neutral">{markLabel(data.candidate.finalScore)} final marks</Badge>
          <DecisionBadge decision={data.candidate.decision} /></>}
      />
      <section className="exam-panel exam-status-action">
        <div><h2>Candidate status</h2><p className="muted">Disqualifying a candidate is audited. Results can still be reviewed later.</p></div>
        <form className="exam-actions exam-extend" onSubmit={changeStatus}>
          <label className="exam-field">Reason<input required maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Shown in the audit log" /></label>
          <Button type="submit" variant={data.candidate.status === 'DISQUALIFIED' ? 'secondary' : 'danger'} disabled={pending || !reason.trim()}>
            {data.candidate.status === 'DISQUALIFIED' ? 'Reinstate candidate' : 'Disqualify candidate'}
          </Button>
        </form>
      </section>
      <GradeForm key={data.candidate.id} data={data} target={target} refresh={refresh} />
      <section className="exam-panel">
        <div className="exam-panel__head"><div><h2>Submissions</h2><p className="muted">Latest graded submissions, with hidden test counts.</p></div>
          <Badge tone="neutral">{data.submissions.length} shown</Badge></div>
        {data.submissions.length === 0 && <p className="muted">No graded submissions.</p>}
        <div className="exam-submission-list">{data.submissions.map((submission) => <details key={submission.id} className="exam-submission">
          <summary>
            <span className="exam-submission__title"><ChevronRight className="exam-submission__chevron" size={14} aria-hidden="true" />
              <span><strong>{data.problems.find((row) => row.id === submission.problemId)?.title}</strong>
                <small>{submission.language} · {submission.hiddenTotal === null
                  ? 'hidden tests not recorded'
                  : `hidden tests ${submission.hiddenPassed ?? 0} / ${submission.hiddenTotal}`}</small></span></span>
            <span className="exam-submission__side"><Badge tone={/^accepted$/i.test(submission.verdict) ? 'success' : 'neutral'}>{submission.verdict}</Badge>
              <time>{dateLabel(submission.createdAt)}</time></span>
          </summary>
          <pre>{submission.code}</pre>
        </details>)}</div>
        {(page > 0 || data.hasMore) && <div className="exam-pagination">
          <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous submissions</Button>
          <Button size="sm" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>More submissions</Button>
        </div>}
      </section>
      <section className="exam-panel">
        <div className="exam-panel__head"><div><h2>Integrity events ({data.events.length})</h2><p className="muted">Recorded by the candidate's browser during the attempt.</p></div></div>
        {data.events.length === 0 && <p className="muted">No integrity events recorded.</p>}
        {data.events.length > 0 && <ol className="exam-event-timeline">{data.events.map((event) => <li key={event.id}>
          <span className={cx('exam-event-timeline__dot', event.type === 'RECONNECT' && 'is-ok')} aria-hidden="true" />
          <div><time>{dateLabel(event.at)}</time><strong>{eventLabels[event.type]}</strong>{event.detail && <p>{event.detail}</p>}</div>
        </li>)}</ol>}
      </section>
    </>}
    {!data && !error && <p role="status">Loading candidate...</p>}
  </main>;
}
