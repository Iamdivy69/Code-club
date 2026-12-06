import Editor from '@monaco-editor/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2, ChevronRight, Clock3, Cloud, CloudOff, FileText, Flag, Info, ListChecks, Loader2,
  Maximize2, Play, Send, ShieldAlert, TriangleAlert, XCircle,
} from 'lucide-react';
import type { ExamEventType, ExamLobby, ExamProblem, ExamReceipt, ExamStudentResult, PracticeLanguage, RunResult } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { useTheme } from '../../app/theme';
import { Badge, VerdictBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressRing } from '../../ui/Progress';
import '../practice/monaco';
import {
  clockLabel, countdownLabel, dateLabel, ExamBack, ExamError, examRoot, ExamStatus, markLabel,
  useExamResource, useServerClock,
} from './common';
import { cx } from '../../ui/utils';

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
  return { warning, setWarning, fullscreen, async enterFullscreen() {
    try { await document.documentElement.requestFullscreen(); } catch { setWarning('This browser could not enter fullscreen.'); }
  } };
}

function saveTone(status: string) {
  if (status === 'Drafts saved') return 'success';
  if (status === 'Unsaved changes') return 'warning';
  if (status.startsWith('Draft save failed')) return 'danger';
  if (status.startsWith('Saving')) return 'busy';
  return 'neutral';
}

function SaveIndicator({ status }: { status: string }) {
  const tone = saveTone(status);
  return <span className="exam-save" data-tone={tone} data-testid="autosave-status">
    {tone === 'danger' ? <CloudOff size={15} aria-hidden="true" /> : tone === 'busy' ? <Loader2 size={15} className="cc-spin" aria-hidden="true" /> : <Cloud size={15} aria-hidden="true" />}
    <span role="status">{status}</span>
  </span>;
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
  const [receipts, setReceipts] = useState<Record<string, ExamReceipt>>(() => lobby.latestReceipt ? { [lobby.latestReceipt.problemId]: lobby.latestReceipt } : {});
  const [receiptError, setReceiptError] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');
  const confirmation = useRef<HTMLDialogElement>(null);
  const receiptsRef = useRef(receipts);
  receiptsRef.current = receipts;
  const queuedKey = Object.values(receipts).filter((item) => item.status === 'QUEUED').map((item) => item.id).sort().join(',');
  useEffect(() => {
    if (!queuedKey) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let stopped = false;
    async function poll() {
      const queued = Object.values(receiptsRef.current).filter((item) => item.status === 'QUEUED');
      for (const item of queued) {
        try {
          const { data } = await api.get<ExamReceipt>(base + '/receipts/' + item.id, { signal: controller.signal });
          if (stopped) return;
          setReceiptError('');
          if (data.status !== 'QUEUED') setReceipts((previous) => ({ ...previous, [data.problemId]: data }));
        } catch (reason) {
          if (!stopped) setReceiptError(errorMessage(reason, 'Could not check the submission status.'));
        }
      }
      if (!stopped && Object.values(receiptsRef.current).some((item) => item.status === 'QUEUED')) {
        timer = window.setTimeout(() => void poll(), 1_500);
      }
    }
    void poll();
    return () => { stopped = true; controller.abort(); window.clearTimeout(timer); };
  }, [base, queuedKey]);
  const activeAttempt = selected ? receipts[selected.id] : undefined;
  const expired = !lobby.deadline || Date.parse(lobby.deadline) <= now;
  const fullscreenNeeded = lobby.exam.requireFullscreen && !integrity.fullscreen;
  const urgent = Boolean(lobby.deadline && Date.parse(lobby.deadline) - now < 60_000);
  const lowTime = Boolean(lobby.deadline && Date.parse(lobby.deadline) - now < 300_000);
  const maxMarks = lobby.problems.reduce((sum, item) => sum + item.marks, 0);

  function record(next: ExamReceipt) {
    setReceiptError('');
    setReceipts((previous) => ({ ...previous, [next.problemId]: next }));
  }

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
      <div className="exam-clockbar__lead">
        <span className="exam-clockbar__eyebrow">Exam in progress</span>
        <h1>{lobby.exam.title}</h1>
        <div className="exam-clockbar__meta">
          <span><ListChecks size={14} aria-hidden="true" /> {lobby.problems.length} {lobby.problems.length === 1 ? 'problem' : 'problems'}</span>
          <span>{markLabel(maxMarks)} marks</span>
        </div>
      </div>
      <div className="exam-clockbar__timer" data-urgent={urgent} data-low={lowTime && !urgent} data-testid="exam-timer">
        <Clock3 size={18} aria-hidden="true" />
        <span className="exam-clock">{lobby.deadline ? clockLabel(lobby.deadline, now) : '—'}</span>
        <small>remaining</small>
      </div>
      <SaveIndicator status={drafts.status} />
      <Button variant="primary" onClick={() => confirmation.current?.showModal()} disabled={expired || finishing} loading={finishing} data-testid="finish-exam">
        Finish exam
      </Button>
    </header>

    <div className="exam-workspace-bar">
      <nav className="exam-tabs" aria-label="Exam problems">
        {lobby.problems.map((tab, index) => {
          const state = receipts[tab.id]?.status;
          return <button className="exam-tab" key={tab.id} aria-pressed={tab.id === selected?.id}
            onClick={() => { void drafts.flush(); setProblem(tab.id); }}>
            <span className="exam-tab__number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <span className="exam-tab__copy"><strong>{tab.title}</strong><small>{tab.marks} marks</small></span>
            {state && <span className={cx('exam-tab__state', state === 'GRADED' && 'is-graded', state === 'FAILED' && 'is-failed')} title={state === 'GRADED' ? 'Graded' : state === 'FAILED' ? 'Grading failed' : 'Grading'}>
              {state === 'GRADED' ? <CheckCircle2 size={15} aria-hidden="true" /> : state === 'FAILED' ? <XCircle size={15} aria-hidden="true" /> : <Loader2 size={15} className="cc-spin" aria-hidden="true" />}
              <span className="sr-only">{state === 'GRADED' ? 'Graded' : state === 'FAILED' ? 'Grading failed' : 'Grading'}</span>
            </span>}
          </button>;
        })}
      </nav>
      <div className="exam-head-facts">
        {lobby.exam.requireFullscreen && <Badge tone="info" icon={<Maximize2 size={12} aria-hidden="true" />}>Fullscreen</Badge>}
        {lobby.exam.blockPaste && <Badge tone="warning" icon={<ShieldAlert size={12} aria-hidden="true" />}>Paste blocked</Badge>}
        <Badge tone={lobby.flagged ? 'warning' : 'neutral'} dot={lobby.flagged} title="Focus losses">
          Focus losses {lobby.focusLosses} / {lobby.exam.maxFocusLosses}
        </Badge>
      </div>
    </div>

    {(fullscreenNeeded || integrity.warning || lobby.flagged) && <div className="exam-banner exam-banner--warning" role="status">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{fullscreenNeeded ? 'This exam requires fullscreen.' : integrity.warning || 'The exam has flagged your focus-loss count.'}</span>
      <div className="exam-banner__actions">
        {fullscreenNeeded && <Button size="sm" onClick={() => void integrity.enterFullscreen()}>Return to fullscreen</Button>}
        {!fullscreenNeeded && integrity.warning && <button type="button" className="exam-banner__dismiss" onClick={() => integrity.setWarning('')}>Dismiss</button>}
      </div>
    </div>}
    {expired && <div className="exam-banner exam-banner--calm" role="status">
      <Clock3 size={18} aria-hidden="true" />
      <span>Time is up. The server is finalizing your exam.</span>
    </div>}
    <ExamError message={error || problem.error || receiptError} />
    {problem.data && <ProblemEditor key={problem.data.id} problem={problem.data} path={problemPath} identity={identity} drafts={drafts}
      disabled={expired || fullscreenNeeded || finishing} attempt={activeAttempt} onSubmit={record} />}

    <dialog ref={confirmation} className="cc-dialog exam-dialog" aria-labelledby="finish-exam-title">
      <div className="cc-dialog__surface">
        <header className="cc-dialog__header"><div className="cc-dialog__heading">
          <h2 id="finish-exam-title">Finish this exam?</h2>
          <p className="cc-dialog__description">This closes your attempt and cannot be undone.</p>
        </div></header>
        <div className="cc-dialog__body">
          <p>Only code you have submitted will count. {lobby.exam.autoSubmitDrafts ? 'Your latest saved draft for each problem you never submitted will be graded when time expires. ' : ''}Once you finish, you cannot edit drafts or submit again.</p>
          <p className="exam-dialog__count">Your saved drafts and submitted attempts are kept by the server.</p>
        </div>
        <form method="dialog" className="cc-dialog__footer">
          <button className="cc-btn cc-btn--secondary" autoFocus>Keep working</button>
          <button className="cc-btn cc-btn--primary" onClick={() => void finish()}>Finish exam</button>
        </form>
      </div>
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
  const [runnerNotice, setRunnerNotice] = useState('');
  const [slowGrade, setSlowGrade] = useState(false);
  const [consoleTab, setConsoleTab] = useState<'samples' | 'submission'>('samples');
  const lastSubmission = useRef<{ code: string; language: PracticeLanguage; key: string } | undefined>(undefined);
  const current = texts.get(language)!;
  const code = current.code;
  useEffect(() => {
    if (attempt?.status !== 'QUEUED') { setSlowGrade(false); return; }
    const timer = window.setTimeout(() => setSlowGrade(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [attempt?.status, attempt?.id]);

  async function send(action: 'run' | 'submit') {
    setBusy(action);
    setError('');
    setRunnerNotice('');
    setSlowGrade(false);
    try {
      if (action === 'run') {
        setConsoleTab('samples');
        setRun((await api.post<RunResult>(path + '/run', { language, code })).data);
      } else {
        if (lastSubmission.current?.code !== code || lastSubmission.current.language !== language) {
          lastSubmission.current = { code, language, key: crypto.randomUUID() };
        }
        setConsoleTab('submission');
        const { data } = await api.post<ExamReceipt>(path + '/submit', { language, code, requestKey: lastSubmission.current.key });
        lastSubmission.current = undefined;
        onSubmit(data);
      }
    } catch (reason) {
      const message = errorMessage(reason, 'Could not ' + action + ' your code.');
      if (/runner is unavailable|code runner unavailable|service unavailable|503/i.test(message)) setRunnerNotice(message);
      else setError(message);
    }
    finally { setBusy(undefined); }
  }

  const passed = run?.results.filter((item) => item.passed).length ?? 0;

  return <div className="exam-workspace-grid">
    <article className="exam-statement">
      <div className="exam-statement__head">
        <div>
          <span className="eyebrow">Problem</span>
          <h2>{problem.title}</h2>
        </div>
        <Badge tone="accent">{problem.marks} marks</Badge>
      </div>
      <p className="exam-instructions">{problem.description}</p>
      {problem.constraints.length > 0 && <section className="exam-section">
        <h3>Constraints</h3>
        <ul className="exam-constraints">{problem.constraints.map((text, index) => <li key={index}><code>{text}</code></li>)}</ul>
      </section>}
      {problem.examples?.map((example, index) => <section className="exam-example" key={index}>
        <h3>Example {index + 1}</h3>
        <div className="exam-example__row"><span>Input</span><pre>{example.input}</pre></div>
        <div className="exam-example__row"><span>Output</span><pre>{example.output}</pre></div>
        {example.explanation && <p className="exam-example__note">{example.explanation}</p>}
      </section>)}
      {problem.cases.length > 0 && <section className="exam-section">
        <h3>Sample tests</h3>
        <div className="exam-samples">{problem.cases.map((item) => <details className="exam-example exam-example--sample" key={item.index}>
          <summary>Sample {item.index + 1}</summary>
          <div className="exam-example__row"><span>Input</span><pre>{item.input}</pre></div>
          <div className="exam-example__row"><span>Expected</span><pre>{item.expected}</pre></div>
        </details>)}</div>
      </section>}
    </article>

    <section className="exam-editor-panel" aria-label="Code editor">
      <div className="exam-editor-tools">
        <label className="exam-language">Language
          <select value={language} disabled={disabled || Boolean(busy)}
            onChange={(event) => { selectLanguage(event.target.value as PracticeLanguage); setRun(undefined); }}>
            {problem.languages.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
          </select>
        </label>
        <div className="exam-editor-actions">
          <Button variant="secondary" size="sm" icon={<Play size={15} />} disabled={disabled || Boolean(busy) || !code.trim()} loading={busy === 'run'} onClick={() => void send('run')}>
            {busy === 'run' ? 'Running…' : 'Run samples'}
          </Button>
          <Button variant="primary" size="sm" icon={<Send size={15} />} disabled={disabled || Boolean(busy) || attempt?.status === 'QUEUED' || !code.trim()} loading={busy === 'submit'} onClick={() => void send('submit')}>
            {busy === 'submit' ? 'Submitting…' : 'Submit code'}
          </Button>
        </div>
      </div>
      <div className="exam-editor"><Editor value={code} language={problem.languages.find(({ key }) => key === language)?.editor}
        theme={theme === 'dark' ? 'vs-dark' : 'light'} height="100%"
        options={{ ariaLabel: 'Exam solution', readOnly: disabled, minimap: { enabled: false }, automaticLayout: true, scrollBeyondLastLine: false }}
        onChange={(value) => {
          const change = { ...current, code: value ?? '' };
          setTexts((previous) => new Map(previous).set(language, change));
          drafts.write(change);
        }} /></div>
      <div className="exam-console">
        <div className="exam-console__tabs" aria-label="Exam console">
          <button type="button" aria-pressed={consoleTab === 'samples'} onClick={() => setConsoleTab('samples')}>
            Sample run {run && <span className="exam-console__count">{passed}/{run.results.length}</span>}
          </button>
          <button type="button" aria-pressed={consoleTab === 'submission'} onClick={() => setConsoleTab('submission')}>
            Submission {attempt && <span className="exam-console__dot" data-status={attempt.status} aria-hidden="true" />}
          </button>
        </div>
        <div className="exam-console__body" role="region" aria-label="Exam console output">
          <ExamError message={error} />
          {runnerNotice && <div className="exam-runner-note" role="status">
            <Info size={17} aria-hidden="true" />
            <div><strong>The code runner is offline</strong><p>{runnerNotice}</p>
              <p className="muted">Your draft is autosaved. Keep editing and try again when the runner is back.</p></div>
          </div>}
          {consoleTab === 'samples' && (run
            ? <>
              {run.error && <div className="exam-runner-note" role="status">
                <Info size={17} aria-hidden="true" />
                <div><strong>Sample run could not finish</strong><p>{run.error}</p></div>
              </div>}
              {run.results.length > 0 && <ul className="exam-run-results">{run.results.map((item) => <li key={item.index} data-passed={item.passed}>
                <div className="exam-run-results__head">
                  {item.passed ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                  <strong>Sample {item.index + 1}</strong>
                  <span>{item.passed ? 'Passed' : 'Failed'}</span>
                </div>
                {!item.passed && <div className="exam-run-diff">
                  <div><span>Expected</span><pre>{item.expected}</pre></div>
                  <div><span>Your output</span><pre>{item.actual}</pre></div>
                  {item.error && <div><span>Error</span><pre className="error">{item.error}</pre></div>}
                </div>}
              </li>)}</ul>}
              {!run.error && run.results.length === 0 && <p className="muted">The runner returned no sample results.</p>}
            </>
            : !runnerNotice && <div className="exam-console-empty"><Play size={17} aria-hidden="true" /><p>Run the samples to check your code before submitting. Sample runs are not graded.</p></div>)}
          {consoleTab === 'submission' && (attempt
            ? <div className="exam-submission-state" data-status={attempt.status}>
              <div className="exam-submission-state__head">
                {attempt.status === 'GRADED' ? <CheckCircle2 size={18} aria-hidden="true" /> : attempt.status === 'FAILED' ? <XCircle size={18} aria-hidden="true" /> : <Loader2 size={18} className="cc-spin" aria-hidden="true" />}
                <strong>{attempt.status === 'GRADED' ? 'Graded' : attempt.status === 'FAILED' ? 'Grading failed' : 'Grading'}</strong>
              </div>
              <p>{attempt.status === 'GRADED'
                ? 'Your submission was graded. The score appears in the exam results after your instructor releases them.'
                : attempt.status === 'FAILED'
                  ? 'The runner could not grade this submission. Submit again if time remains. Your instructor can re-grade it later.'
                  : 'Your submission is in the grading queue. You can keep working while it runs.'}</p>
              {slowGrade && attempt.status === 'QUEUED' && <p className="exam-submission-slow">Still queued. If the runner is unavailable, your instructor can re-grade this attempt later. Your code is saved.</p>}
            </div>
            : !runnerNotice && <div className="exam-console-empty"><Send size={17} aria-hidden="true" /><p>Submit when you are ready. Only submitted code counts, unless your instructor grades drafts at the deadline.</p></div>)}
        </div>
      </div>
    </section>
  </div>;
}

function Lobby({ data, refresh }: { data: ExamLobby; refresh: () => void }) {
  const now = useServerClock(data.serverNow);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { exam } = data;
  const marks = data.problems.reduce((sum, problem) => sum + problem.marks, 0);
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
  const startingSoon = exam.status === 'SCHEDULED';
  return <main className="exam-page exam-lobby">
    <ExamBack />
    <PageHeader
      title={exam.title}
      subtitle="Read the instructions before you start. Your timer starts when you click Start exam."
      meta={<>
        <ExamStatus status={data.status !== 'NOT_STARTED' ? data.status : exam.status} />
        <span className="exam-header-fact"><Clock3 size={14} aria-hidden="true" /> {exam.durationMinutes} {exam.durationMinutes === 1 ? 'minute' : 'minutes'}</span>
        {data.problems.length > 0 && <span className="exam-header-fact"><ListChecks size={14} aria-hidden="true" /> {data.problems.length} {data.problems.length === 1 ? 'problem' : 'problems'} · {markLabel(marks)} marks</span>}
      </>}
      data-testid="exam-lobby-header"
    />
    <div className="exam-lobby-grid">
      <div className="exam-lobby-main">
        <section className="exam-panel exam-instructions-panel">
          <div className="exam-panel__head"><h2>Instructions</h2></div>
          <p className="exam-instructions">{exam.instructions || 'No extra instructions were provided. Read each problem carefully and submit when you are done.'}</p>
        </section>
        {(exam.requireFullscreen || exam.blockPaste || exam.maxFocusLosses > 0) && <section className="exam-panel">
          <div className="exam-panel__head"><h2>Integrity settings</h2></div>
          <ul className="exam-integrity-list">
            {exam.requireFullscreen && <li><Maximize2 size={16} aria-hidden="true" /><span>This exam requires fullscreen. Leaving fullscreen is recorded.</span></li>}
            {exam.blockPaste && <li><ShieldAlert size={16} aria-hidden="true" /><span>Pasting is blocked in the browser and recorded as an event.</span></li>}
            <li><Flag size={16} aria-hidden="true" /><span>Up to {exam.maxFocusLosses} focus {exam.maxFocusLosses === 1 ? 'loss is' : 'losses are'} allowed before the attempt is flagged{exam.autoDisqualify ? ', and more will disqualify it' : ''}.</span></li>
          </ul>
        </section>}
        <section className="exam-panel">
          <div className="exam-panel__head"><h2>Schedule</h2></div>
          <dl className="exam-facts">
            <div><dt>Opens</dt><dd>{dateLabel(exam.startsAt)}</dd></div>
            <div><dt>Closes</dt><dd>{dateLabel(exam.endsAt)}</dd></div>
            <div><dt>Late check-in</dt><dd>{exam.lateJoinMinutes} minutes</dd></div>
            <div><dt>Submit grace</dt><dd>{exam.submitGraceSeconds} seconds</dd></div>
          </dl>
        </section>
      </div>
      <aside className="exam-lobby-side">
        <section className="exam-start-card">
          <span className="exam-start-card__label">{startingSoon ? 'Starts in' : exam.status === 'LIVE' ? 'Exam is live' : exam.status === 'RESULTS_RELEASED' ? 'Results released' : 'Exam status'}</span>
          {startingSoon
            ? <><time className="exam-start-card__clock" dateTime={exam.startsAt}>{countdownLabel(exam.startsAt, now)}</time>
              <span className="exam-start-card__date">{dateLabel(exam.startsAt)}</span></>
            : <span className="exam-start-card__state">{exam.status === 'LIVE' ? 'The window is open' : exam.status === 'RESULTS_RELEASED' ? 'Your score is ready' : 'This exam is closed'}</span>}
          {startingSoon && <p className="exam-start-card__note">The room opens automatically at the scheduled time. You can stay on this page.</p>}
          {data.canStart && <>
            <p className="exam-start-card__note">The timer starts when you start the exam.{exam.requireFullscreen ? ' Your browser will open fullscreen.' : ''}</p>
            <Button variant="primary" size="lg" block onClick={() => void start()} loading={pending} disabled={pending} data-testid="start-exam">
              {pending ? 'Starting…' : 'Start exam'}
            </Button>
          </>}
          {!data.canStart && exam.status === 'LIVE' && data.status === 'NOT_STARTED' && <p className="exam-start-card__note">Check-in has closed.</p>}
          {data.status === 'IN_PROGRESS' && !data.canWork && <p className="exam-start-card__note">Time is up. The server is finalizing your exam.</p>}
          {data.submittedAt && <p className="exam-start-card__note">Submitted at {dateLabel(data.submittedAt)}.</p>}
          {exam.status === 'RESULTS_RELEASED' && <Link className="cc-btn cc-btn--primary cc-btn--block" to={examRoot + '/' + exam.id + '/results'}>View results<ChevronRight size={16} aria-hidden="true" /></Link>}
          {data.submittedAt && exam.status !== 'RESULTS_RELEASED' && <p className="exam-start-card__note">Results will appear here after your instructor releases them.</p>}
        </section>
        <ExamError message={error} />
        <div className="exam-lobby-note"><FileText size={16} aria-hidden="true" /><p>Drafts save automatically every 10 seconds. You can switch problems without losing code.</p></div>
      </aside>
    </div>
  </main>;
}

export function StudentExam() {
  const { examId } = useParams();
  const { user } = useSession();
  const { data, error, refresh } = useExamResource<ExamLobby>(examRoot + '/' + examId + '/lobby', 5_000);
  // A transient poll error must not unmount the workspace and lose the editor state.
  const [lastGood, setLastGood] = useState<ExamLobby>();
  useEffect(() => { if (data) setLastGood(data); }, [data]);
  const lobby = data ?? lastGood;
  if (!lobby) return <main className="exam-page"><ExamBack /><ExamError message={error} />{!error && <p role="status">Loading exam...</p>}</main>;
  return <>
    {error && <div className="exam-page"><ExamError message={error} /></div>}
    {lobby.canWork ? <Workspace lobby={lobby} refresh={refresh} identity={user?.id + '/' + examId} />
      : <Lobby data={lobby} refresh={refresh} />}
  </>;
}

export function StudentExamResults() {
  const { examId } = useParams();
  const { data, error } = useExamResource<ExamStudentResult>(examRoot + '/' + examId + '/results', 5_000);
  const percentage = data && data.maxScore ? Math.round(100 * data.score / data.maxScore) : 0;
  return <main className="exam-page">
    <ExamBack to={examRoot + '/' + examId}>Exam lobby</ExamBack>
    <ExamError message={error} />
    {data && !error && <>
      <PageHeader
        title={data.exam.title}
        subtitle="Your released result. Suggested marks came from the automatic grader; your instructor's final marks are shown here."
        meta={<ExamStatus status={data.status} />}
      />
      <section className="exam-result-hero">
        <ProgressRing value={data.score} max={data.maxScore} size={112} stroke={9} label={`${data.score} of ${data.maxScore} marks`}>
          <strong>{percentage}%</strong>
        </ProgressRing>
        <div className="exam-result-hero__copy">
          <p className="exam-score">{markLabel(data.score)} / {data.maxScore} marks</p>
          <p className="muted">The automatic suggested score was {markLabel(data.suggestedScore)} / {data.maxScore}.</p>
          {data.decision && <p>Decision: <strong>{data.decision}</strong></p>}
          {data.comment && <p className="exam-comment">{data.comment}</p>}
        </div>
      </section>
      <div className="cc-table-wrap"><table className="cc-table exam-result-table">
        <caption className="sr-only">Problem results</caption>
        <thead><tr><th scope="col">Problem</th><th scope="col">Marks</th><th scope="col">Verdict</th><th scope="col">Hidden tests</th></tr></thead>
        <tbody>{data.problems.map((problem) => <tr key={problem.id}>
          <th scope="row">{problem.title}</th>
          <td>{markLabel(problem.awarded)} / {problem.marks}</td>
          <td>{problem.verdict ? <VerdictBadge verdict={problem.verdict} /> : <span className="muted">No submission</span>}</td>
          <td>{problem.hiddenTotal === null ? '—' : problem.hiddenPassed + ' / ' + problem.hiddenTotal}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </main>;
}
