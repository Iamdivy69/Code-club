import Editor from '@monaco-editor/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { ExamEventType, ExamLobby, ExamProblem, ExamReceipt, ExamStudentResult, PracticeLanguage, RunResult } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { useTheme } from '../../app/theme';
import '../practice/monaco';
import { clockLabel, dateLabel, ExamBack, ExamError, examRoot, ExamStatus, markLabel, useExamResource, useServerClock } from './common';

const autosaveMs = 10_000;
type Change = { problemId: string; language: PracticeLanguage; code: string; base: string | null };
const recoveryKey = (identity: string, change: Omit<Change, 'code' | 'base'>) =>
  ['exam-draft', identity, change.problemId, change.language].join('/');

function remember(identity: string, change: Change) {
  try { sessionStorage.setItem(recoveryKey(identity, change), JSON.stringify(change)); } catch { /* Server autosave is still available. */ }
}

function recover(identity: string, change: Change): Change | undefined {
  try {
    const item: unknown = JSON.parse(sessionStorage.getItem(recoveryKey(identity, change)) ?? 'null');
    if (item && typeof item === 'object' && 'code' in item && 'base' in item && typeof item.code === 'string' &&
      (item.base === change.base || item.code === change.code)) return { ...change, code: item.code };
  } catch { /* The server draft remains available. */ }
}

function useExamDrafts(base: string, identity: string) {
  const changes = useRef(new Map<string, Change>());
  const revisions = useRef(new Map<string, string>());
  const active = useRef<Promise<boolean> | undefined>(undefined);
  const [status, setStatus] = useState('Drafts save automatically');
  const write = useCallback((change: Change) => {
    const key = recoveryKey(identity, change);
    const draft = { ...change, base: revisions.current.get(key) ?? change.base };
    changes.current.set(key, draft);
    remember(identity, draft);
    setStatus('Unsaved changes');
  }, [identity]);
  const flush = useCallback(async (): Promise<boolean> => {
    if (active.current) return active.current;
    if (changes.current.size === 0) return true;
    setStatus('Saving drafts...');
    const batch = [...changes.current];
    active.current = (async () => {
      let saved = true;
      for (const [key, draft] of batch) {
        try {
          const { data } = await api.put<{ updatedAt: string }>(base + '/problems/' + draft.problemId + '/draft',
            { language: draft.language, code: draft.code });
          revisions.current.set(key, data.updatedAt);
          const latest = changes.current.get(key);
          if (latest === draft) {
            changes.current.delete(key);
            try { sessionStorage.removeItem(key); } catch { /* The stored copy is already synced. */ }
          } else if (latest) {
            latest.base = data.updatedAt;
            remember(identity, latest);
          }
        } catch { saved = false; }
      }
      setStatus(saved ? changes.current.size ? 'Unsaved changes' : 'Drafts saved' : 'Draft save failed. Retrying...');
      return saved;
    })();
    try { return await active.current; } finally { active.current = undefined; }
  }, [base, identity]);
  useEffect(() => {
    const save = () => { void flush(); };
    const timer = window.setInterval(save, autosaveMs);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [flush]);
  return { status, write, flush, changes };
}

function useIntegrity(base: string, lobby: ExamLobby, onChange: () => void) {
  const [warning, setWarning] = useState('');
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const refresh = useRef(onChange);
  refresh.current = onChange;
  useEffect(() => {
    const report = (type: ExamEventType, text?: string) => {
      if (text) setWarning(text);
      void api.post(base + '/events', { type }).then(() => {
        if (type === 'FOCUS_LOST' && lobby.exam.autoDisqualify) refresh.current();
      }).catch(() => { if (lobby.exam.autoDisqualify) refresh.current(); });
    };
    const onFullscreen = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      if (lobby.exam.requireFullscreen && !document.fullscreenElement) report('FULLSCREEN_EXIT', 'Fullscreen was exited. Return to fullscreen to continue.');
    };
    const onVisibility = () => { if (document.hidden) report('TAB_HIDDEN', 'Leaving the exam tab was recorded.'); };
    const onBlur = () => report('FOCUS_LOST', 'Leaving the exam window was recorded.');
    const onPaste = (event: ClipboardEvent) => {
      if (lobby.exam.blockPaste) event.preventDefault();
      report('PASTE', lobby.exam.blockPaste ? 'Pasting is disabled during this exam.' : 'Pasting was recorded.');
    };
    const onCopy = () => report('COPY');
    const onReconnect = () => report('RECONNECT', 'Connection restored.');
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('copy', onCopy, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('online', onReconnect);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('copy', onCopy, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('online', onReconnect);
    };
  }, [base, lobby.exam.requireFullscreen, lobby.exam.blockPaste, lobby.exam.autoDisqualify]);
  return { warning, fullscreen, async enterFullscreen() {
    try { await document.documentElement.requestFullscreen(); } catch { setWarning('This browser could not enter fullscreen.'); }
  } };
}

function Workspace({ lobby, refresh, identity }: { lobby: ExamLobby; refresh: () => void; identity: string }) {
  const base = examRoot + '/' + lobby.exam.id;
  const now = useServerClock(lobby.serverNow);
  const [problemId, setProblem] = useState(lobby.problems[0]?.id ?? '');
  const selected = lobby.problems.find((problem) => problem.id === problemId) ?? lobby.problems[0];
  const problemPath = selected ? base + '/problems/' + selected.id : '';
  const problem = useExamResource<ExamProblem>(problemPath);
  const drafts = useExamDrafts(base, identity);
  const integrity = useIntegrity(base, lobby, refresh);
  const [attempt, setAttempt] = useState<ExamReceipt>();
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');
  const confirmation = useRef<HTMLDialogElement>(null);
  const latest = attempt ?? lobby.latestReceipt;
  const receipt = useExamResource<ExamReceipt>(latest?.status === 'QUEUED' ? base + '/receipts/' + latest.id : '', 1_500);
  useEffect(() => {
    if (receipt.data && receipt.data.status !== 'QUEUED') setAttempt(receipt.data);
  }, [receipt.data]);
  const current = receipt.data ?? latest ?? undefined;
  const expired = !lobby.deadline || Date.parse(lobby.deadline) <= now;
  const fullscreenNeeded = lobby.exam.requireFullscreen && !integrity.fullscreen;

  async function finish() {
    setFinishing(true);
    setError('');
    try {
      await api.post(base + '/finish', {});
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      refresh();
    } catch (reason) {
      setError(errorMessage(reason, 'Could not finish the exam.'));
      refresh();
    } finally { setFinishing(false); }
  }

  return <main className="exam-workspace">
    <header className="exam-clockbar">
      <h1>{lobby.exam.title}</h1>
      <time className="exam-clock" data-urgent={Boolean(lobby.deadline && Date.parse(lobby.deadline) - now < 60_000)} aria-label="Time remaining">
        {lobby.deadline && clockLabel(lobby.deadline, now)}
      </time>
      <span className="muted" role="status">{drafts.status}</span>
      <button className="button" onClick={() => confirmation.current?.showModal()} disabled={expired || finishing}>Finish exam</button>
    </header>
    <nav className="exam-tabs" aria-label="Exam problems">
      {lobby.problems.map((tab) => <button className="button" key={tab.id} aria-pressed={tab.id === selected?.id}
        onClick={() => { void drafts.flush(); setProblem(tab.id); }}>{tab.title} <span className="muted">{tab.marks} marks</span></button>)}
    </nav>
    {(fullscreenNeeded || integrity.warning || lobby.flagged) && <div className="exam-warning" role="status">
      <span>{fullscreenNeeded ? 'This exam requires fullscreen.' : integrity.warning || 'The exam has flagged your focus-loss count.'}</span>
      {fullscreenNeeded && <button className="button" onClick={() => void integrity.enterFullscreen()}>Return to fullscreen</button>}
    </div>}
    {expired && <p className="exam-warning" role="status">Time is up. The server is finalizing your exam.</p>}
    <ExamError message={error || problem.error || receipt.error} />
    {problem.data && <ProblemEditor key={problem.data.id} problem={problem.data} path={problemPath} identity={identity} drafts={drafts}
      disabled={expired || fullscreenNeeded || finishing} attempt={current} onSubmit={setAttempt} />}
    <dialog ref={confirmation} className="exam-dialog" aria-labelledby="finish-exam-title">
      <h2 id="finish-exam-title">Finish this exam?</h2>
      <p>Only code you have submitted will count. {lobby.exam.autoSubmitDrafts ? 'Your latest saved draft for each problem you never submitted will be graded when time expires. ' : ''}Once you finish, you cannot edit drafts or submit again.</p>
      <form method="dialog" className="exam-actions">
        <button className="button" autoFocus>Keep working</button>
        <button className="button primary" onClick={() => void finish()}>Finish exam</button>
      </form>
    </dialog>
  </main>;
}

function ProblemEditor({ problem, path, identity, drafts, disabled, attempt, onSubmit }: {
  problem: ExamProblem; path: string; identity: string; drafts: ReturnType<typeof useExamDrafts>;
  disabled: boolean; attempt?: ExamReceipt; onSubmit: (receipt: ExamReceipt) => void;
}) {
  const { theme } = useTheme();
  const [language, selectLanguage] = useState(problem.drafts.at(-1)?.language ?? problem.languages[0]!.key);
  const [texts, setTexts] = useState(() => {
    const choices = new Map<PracticeLanguage, Change>();
    for (const option of problem.languages) {
      const draft = problem.drafts.find((row) => row.language === option.key);
      const change = { problemId: problem.id, language: option.key, code: draft?.code ?? problem.starterCode[option.key] ?? '', base: draft?.updatedAt ?? null };
      const restored = drafts.changes.current.get(recoveryKey(identity, change)) ?? recover(identity, change);
      choices.set(option.key, restored ?? change);
    }
    return choices;
  });
  useEffect(() => {
    for (const [key, draft] of texts) {
      const stored = problem.drafts.find((row) => row.language === key);
      if (draft.code !== (stored?.code ?? problem.starterCode[key]) && recover(identity, draft)) drafts.write(draft);
    }
    // Restore local changes once when the problem editor is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [busy, setBusy] = useState<'run' | 'submit'>();
  const [run, setRun] = useState<RunResult>();
  const [error, setError] = useState('');
  const lastSubmission = useRef<{ code: string; language: PracticeLanguage; key: string } | undefined>(undefined);
  const current = texts.get(language)!;
  const code = current.code;

  async function send(action: 'run' | 'submit') {
    setBusy(action);
    setError('');
    try {
      if (action === 'run') {
        setRun((await api.post<RunResult>(path + '/run', { language, code })).data);
      } else {
        if (lastSubmission.current?.code !== code || lastSubmission.current.language !== language) {
          lastSubmission.current = { code, language, key: crypto.randomUUID() };
        }
        const { data } = await api.post<ExamReceipt>(path + '/submit', { language, code, requestKey: lastSubmission.current.key });
        lastSubmission.current = undefined;
        onSubmit(data);
      }
    } catch (reason) { setError(errorMessage(reason, 'Could not ' + action + ' your code.')); }
    finally { setBusy(undefined); }
  }

  return <div className="exam-workspace-grid">
    <article className="exam-statement">
      <h2>{problem.title}</h2>
      <p className="muted">{problem.marks} marks</p>
      <p className="exam-instructions">{problem.description}</p>
      {problem.constraints.length > 0 && <section><h3>Constraints</h3><ul>{problem.constraints.map((text, index) => <li key={index}>{text}</li>)}</ul></section>}
      {problem.examples?.map((example, index) => <section className="example" key={index}>
        <h3>Example {index + 1}</h3><pre>{example.input}</pre><pre>{example.output}</pre>{example.explanation && <p>{example.explanation}</p>}
      </section>)}
      {problem.cases.map((item) => <details className="example" key={item.index}><summary>Sample {item.index + 1}</summary>
        <pre>{item.input}</pre><pre>{item.expected}</pre></details>)}
    </article>
    <section className="exam-editor-panel" aria-label="Code editor">
      <div className="exam-actions exam-editor-tools">
        <label className="exam-language">Language <select value={language} disabled={disabled || Boolean(busy)}
          onChange={(event) => { selectLanguage(event.target.value as PracticeLanguage); setRun(undefined); }}>
          {problem.languages.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select></label>
        <button className="button" disabled={disabled || Boolean(busy) || !code.trim()} onClick={() => void send('run')}>{busy === 'run' ? 'Running...' : 'Run samples'}</button>
        <button className="button primary" disabled={disabled || Boolean(busy) || attempt?.status === 'QUEUED' || !code.trim()} onClick={() => void send('submit')}>
          {busy === 'submit' ? 'Submitting...' : 'Submit code'}</button>
      </div>
      <div className="exam-editor"><Editor value={code} language={problem.languages.find(({ key }) => key === language)?.editor}
        theme={theme === 'dark' ? 'vs-dark' : 'light'} height="100%"
        options={{ ariaLabel: 'Exam solution', readOnly: disabled, minimap: { enabled: false }, automaticLayout: true, scrollBeyondLastLine: false }}
        onChange={(value) => {
          const change = { ...current, code: value ?? '' };
          setTexts((previous) => new Map(previous).set(language, change));
          drafts.write(change);
        }} /></div>
      <div className="exam-run-result">
        <ExamError message={error} />
        {attempt && <p role="status">Submission <ExamStatus status={attempt.status} /> {attempt.status === 'FAILED' && 'Submit again if time remains.'}</p>}
        {run?.error && <pre className="error">{run.error}</pre>}
        {run?.results.map((item) => <details key={item.index} open={!item.passed}>
          <summary>Sample {item.index + 1} <span className={item.passed ? 'accepted' : 'error'}>{item.passed ? 'Passed' : 'Failed'}</span></summary>
          <pre>Expected {item.expected}{'\n'}Output {item.actual}{item.error ? '\n' + item.error : ''}</pre>
        </details>)}
      </div>
    </section>
  </div>;
}

function Lobby({ data, refresh }: { data: ExamLobby; refresh: () => void }) {
  const now = useServerClock(data.serverNow);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { exam } = data;
  async function start() {
    setPending(true);
    setError('');
    try {
      if (exam.requireFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      await api.post(examRoot + '/' + exam.id + '/start', {});
      refresh();
    } catch (reason) {
      setError(errorMessage(reason, 'Could not start the exam. Check your fullscreen settings and try again.'));
      refresh();
    } finally { setPending(false); }
  }
  return <main className="exam-page exam-lobby">
    <ExamBack />
    <div className="exam-heading"><h1>{exam.title}</h1><ExamStatus status={data.status !== 'NOT_STARTED' ? data.status : exam.status} /></div>
    <p className="muted">{dateLabel(exam.startsAt)} to {dateLabel(exam.endsAt)} / {exam.durationMinutes} minutes per candidate</p>
    {exam.instructions && <section className="exam-panel"><h2>Instructions</h2><p className="exam-instructions">{exam.instructions}</p></section>}
    <section className="exam-panel">
      {exam.status === 'SCHEDULED' && <p>Starts in <time className="exam-clock">{clockLabel(exam.startsAt, now)}</time></p>}
      {data.canStart && <><p>The timer starts when you start the exam.{exam.requireFullscreen && ' Your browser will open fullscreen.'}</p>
        <button className="button primary" onClick={() => void start()} disabled={pending}>{pending ? 'Starting...' : 'Start exam'}</button></>}
      {!data.canStart && exam.status === 'LIVE' && data.status === 'NOT_STARTED' && <p>Check-in has closed.</p>}
      {data.status === 'IN_PROGRESS' && !data.canWork && <p>Time is up. The server is finalizing your exam.</p>}
      {data.submittedAt && <p>Submitted at {dateLabel(data.submittedAt)}.</p>}
      {exam.status === 'RESULTS_RELEASED' && <Link className="button primary" to={examRoot + '/' + exam.id + '/results'}>View results</Link>}
      {data.submittedAt && exam.status !== 'RESULTS_RELEASED' && <p className="muted">Results will appear here after your instructor releases them.</p>}
    </section>
    <ExamError message={error} />
  </main>;
}

export function StudentExam() {
  const { examId } = useParams();
  const { user } = useSession();
  const { data, error, refresh } = useExamResource<ExamLobby>(examRoot + '/' + examId + '/lobby', 5_000);
  if (!data || error) return <main className="exam-page"><ExamBack /><ExamError message={error} />{!error && <p role="status">Loading exam...</p>}</main>;
  return data.canWork ? <Workspace lobby={data} refresh={refresh} identity={user?.id + '/' + examId} />
    : <Lobby data={data} refresh={refresh} />;
}

export function StudentExamResults() {
  const { examId } = useParams();
  const { data, error } = useExamResource<ExamStudentResult>(examRoot + '/' + examId + '/results', 5_000);
  return <main className="exam-page">
    <ExamBack to={examRoot + '/' + examId}>Exam lobby</ExamBack>
    <ExamError message={error} />
    {data && !error && <><div className="exam-heading"><h1>{data.exam.title}</h1><ExamStatus status={data.status} /></div>
      <p className="exam-score">{markLabel(data.score)} / {data.maxScore} marks</p>
      {data.decision && <p>Decision: <strong>{data.decision}</strong></p>}
      {data.comment && <p className="muted">Instructor comment: {data.comment}</p>}
      <p className="muted">The automatic suggested score was {markLabel(data.suggestedScore)} / {data.maxScore}.</p>
      <div className="exam-table-wrap" tabIndex={0}><table className="exam-table"><thead><tr><th>Problem</th><th>Marks</th><th>Verdict</th><th>Hidden tests passed</th></tr></thead>
        <tbody>{data.problems.map((problem) => <tr key={problem.id}><th scope="row">{problem.title}</th><td>{markLabel(problem.awarded)} / {problem.marks}</td>
          <td>{problem.verdict ?? 'No submission'}</td><td>{problem.hiddenTotal === null ? '-' : problem.hiddenPassed + ' / ' + problem.hiddenTotal}</td></tr>)}</tbody>
      </table></div></>}
  </main>;
}
