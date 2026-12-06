import { useEffect, useRef, useState, type FormEvent } from 'react';
import Editor from '@monaco-editor/react';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock3, History, Info, MessagesSquare, Play } from 'lucide-react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import type { MockInterview, MockInterviewList, PracticeLanguage, ProblemDetail } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { useTheme } from '../../app/theme';
import { Badge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { slugUrl, useResource } from '../platform/resource';
import { editorTheme } from './monaco';
import './practice.css';
import '../platform/learner.css';

const base = '/practice/interviews';
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const statusTone: Record<MockInterview['status'], BadgeTone> = { ACTIVE: 'success', COMPLETED: 'accent', EXPIRED: 'neutral' };
const statusLabel: Record<MockInterview['status'], string> = { ACTIVE: 'Active', COMPLETED: 'Completed', EXPIRED: 'Expired' };

function formatTime(milliseconds: number) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

function InterviewFacts({ items }: { items: Array<{ title: string; detail: string }> }) {
  return <div className="mi-facts" role="group" aria-label="Interview format">
    {items.map((item) => <div className="mi-fact" key={item.title}><strong>{item.title}</strong><span>{item.detail}</span></div>)}
  </div>;
}

const historyFacts = [
  { title: '45 minutes', detail: 'Timer starts when you open the room.' },
  { title: 'Follow-ups', detail: 'The interviewer asks about your approach.' },
  { title: 'Saved', detail: 'Transcripts stay on your account.' },
];
const startFacts = [
  { title: '45:00', detail: 'Timer starts in the room' },
  { title: 'Follow-ups', detail: 'The interviewer asks why' },
  { title: 'Transcript', detail: 'Saved for later review' },
];

function InterviewHistory() {
  const { data, error, reload } = useResource<MockInterviewList>(base);
  const active = data?.sessions.filter((item) => item.status === 'ACTIVE').length ?? 0;
  return <main className="learn-page" data-testid="interviews-page">
    <PageHeader
      title="Mock interviews"
      subtitle="Practise explaining your approach under a 45-minute timer, with follow-up questions and a saved transcript."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Mock interviews' }]}
      actions={<Link className="cc-btn cc-btn--primary" to="/practice">Choose a problem</Link>}
    />
    {error
      ? <ErrorState title="Interview history could not load" message={error} onRetry={reload} />
      : !data
        ? <><section className="learn-card" aria-hidden="true"><Skeleton width="36%" height={18} /><Skeleton width="100%" height={52} /><Skeleton width="100%" height={52} /></section><p className="sr-only" role="status">Loading interviews…</p></>
        : <>
          {!data.enabled && <div className="mi-notice" role="status">
            <Info size={16} aria-hidden="true" />
            <p>Mock interviews are unavailable until a coaching provider is configured. Your interview history and transcripts stay available.</p>
          </div>}
          <InterviewFacts items={historyFacts} />
          <section className="learn-card" aria-labelledby="interview-list-title">
            <div className="learn-section-head">
              <div>
                <h2 id="interview-list-title"><History size={18} aria-hidden="true" /> Your interviews</h2>
                <p>{active > 0 ? `${active} session ${active === 1 ? 'is' : 'are'} still open.` : 'Completed and expired sessions stay here for review.'}</p>
              </div>
              {data.sessions.length > 0 && <Badge tone="neutral">{data.sessions.length}</Badge>}
            </div>
            {data.sessions.length === 0
              ? <EmptyState
                title="No interviews yet"
                description="Open a Practice problem and choose Mock interview to start your first 45-minute session."
                icon={<MessagesSquare size={20} />}
                action={<Link className="cc-btn cc-btn--secondary" to="/practice">Browse problems</Link>}
              />
              : <div className="mi-list">
                {data.sessions.map((item) => <div className="mi-row" key={item.id}>
                  <span className={'mi-row__icon' + (item.status === 'ACTIVE' ? ' mi-row__icon--active' : '')} aria-hidden="true">
                    {item.status === 'ACTIVE' ? <Play size={17} /> : <MessagesSquare size={17} />}
                  </span>
                  <div className="mi-row__main">
                    <Link to={base + '/' + item.id}>{item.title}</Link>
                    <p>{date.format(new Date(item.startedAt))} · {item.questions} {item.questions === 1 ? 'question' : 'questions'}</p>
                  </div>
                  <div className="mi-row__side">
                    <Badge tone={statusTone[item.status]} dot>{statusLabel[item.status]}</Badge>
                    <Link className="learn-link" to={base + '/' + item.id}>{item.status === 'ACTIVE' ? 'Resume' : 'Open'}<ArrowRight size={14} aria-hidden="true" /></Link>
                  </div>
                </div>)}
              </div>}
          </section>
        </>}
  </main>;
}

function StartInterview({ slug }: { slug: string }) {
  const { data, error } = useResource<MockInterviewList>(base);
  const exercise = useResource<{ problem: ProblemDetail }>('/practice/problems/' + encodeURIComponent(slug));
  const problem = exercise.data?.problem;
  const navigate = useNavigate();
  const requestKey = useRef('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const active = data?.sessions.find((item) => item.status === 'ACTIVE');

  async function start() {
    setBusy(true);
    setFailure('');
    try {
      requestKey.current ||= crypto.randomUUID();
      const { data } = await api.post<MockInterview>(base + '/start', { slug, requestKey: requestKey.current });
      navigate(base + '/' + data.id);
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not start the interview.'));
    } finally { setBusy(false); }
  }

  return <main className="learn-page" data-testid="interview-start">
    <PageHeader
      title="Mock interview"
      subtitle="A timed conversation about one problem: explain the approach, write code, then answer follow-ups."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Mock interviews', to: base }, { label: 'Start' }]}
      actions={<Link className="cc-btn cc-btn--secondary" to={base}>Interview history</Link>}
    />
    <section className="learn-card" aria-labelledby="interview-start-title">
      <div className="learn-section-head">
        <div>
          <h2 id="interview-start-title">{problem?.title ?? 'Start an interview'}</h2>
          <p>{problem ? `${problem.topic} · ${problem.difficulty.toLowerCase()}` : 'Choose a public Practice problem to begin.'}</p>
        </div>
        {problem && <Badge tone="accent">45 minutes</Badge>}
      </div>
      <InterviewFacts items={startFacts} />
      <p className="learn-muted">Explain your approach, write a solution, and answer follow-up questions. You can end the session at any time and review the transcript afterwards.</p>
      {active
        ? <div className="learn-inline"><Link className="cc-btn cc-btn--primary" to={base + '/' + active.id}>Resume active interview<ArrowRight size={15} aria-hidden="true" /></Link></div>
        : <>
          {data && !data.enabled && <p className="learn-muted">Mock interviews need a configured coaching provider.</p>}
          {data && !data.eligible && <p className="learn-muted">An active Practice membership is required.</p>}
          {problem?.contestOnly && <p className="learn-muted">Choose a public Practice problem for a mock interview.</p>}
          <div className="learn-inline">
            <Button variant="primary" size="lg" disabled={busy || !data?.eligible || !data?.enabled || !problem || Boolean(problem.contestOnly)}
              onClick={() => void start()}>Start 45-minute interview</Button>
          </div>
        </>}
      <div className="learn-inline"><Link className="learn-link" to={slugUrl(slug)}>Back to problem</Link></div>
      {(failure || error || exercise.error) && <p role="alert" className="error">{failure || error || exercise.error}</p>}
    </section>
  </main>;
}

function draft(key: string, alternative: string) {
  try { return localStorage.getItem(key) ?? alternative; }
  catch { return alternative; }
}

function InterviewRoom({ session, reload }: { session: MockInterview; reload(): void }) {
  const { theme } = useTheme();
  const { user } = useSession();
  const draftPrefix = 'practice:interview:' + user?.id + ':' + session.id + ':';
  const [language, setLanguage] = useState<PracticeLanguage>(() => {
    const saved = draft(draftPrefix + 'language', '');
    return session.problem.languages.find((item) => item.key === saved)?.key ?? session.problem.languages[0]!.key;
  });
  const [code, setCode] = useState(() => draft(draftPrefix + language, session.problem.starterCode[language] ?? ''));
  const [answer, setAnswer] = useState('');
  const [shareCode, setShareCode] = useState(false);
  const [operation, setOperation] = useState<'answer' | 'finish' | null>(null);
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState(() => Date.parse(session.expiresAt) - Date.parse(session.serverNow));
  const pendingAnswer = useRef<{ key: string; data: string } | null>(null);
  const languageChoice = session.problem.languages.find((item) => item.key === language);
  const expired = session.status === 'EXPIRED' || (session.status === 'ACTIVE' && remaining <= 0);
  const active = session.status === 'ACTIVE' && !expired;

  useEffect(() => {
    if (session.status !== 'ACTIVE') return;
    const receivedAt = performance.now();
    const initial = Date.parse(session.expiresAt) - Date.parse(session.serverNow);
    const update = () => {
      const left = Math.max(0, initial - (performance.now() - receivedAt));
      setRemaining(left);
      if (!left) window.clearInterval(timer);
    };
    const timer = window.setInterval(update, 500);
    update();
    return () => window.clearInterval(timer);
  }, [session.expiresAt, session.serverNow, session.status]);

  function saveDraft(value: string) {
    setCode(value);
    try { localStorage.setItem(draftPrefix + language, value); } catch { /* Keep the editor usable without storage. */ }
  }

  function changeLanguage(value: PracticeLanguage) {
    setLanguage(value);
    setCode(draft(draftPrefix + value, session.problem.starterCode[value] ?? ''));
    try { localStorage.setItem(draftPrefix + 'language', value); } catch { /* Keep the language selection in this session. */ }
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation || !active || !answer.trim()) return;
    if (shareCode && code.length > 20_000) { setError('Use up to 20,000 characters when sharing code.'); return; }
    const input = { answer: answer.trim(), ...(shareCode && { currentCode: code, language }) };
    const data = JSON.stringify(input);
    if (pendingAnswer.current?.data !== data) pendingAnswer.current = { key: crypto.randomUUID(), data };
    setOperation('answer');
    setError('');
    try {
      await api.post(base + '/' + session.id + '/answer', { ...input, requestKey: pendingAnswer.current.key }, { timeout: 55_000 });
      pendingAnswer.current = null;
      setAnswer('');
    } catch (reason) {
      setError(errorMessage(reason, 'Could not get a follow-up.'));
    } finally {
      reload();
      setOperation(null);
    }
  }

  async function finish() {
    if (operation || !active || !window.confirm('End this interview and save the summary?')) return;
    setOperation('finish');
    setError('');
    try {
      await api.post(base + '/' + session.id + '/finish');
      reload();
    } catch (reason) { setError(errorMessage(reason, 'Could not finish the interview.')); }
    finally { setOperation(null); }
  }

  return <main className="learn-page" data-testid="interview-room">
    <div className="mi-session-bar">
      <div className="mi-session-bar__lead">
        <Link className="learn-link" to={base}><ArrowLeft size={14} aria-hidden="true" /> Interviews</Link>
        <div className="mi-session-bar__title">
          <h1>{session.title}</h1>
          <span>Mock interview · {session.difficulty.toLowerCase()}</span>
        </div>
      </div>
      <div className="learn-inline">
        {active && <span className={'mi-timer' + (remaining <= 300_000 ? ' mi-timer--low' : '')} aria-label="Time remaining">
          <Clock3 size={15} aria-hidden="true" /> {formatTime(remaining)}
        </span>}
        {!active && <Badge tone={expired ? 'neutral' : statusTone[session.status]} dot>{expired ? 'Expired' : statusLabel[session.status]}</Badge>}
        {active && <Button variant="secondary" size="sm" disabled={Boolean(operation)} onClick={() => void finish()}>End interview</Button>}
      </div>
    </div>
    {active ? <>
      <section className="learn-card">
        <details className="analytics-details">
          <summary>Problem statement</summary>
          <div className="mi-statement">
            <p>{session.problem.description}</p>
            {!!session.problem.constraints.length && <ul>{session.problem.constraints.map((line, index) => <li key={index}>{line}</li>)}</ul>}
            {session.problem.cases.map((item) => <section className="example-block" key={item.index}>
              <header className="example-block__head"><strong>Example {item.index + 1}</strong></header>
              <div className="example-block__rows">
                <div className="example-block__row"><span className="example-block__label">Input</span><pre>{item.input}</pre></div>
                <div className="example-block__row"><span className="example-block__label">Output</span><pre>{item.comparison === 'weighted-indices' ? 'Draw frequencies proportional to the weights' : item.expected}</pre></div>
              </div>
            </section>)}
          </div>
        </details>
      </section>
      <div className="mi-workspace">
        <section className="learn-card" aria-labelledby="editor-title">
          <div className="learn-section-head">
            <div><h2 id="editor-title">Code editor</h2><p>Draft your solution; share it with the interviewer when useful.</p></div>
          </div>
          <label className="learn-field"><span>Interview language</span>
            <select value={language} onChange={(event) => changeLanguage(event.target.value as PracticeLanguage)}>
              {session.problem.languages.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>
          <div className="mi-editor">
            <Editor height="100%" path={draftPrefix + language} language={languageChoice?.editor ?? 'javascript'}
              value={code} theme={editorTheme(theme)} onChange={(value) => saveDraft(value ?? '')}
              options={{ automaticLayout: true, minimap: { enabled: false }, fontFamily: 'JetBrains Mono, monospace', fontSize: 14,
                tabSize: languageChoice?.indentSize, ariaLabel: 'Interview solution', scrollBeyondLastLine: false }} />
          </div>
        </section>
        <section className="learn-card feature-card" aria-labelledby="interviewer-title">
          <div className="learn-section-head">
            <div><h2 id="interviewer-title">AI interviewer</h2><p>Explain the approach, then answer the follow-up.</p></div>
            <Badge tone="violet" size="sm">Coach</Badge>
          </div>
          <div className="mi-transcript" aria-live="polite">
            {!session.turns.length || session.turns[0]?.position === 1 ? <div className="mi-bubble"><strong>Interviewer</strong><p>How would you approach this problem?</p></div> : null}
            {session.turns.map((turn) => <div className="mi-exchange" key={turn.position}>
              <div className="mi-bubble mi-bubble--you"><strong>You</strong><p>{turn.answer}</p></div>
              <div className="mi-bubble"><strong>Interviewer</strong><p>{turn.question}</p></div>
            </div>)}
          </div>
          <form className="mi-compose" onSubmit={(event) => void submitAnswer(event)}>
            <label className="learn-field"><span>Your answer</span><textarea value={answer} maxLength={4000} rows={4} onChange={(event) => setAnswer(event.target.value)}
              disabled={Boolean(operation)} required /></label>
            <label className="cc-check"><input type="checkbox" checked={shareCode} onChange={(event) => setShareCode(event.target.checked)}
              disabled={Boolean(operation)} /><span className="cc-check__text">Include current code</span></label>
            <p className="pf-note">Your answer and any code you include go to the coaching provider. Answers and follow-up questions are saved in your transcript.</p>
            <div className="learn-inline">
              <Button type="submit" variant="primary" loading={operation === 'answer'} disabled={Boolean(operation) || !answer.trim()}>
                {operation === 'answer' ? 'Waiting for follow-up…' : 'Send answer'}
              </Button>
            </div>
          </form>
        </section>
      </div>
    </> : <section className="learn-card mi-done" aria-labelledby="interview-done-title">
      <span className="mi-row__icon mi-row__icon--active" aria-hidden="true"><CheckCircle2 size={19} /></span>
      <h2 id="interview-done-title">{expired ? 'Interview time expired' : 'Interview complete'}</h2>
      <div className="mi-done__stats">
        <span><strong>{session.questions}</strong> {session.questions === 1 ? 'question' : 'questions'}</span>
        <span><strong>{formatTime(expired ? Date.parse(session.expiresAt) - Date.parse(session.startedAt) : session.usedMs)}</strong> used</span>
        <span><strong>{session.turns.length}</strong> exchanges</span>
      </div>
      <p className="learn-muted">The transcript is saved on your account. Review it, then return to the problem to keep practising.</p>
      <div className="learn-inline">
        <Link className="cc-btn cc-btn--secondary" to={slugUrl(session.slug)}>Back to problem</Link>
        <Link className="cc-btn cc-btn--ghost" to={base}>Interview history</Link>
      </div>
      {!!session.turns.length && <details className="analytics-details">
        <summary>View transcript</summary>
        <div className="mi-transcript">{session.turns.map((turn) => <div className="mi-exchange" key={turn.position}>
          <div className="mi-bubble mi-bubble--you"><strong>You</strong><p>{turn.answer}</p></div>
          <div className="mi-bubble"><strong>Interviewer</strong><p>{turn.question}</p></div>
        </div>)}</div>
      </details>}
    </section>}
    {error && <p className="error" role="alert">{error}</p>}
  </main>;
}

function SavedInterview({ id }: { id: string }) {
  const { data, error, reload } = useResource<MockInterview>(base + '/' + encodeURIComponent(id));
  if (!data) return <main className="learn-page">
    {error ? <ErrorState title="Interview could not load" message={error} onRetry={reload} /> : <>
      <section className="learn-card" aria-hidden="true"><Skeleton width="42%" height={22} /><Skeleton width="100%" height={120} /></section>
      <p className="sr-only" role="status">Loading interview…</p>
    </>}
    <Link className="learn-link" to={base}>Interview history</Link>
  </main>;
  return <>{error && <p className="error" role="alert">{error} <button className="button" onClick={reload}>Retry update</button></p>}<InterviewRoom key={data.id} session={data} reload={reload} /></>;
}

function StartRoute() {
  const { slug = '' } = useParams();
  return <StartInterview key={slug} slug={slug} />;
}

function SavedRoute() {
  const { id = '' } = useParams();
  return <SavedInterview key={id} id={id} />;
}

export default function MockInterviews() {
  return <Routes>
    <Route index element={<InterviewHistory />} />
    <Route path="start/:slug" element={<StartRoute />} />
    <Route path="start" element={<main className="learn-page"><EmptyState title="Select a problem to start" description="Open a Practice problem and choose Mock interview." action={<Link className="cc-btn cc-btn--primary" to="/practice">Practice problems</Link>} /></main>} />
    <Route path=":id" element={<SavedRoute />} />
    <Route path="*" element={<main className="learn-page"><EmptyState title="Interview page not found" description="The link may be old, or the session was removed." action={<Link className="cc-btn cc-btn--secondary" to={base}>Interview history</Link>} /></main>} />
  </Routes>;
}
