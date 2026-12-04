import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { ExamDashboard, ExamStaffCandidate, ExamStaffDetail, ExamStaffResults } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { clockLabel, dateLabel, ExamBack, ExamError, ExamStatus, markLabel, staffRoot, useExamResource, useServerClock } from './common';

function candidateUrl(base: string, id: string) { return base + '/candidates/' + id; }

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
      {data.exam.status === 'DRAFT' && <>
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
      <ExamActions data={data} base={base} refresh={refresh} />
      {data.exam.status === 'DRAFT' ? <div className="exam-panel"><h2>Problems</h2><ol>
        {data.problems.map((problem) => <li key={problem.id}>{problem.title} <span className="muted">{problem.marks} marks</span></li>)}
      </ol></div> : <>
        <dl className="exam-metrics">
          {([['Enrolled', data.counts.enrolled], ['Joined', data.counts.joined], ['Started', data.counts.started], ['Submitted', data.counts.submitted],
            ['Grading', data.counts.pendingGrading], ['Grading failed', data.counts.failedGrading]] as const).map(([label, count]) =>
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
      {data.counts.failedGrading > 0 && <p className="exam-warning" role="status">{data.counts.failedGrading} attempts could not be graded.</p>}
      <div className="exam-table-wrap" tabIndex={0}><table className="exam-table">
        <thead><tr><th>Candidate</th><th>Class</th>{data.problems.map((row) => <th key={row.id}>{row.title}</th>)}
          <th>Total</th><th>Integrity events</th><th>Submitted</th><th>Status</th></tr></thead>
        <tbody>{data.candidates.map((row) => <tr key={row.id}><th scope="row"><CandidateName row={row} base={base} /></th>
          <td>{row.classNames.join(', ')}</td>{data.marks[row.id]?.map((mark) => <td key={mark.problemId} title={mark.verdict ?? 'No submission'}>{markLabel(mark.awarded)}</td>)}
          <td>{markLabel(row.score)}</td><td>{row.eventCount}</td><td>{row.submittedAt ? dateLabel(row.submittedAt) : '-'}</td><td><ExamStatus status={row.status} /></td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </main>;
}

const eventLabels = { FULLSCREEN_EXIT: 'Exited fullscreen', TAB_HIDDEN: 'Left exam tab', FOCUS_LOST: 'Window lost focus',
  PASTE: 'Pasted', COPY: 'Copied', RECONNECT: 'Reconnected', DEVTOOLS_SUSPECT: 'Possible developer tools activity' };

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
