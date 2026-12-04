import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { ExamDashboard, ExamRoster, ExamStaffCandidate, ExamStaffDetail, ExamStaffResults } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { clockLabel, dateLabel, ExamBack, ExamError, ExamStatus, markLabel, staffRoot, useExamResource, useServerClock } from './common';

function candidateUrl(base: string, id: string) { return base + '/candidates/' + id; }

function RegradeList({ data, base, refresh }: { data: ExamDashboard; base: string; refresh: () => void }) {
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
  return <section className="exam-panel">
    <h2>Grading failed</h2>
    <p className="exam-warning" role="status">These attempts failed permanently. They never block results release; re-grade them when the judge is available.</p>
    <ul className="exam-event-list">{data.failedAttempts.map((attempt) => <li key={attempt.id}>
      <strong>{data.candidates.find((row) => row.id === attempt.userId)?.name ?? 'Candidate'}</strong>
      <span>{data.problems.find((row) => row.id === attempt.problemId)?.title ?? 'Problem'}</span>
      <button className="button" disabled={Boolean(pending)} onClick={() => void regrade(attempt.id)}>
        {pending === attempt.id ? 'Queueing...' : 'Re-grade'}</button>
    </li>)}</ul>
    <ExamError message={error} />
  </section>;
}

function AddCandidate({ base, refresh }: { base: string; refresh: () => void }) {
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
  return <details className="exam-panel">
    <summary>Add a candidate after check-in closed</summary>
    <p className="muted">Automatic enrolment stops at the late-join cut-off. Adding a student here is audited and grants the extension below.</p>
    <form className="exam-actions exam-extend" onSubmit={add}>
      <label>Student<select required value={studentId} onChange={(event) => setStudent(event.target.value)}>
        <option value="">Choose a student</option>
        {available.map((row) => <option key={row.id} value={row.id}>{row.name}{row.registerNumber ? ' (' + row.registerNumber + ')' : ''}</option>)}
      </select></label>
      <label>Extension (minutes)<input name="minutes" required type="number" min={0} max={720} defaultValue={10} /></label>
      <label>Reason<input required maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <button className="button" disabled={pending || !studentId || !reason.trim()}>{pending ? 'Adding...' : 'Add candidate'}</button>
    </form>
    <p className="muted">{available.length} eligible {available.length === 1 ? 'student is' : 'students are'} not enrolled.</p>
    <ExamError message={error || roster.error} />{message && <p role="status">{message}</p>}
  </details>;
}

function ExamActions({ data, base, refresh }: { data: ExamDashboard; base: string; refresh: () => void }) {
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
    <div className="exam-actions">
      {data.canManage && data.exam.status === 'DRAFT' && <>
        <Link className="button" to={base + '/edit'}>Edit draft</Link>
        <button className="button primary" disabled={pending} onClick={() => void act('schedule', {}, 'Exam scheduled.')}>Schedule exam</button>
      </>}
      {data.exam.status !== 'DRAFT' && <Link className="button" to={base + '/results'}>Results</Link>}
      {live && <button className="button" disabled={pending} onClick={() => confirmation.current?.showModal()}>End exam early</button>}
    </div>
    {live && <form className="exam-actions exam-extend" onSubmit={extend}>
      <label>Extend time for<select value={candidateId} onChange={(event) => setCandidate(event.target.value)}>
        <option value="">All eligible candidates</option>
        {data.candidates.filter(({ status }) => status === 'NOT_STARTED' || status === 'IN_PROGRESS').map((row) =>
          <option key={row.id} value={row.id}>{row.name}{row.registerNumber ? ' (' + row.registerNumber + ')' : ''}</option>)}
      </select></label>
      <label>Additional minutes<input required type="number" min={1} max={120} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} /></label>
      <button className="button" disabled={pending}>Extend time</button>
    </form>}
    <ExamError message={error} />{message && <p role="status">{message}</p>}
    <dialog ref={confirmation} className="exam-dialog" aria-labelledby="end-exam-title">
      <h2 id="end-exam-title">End this exam now?</h2>
      <p>Check-in closes and active candidates run out of time immediately.</p>
      <form method="dialog" className="exam-actions"><button className="button" autoFocus>Keep open</button>
        <button className="button primary" onClick={() => void act('end', {}, 'Exam ending. Waiting for final submissions.')}>End exam</button></form>
    </dialog>
  </>;
}

function CandidateName({ row, base }: { row: ExamStaffCandidate; base: string }) {
  return <><Link className="accent" to={candidateUrl(base, row.id)}>{row.name}</Link>
    {row.registerNumber && <small className="muted">{row.registerNumber}</small>}</>;
}

export function LiveExam() {
  const { examId } = useParams();
  const base = staffRoot + '/' + examId;
  const { data, error, refresh } = useExamResource<ExamDashboard>(base + '/live', 5_000);
  const now = useServerClock(data?.serverNow);
  return <main className="exam-page">
    <ExamBack />
    <ExamError message={error} />
    {!data && !error && <p role="status">Loading exam dashboard...</p>}
    {data && <>
      <div className="exam-heading"><h1>{data.exam.title}</h1><ExamStatus status={data.exam.status} /></div>
      {!data.canManage && <p className="muted">You are running this exam for your class. Content and schedule are managed by its creator.</p>}
      <ExamActions data={data} base={base} refresh={refresh} />
      {data.exam.status === 'DRAFT' ? <div className="exam-panel"><h2>Problems</h2><ol>
        {data.problems.map((problem) => <li key={problem.id}>{problem.title} <span className="muted">{problem.marks} marks</span></li>)}
      </ol></div> : <>
        <dl className="exam-metrics">
          {([['Enrolled', data.counts.enrolled], ['Joined', data.counts.joined], ['Started', data.counts.started], ['Submitted', data.counts.submitted],
            ['Grading', data.counts.pendingGrading], ['Grading failed', data.counts.failedGrading], ['Unreviewed', data.counts.unreviewed]] as const).map(([label, count]) =>
            <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
        </dl>
        <div className="exam-table-wrap" tabIndex={0}><table className="exam-table">
          <thead><tr><th>Candidate</th><th>Class</th><th>Status</th><th>Time left</th><th>Solved</th><th>Score</th><th>Integrity events</th></tr></thead>
          <tbody>{data.candidates.map((row) => <tr key={row.id}>
            <th scope="row"><CandidateName row={row} base={base} /></th><td>{row.classNames.join(', ')}</td><td><ExamStatus status={row.status} /></td>
            <td><time>{row.status === 'IN_PROGRESS' && row.deadline ? clockLabel(row.deadline, now) : '-'}</time></td>
            <td>{row.problemsSolved} / {data.problems.length}</td><td>{markLabel(row.score)}</td>
            <td>{row.eventCount}{row.flagged && <span className="exam-flag"> Flagged</span>}</td>
          </tr>)}</tbody>
        </table></div>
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
  const unreviewed = data?.candidates.filter((row) => !row.reviewed && row.status !== 'NOT_STARTED') ?? [];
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
  return <main className="exam-page">
    <ExamBack to={base}>Exam dashboard</ExamBack>
    <ExamError message={error || actionError} />
    {data && <>
      <div className="exam-heading"><h1>{data.exam.title} results</h1><ExamStatus status={data.exam.status} /></div>
      <div className="exam-actions">
        <button className="button" disabled={pending} onClick={() => void run('export')}>Download CSV</button>
        {['ENDED', 'RESULTS_RELEASED'].includes(data.exam.status) && <button className="button primary"
          disabled={pending || Boolean(data.counts.pendingGrading)} onClick={() => void run('release')}>
          {data.exam.status === 'RESULTS_RELEASED' ? 'Unrelease results' : 'Release results'}</button>}
      </div>
      {data.counts.pendingGrading > 0 && <p role="status">{data.counts.pendingGrading} submissions still grading.</p>}
      {data.counts.failedGrading > 0 && <p className="exam-warning" role="status">{data.counts.failedGrading} attempts could not be graded. Re-grade them below; they do not block release.</p>}
      {unreviewed.length > 0 && <section className="exam-warning" role="status">
        <strong>{unreviewed.length} {unreviewed.length === 1 ? 'candidate is' : 'candidates are'} unreviewed.</strong>
        {' '}Release will publish the suggested score for {unreviewed.map((row) => row.name).join(', ')}.
      </section>}
      <div className="exam-table-wrap" tabIndex={0}><table className="exam-table">
        <thead><tr><th>Candidate</th><th>Class</th>{data.problems.map((row) => <th key={row.id}>{row.title}<br /><span className="muted">suggested / final</span></th>)}
          <th>Total</th><th>Decision</th><th>Reviewed</th><th>Integrity events</th><th>Submitted</th><th>Status</th></tr></thead>
        <tbody>{data.candidates.map((row) => <tr key={row.id}><th scope="row"><CandidateName row={row} base={base} /></th>
          <td>{row.classNames.join(', ')}</td>{data.marks[row.id]?.map((mark) => <td key={mark.problemId} title={mark.verdict ?? 'No submission'}>
            <span className="muted">{markLabel(mark.awarded)}</span> / <strong>{markLabel(mark.finalAwarded)}</strong></td>)}
          <td><span className="muted">{markLabel(row.score)}</span> / <strong>{markLabel(row.finalScore)}</strong></td>
          <td>{row.decision ?? '—'}</td><td>{row.reviewed ? 'Yes' : <span className="exam-flag">No</span>}</td>
          <td>{row.eventCount}</td><td>{row.submittedAt ? dateLabel(row.submittedAt) : '-'}</td><td><ExamStatus status={row.status} /></td>
        </tr>)}</tbody>
      </table></div>
      <RegradeList data={data} base={base} refresh={refresh} />
    </>}
  </main>;
}

const eventLabels = { FULLSCREEN_EXIT: 'Exited fullscreen', TAB_HIDDEN: 'Left exam tab', FOCUS_LOST: 'Window lost focus',
  PASTE: 'Pasted', COPY: 'Copied', RECONNECT: 'Reconnected', DEVTOOLS_SUSPECT: 'Possible developer tools activity' };

function GradeForm({ data, target, refresh }: { data: ExamStaffDetail; target: string; refresh: () => void }) {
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
  return <section className="exam-panel">
    <h2>Final marks</h2>
    <p className="muted">The automatic score is only a suggestion. Leave a problem blank to publish its suggested score.
      {data.candidate.reviewedAt && ' Last reviewed ' + dateLabel(data.candidate.reviewedAt) + '.'}</p>
    <form className="exam-grade-form" onSubmit={save}>
      <div className="exam-table-wrap" tabIndex={0}><table className="exam-table">
        <thead><tr><th>Problem</th><th>Verdict</th><th>Hidden tests</th><th>Suggested</th><th>Final marks</th></tr></thead>
        <tbody>{data.problems.map((problem) => {
          const mark = data.marks.find((row) => row.problemId === problem.id);
          return <tr key={problem.id}>
            <th scope="row">{problem.title}<span className="muted"> of {problem.marks}</span></th>
            <td>{mark?.verdict ?? 'No submission'}</td>
            <td>{mark?.hiddenTotal ? `${mark.hiddenPassed ?? 0} / ${mark.hiddenTotal}` : '—'}</td>
            <td>{markLabel(mark?.suggested ?? 0)}</td>
            <td><input aria-label={'Final marks for ' + problem.title} type="number" min={0} max={problem.marks} step="0.5"
              value={values[problem.id] ?? ''} placeholder="Suggested" onChange={(event) => setValues((rows) => ({ ...rows, [problem.id]: event.target.value }))} /></td>
          </tr>;
        })}</tbody>
      </table></div>
      <div className="field-grid">
        <label>Decision<select value={decision} onChange={(event) => setDecision(event.target.value)}>
          <option value="">No decision</option><option value="PASS">PASS</option><option value="FAIL">FAIL</option>
        </select></label>
        <label>Comment<textarea rows={3} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
      </div>
      <button className="button primary" disabled={pending}>{pending ? 'Saving...' : 'Save final marks'}</button>
      <ExamError message={error} />{message && <p role="status">{message}</p>}
    </form>
  </section>;
}

export function StaffCandidate() {
  const { examId, candidateId } = useParams();
  const base = staffRoot + '/' + examId;
  const target = candidateUrl(base, candidateId!);
  const [page, setPage] = useState(0);
  const { data, error, refresh } = useExamResource<ExamStaffDetail>(target + '?offset=' + page * 50);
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
  return <main className="exam-page"><ExamBack to={base}>Exam dashboard</ExamBack><ExamError message={error || actionError} />
    {data && <>
      <div className="exam-heading"><h1>{data.candidate.name}</h1><ExamStatus status={data.candidate.status} /></div>
      <p className="muted">{data.candidate.registerNumber} {data.candidate.classNames.join(', ')}</p>
      <form className="exam-actions exam-extend" onSubmit={changeStatus}>
        <label>Reason<input required maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <button className="button" disabled={pending || !reason.trim()}>{data.candidate.status === 'DISQUALIFIED' ? 'Reinstate candidate' : 'Disqualify candidate'}</button>
      </form>
      <GradeForm key={data.candidate.reviewedAt ?? 'unreviewed'} data={data} target={target} refresh={refresh} />
      <section className="exam-panel">
        <h2>Submissions</h2>
        {data.submissions.length === 0 && <p className="muted">No graded submissions.</p>}
        {data.submissions.map((submission) => <details key={submission.id} className="exam-submission">
          <summary>{data.problems.find((row) => row.id === submission.problemId)?.title} / {submission.verdict} / {dateLabel(submission.createdAt)}</summary>
          <p className="muted">{submission.language} / Hidden tests {submission.hiddenPassed} / {submission.hiddenTotal}</p>
          <pre>{submission.code}</pre>
        </details>)}
        {(page > 0 || data.hasMore) && <div className="exam-actions">
          <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous submissions</button>
          <button className="button" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>More submissions</button>
        </div>}
      </section>
      <section className="exam-panel"><h2>Integrity events ({data.events.length})</h2>
        {data.events.length === 0 && <p className="muted">No integrity events recorded.</p>}
        <ul className="exam-event-list">{data.events.map((event) => <li key={event.id}>
          <time>{dateLabel(event.at)}</time> <strong>{eventLabels[event.type]}</strong>{event.detail && <span>{event.detail}</span>}
        </li>)}</ul>
      </section>
    </>}
  </main>;
}
