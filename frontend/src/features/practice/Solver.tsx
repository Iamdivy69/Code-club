import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Bookmark, BookOpen, ChevronDown, Code2, FileText, History, Minus, Play, Plus, RotateCcw, Send, Settings2, Terminal,
} from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type { Layout } from 'react-resizable-panels';
import Editor from '@monaco-editor/react';
import type { editor as MonacoEditor } from 'monaco-editor';
import type {
  PracticeLanguage, PracticeReflectionRating, ProblemDetail, ProblemEvent, RunResult, Submission,
  SubmissionDetail, SubmissionResult, SubmitResult,
} from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { useTheme } from '../../app/theme';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Tabs } from '../../ui/Tabs';
import { EmptyState, ErrorState } from '../../ui/States';
import { EditorStatus, EditorialView, MAX_TEST_CASES, ResultConsole, StatementView, SubmissionsView, TestcaseConsole } from './solver-views';
import type { TestCaseDraft } from './solver-views';
import { buildInputObject, fieldsFromInput, inputParameterNames, parseExpectedOutput, rawInputError } from './solver-format';
import { editorTheme } from './monaco';
import './practice.css';

type WorkspaceTab = 'problem' | 'code' | 'results';
type ConsoleTab = 'testcase' | 'result';
type Attempt = { code: string; language: PracticeLanguage; key: string };
type PaneLayouts = { horizontal?: Layout; vertical?: Layout };
type EditorPrefs = { fontSize: number; tabSize: number };

const horizontalKeys = ['statement', 'work'];
const verticalKeys = ['editor', 'console'];
const editorPrefsKey = 'practice:editor:prefs';

function fromStorage(key: string, fallback: string) {
  try { return localStorage.getItem(key) ?? fallback; }
  catch { return fallback; }
}

function toStorage(key: string, value: string) {
  try { localStorage.setItem(key, value); }
  catch { /* The current session still works when storage is disabled. */ }
}

function sanitiseLayout(value: unknown, keys: string[]): Layout | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const entries = keys.map((key) => [key, Number(record[key])] as const);
  if (entries.some(([, number]) => !Number.isFinite(number) || number <= 0)) return undefined;
  return Object.fromEntries(entries) as Layout;
}

function readLayouts(key: string): PaneLayouts {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!raw || typeof raw !== 'object') return {};
    const record = raw as Record<string, unknown>;
    return {
      horizontal: sanitiseLayout(record.horizontal, horizontalKeys),
      vertical: sanitiseLayout(record.vertical, verticalKeys),
    };
  } catch {
    return {};
  }
}

function readEditorPrefs(defaultTabSize = 2): EditorPrefs {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(editorPrefsKey) ?? 'null');
    const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const fontSize = Number(record.fontSize);
    const tabSize = Number(record.tabSize);
    return {
      fontSize: Number.isFinite(fontSize) ? Math.min(22, Math.max(11, Math.round(fontSize))) : 14,
      tabSize: Number.isFinite(tabSize) && tabSize >= 1 && tabSize <= 8 ? Math.round(tabSize) : defaultTabSize,
    };
  } catch {
    return { fontSize: 14, tabSize: defaultTabSize };
  }
}

function useDesktop() {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const resize = () => setWide(list.matches);
    list.addEventListener('change', resize);
    return () => list.removeEventListener('change', resize);
  }, []);
  return wide;
}

function difficultyLabel(difficulty: ProblemDetail['difficulty']) {
  return difficulty.charAt(0) + difficulty.slice(1).toLowerCase();
}

/** Seed the testcase console from the problem's public cases. */
function initialTestCases(problem: ProblemDetail): TestCaseDraft[] {
  const names = inputParameterNames(problem.cases);
  const samples: TestCaseDraft[] = problem.cases.slice(0, 4).map((item) => ({
    id: 'sample-' + item.index,
    kind: 'sample',
    sampleIndex: item.index,
    fields: fieldsFromInput(item.input, names),
    rawInput: '',
    expected: item.expected,
  }));
  if (samples.length) return samples;
  return [{
    id: 'draft-0',
    kind: 'custom',
    fields: names.map((name) => ({ name, value: '' })),
    rawInput: '{}',
    expected: '',
  }];
}

function Workspace({ initial, event }: { initial: ProblemDetail; event: ProblemEvent }) {
  const { user } = useSession();
  useEffect(() => {
    if (user?.role !== 'STUDENT' || !initial.roadmapProblemIds?.length) return;
    void Promise.allSettled(initial.roadmapProblemIds.map((id) => api.patch('/practice/roadmap/problems/' + id + '/status',
      { status: 'IN_PROGRESS' })));
  }, [initial.roadmapProblemIds, user?.role]);
  const { theme } = useTheme();
  const desktop = useDesktop();
  const { competitionId, assessmentId, assignmentId } = event;
  const draftRoot = 'practice:draft:' + user?.id + ':' + initial.id + ':';
  const layoutStoreKey = 'practice:layout:' + (user?.id ?? 'anon') + ':' + initial.id;
  const [language, setLanguage] = useState<PracticeLanguage>(() => {
    const saved = fromStorage(draftRoot + 'selected', 'javascript');
    return initial.languages.find((choice) => choice.key === saved)?.key ?? initial.languages[0]?.key ?? 'javascript';
  });
  const languageInfo = initial.languages.find((choice) => choice.key === language);
  const starter = initial.starterCode[language] ?? '';
  const key = draftRoot + language;
  const [problem, setProblem] = useState(initial);
  const [code, setCode] = useState(() => fromStorage(key, starter));
  const [note, setNote] = useState(initial.note);
  const [studyMessage, setStudyMessage] = useState('');
  const [studyBusy, setStudyBusy] = useState(false);
  const [tab, setTab] = useState<WorkspaceTab>('problem');
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('testcase');
  const [testCases, setTestCases] = useState<TestCaseDraft[]>(() => initialTestCases(initial));
  const [activeCaseId, setActiveCaseId] = useState(() => initial.cases.length ? 'sample-' + initial.cases[0].index : 'draft-0');
  const customCaseSeq = useRef(0);
  const [testError, setTestError] = useState('');
  const [run, setRun] = useState<RunResult | null>(null);
  const [runKind, setRunKind] = useState<'run' | 'custom'>('run');
  const [submission, setSubmission] = useState<SubmissionResult | null>(null);
  const [history, setHistory] = useState<Submission[]>([]);
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'run' | 'custom' | 'submit' | null>(null);
  const pending = useRef<Attempt | null>(null);
  const [layouts, setLayouts] = useState<PaneLayouts>(() => readLayouts(layoutStoreKey));
  const [prefs, setPrefs] = useState<EditorPrefs>(() => readEditorPrefs(languageInfo?.indentSize ?? 2));
  const tabSizeCustomized = useRef(localStorage.getItem(editorPrefsKey + ':tab') === '1');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  // Debounce persistence so a keystroke does not synchronously hit localStorage.
  useEffect(() => {
    const timer = window.setTimeout(() => toStorage(key, code), 250);
    return () => window.clearTimeout(timer);
  }, [code, key]);
  const draftRef = useRef({ key, code });
  draftRef.current = { key, code };
  useEffect(() => () => { toStorage(draftRef.current.key, draftRef.current.code); }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => toStorage(layoutStoreKey, JSON.stringify(layouts)), 150);
    return () => window.clearTimeout(timer);
  }, [layouts, layoutStoreKey]);
  useEffect(() => {
    const timer = window.setTimeout(() => toStorage(editorPrefsKey, JSON.stringify(prefs)), 150);
    return () => window.clearTimeout(timer);
  }, [prefs]);

  useEffect(() => {
    if (desktop || tab !== 'code') return;
    const frame = window.requestAnimationFrame(() => editorRef.current?.layout());
    return () => window.cancelAnimationFrame(frame);
  }, [desktop, tab]);

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ submissions: Submission[] }>('/practice/submissions', { params: { slug: initial.slug, ...event }, signal: controller.signal })
      .then(({ data }) => setHistory((current) => [...current, ...data.submissions.filter((x) => !current.some((y) => y.id === x.id))]))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setHistoryError(errorMessage(failure, 'Could not load submission history.'));
      })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [initial.slug, event]);

  useEffect(() => {
    if (!settingsOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (settingsRef.current?.contains(target) || settingsTriggerRef.current?.contains(target)) return;
      setSettingsOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setSettingsOpen(false);
      settingsTriggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  function changeDraft(value: string) {
    setCode(value);
  }

  function selectLanguage(value: PracticeLanguage) {
    // Flush the current draft before switching keys; the debounce timer is cancelled by the key change.
    toStorage(key, code);
    setLanguage(value);
    setCode(fromStorage(draftRoot + value, initial.starterCode[value] ?? ''));
    if (!tabSizeCustomized.current) {
      const indent = initial.languages.find((choice) => choice.key === value)?.indentSize ?? 2;
      setPrefs((current) => ({ ...current, tabSize: indent }));
    }
    setRun(null);
    setSubmission(null);
    setError('');
    toStorage(draftRoot + 'selected', value);
  }

  function updateLayout(side: keyof PaneLayouts, layout: Layout) {
    setLayouts((current) => ({ ...current, [side]: layout }));
  }

  function updatePrefs(patch: Partial<EditorPrefs>) {
    if (patch.tabSize !== undefined) {
      tabSizeCustomized.current = true;
      localStorage.setItem(editorPrefsKey + ':tab', '1');
    }
    setPrefs((current) => ({ ...current, ...patch }));
  }

  function resetEditorPrefs() {
    tabSizeCustomized.current = false;
    localStorage.removeItem(editorPrefsKey + ':tab');
    setPrefs({ fontSize: 14, tabSize: languageInfo?.indentSize ?? 2 });
  }

  async function saveStudy(changes: { note?: string; saved?: boolean }) {
    setStudyBusy(true);
    setStudyMessage('');
    try {
      const { data } = await api.put<{ study: { note: string; saved: boolean } }>('/practice/study/problems/' + problem.slug, changes);
      setProblem((item) => ({ ...item, saved: data.study.saved }));
      setStudyMessage(changes.note !== undefined ? 'Note saved.' : data.study.saved ? 'Problem saved.' : 'Bookmark removed.');
    } catch (reason) { setStudyMessage(errorMessage(reason, 'Could not save your change.')); }
    finally { setStudyBusy(false); }
  }

  function requestKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'req-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function updateTestCase(id: string, patch: Partial<TestCaseDraft>) {
    setTestCases((rows) => rows.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function addTestCase() {
    if (testCases.length >= MAX_TEST_CASES) return;
    const source = testCases.find((item) => item.id === activeCaseId) ?? testCases[0];
    if (!source) return;
    customCaseSeq.current += 1;
    const next: TestCaseDraft = {
      id: 'custom-' + customCaseSeq.current,
      kind: 'custom',
      fields: source.fields.map((field) => ({ ...field })),
      rawInput: source.rawInput,
      expected: source.expected,
    };
    setTestCases([...testCases, next]);
    setActiveCaseId(next.id);
    setTestError('');
  }

  function removeTestCase(id: string) {
    const index = testCases.findIndex((item) => item.id === id);
    if (index < 0 || testCases[index]?.kind !== 'custom') return;
    const next = testCases.filter((item) => item.id !== id);
    setTestCases(next);
    if (activeCaseId === id) setActiveCaseId((next[Math.max(0, index - 1)] ?? next[0])?.id ?? '');
    setTestError('');
  }

  async function execute(action: 'run' | 'custom' | 'submit') {
    if (busy || !code.trim() || problem.executionPending) return;
    let testcases: Array<{ input: object; expectedOutput: unknown }> | undefined;
    if (action === 'custom') {
      setTestError('');
      const draft = testCases.find((item) => item.id === activeCaseId) ?? testCases[0];
      if (!draft) {
        setTestError('Add a test case first.');
        return;
      }
      let input: Record<string, unknown>;
      if (draft.fields.length) {
        const built = buildInputObject(draft.fields);
        if (!built.ok) {
          setTestError('Fix the highlighted parameter values before running.');
          return;
        }
        input = built.value;
      } else {
        const message = rawInputError(draft.rawInput);
        if (message) {
          setTestError(message);
          return;
        }
        input = JSON.parse(draft.rawInput) as Record<string, unknown>;
      }
      const expected = parseExpectedOutput(draft.expected);
      if (!expected.ok) {
        setTestError(expected.error);
        return;
      }
      testcases = [{ input, expectedOutput: expected.value }];
    }
    setRun(null);
    setRunKind(action === 'custom' ? 'custom' : 'run');
    setSubmission(null);
    setError('');
    setBusy(action);
    setConsoleTab('result');
    setTab('results');
    try {
      const body = { problemSlug: problem.slug, language, code, ...event };
      if (action !== 'submit') {
        const { data } = await api.post<RunResult>('/practice/judge/run', { ...body, testcases }, { timeout: 180_000 });
        setRun(data);
      } else {
        if (pending.current?.code !== code || pending.current.language !== language) pending.current = { code, language, key: requestKey() };
        const { data } = await api.post<SubmitResult>('/practice/judge/submit', { ...body, requestKey: pending.current.key }, { timeout: 180_000 });
        pending.current = null;
        setSubmission(data.submission);
        setProblem((value) => ({ ...value, status: data.solved ? 'SOLVED' : 'ATTEMPTED' }));
        setHistory((rows) => [data.submission, ...rows.filter((item) => item.id !== data.submission.id)].slice(0, 30));
      }
    } catch (failure) {
      setError(errorMessage(failure, 'Could not finish the request. Try again.'));
    } finally {
      setBusy(null);
    }
  }

  const executeRef = useRef(execute);
  executeRef.current = execute;
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      event.preventDefault();
      void executeRef.current(event.shiftKey ? 'submit' : 'run');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function refreshRating(id: string, reflectionRating: PracticeReflectionRating) {
    setSubmission((current) => current?.id === id ? { ...current, reflectionRating } : current);
    setDetail((current) => current?.id === id ? { ...current, reflectionRating } : current);
    setHistory((rows) => rows.map((row) => row.id === id ? { ...row, reflectionRating } : row));
  }

  async function showSource(id: string) {
    if (detail?.id === id) { setDetail(null); return; }
    setHistoryError('');
    try {
      const { data } = await api.get<{ submission: SubmissionDetail }>('/practice/submissions/' + id, { params: event });
      setDetail(data.submission);
    } catch (failure) {
      setHistoryError(errorMessage(failure, 'Could not open this submission.'));
    }
  }

  const backTo = competitionId ? '/practice/competitions/' + competitionId : assessmentId || assignmentId ? '/practice/placement' : '/practice';
  const backLabel = competitionId ? 'Competition' : assessmentId ? 'Skills test' : assignmentId ? 'Class assignments' : 'Problems';
  const canRun = !busy && Boolean(code.trim()) && !problem.executionPending;

  const statement: ReactNode = (
    <StatementView
      problem={problem}
      note={note}
      onNoteChange={setNote}
      noteBusy={studyBusy}
      noteMessage={studyMessage}
      onSaveNote={() => void saveStudy({ note })}
      showHints={!assessmentId && !problem.contestOnly}
      showInterview={!assessmentId && !competitionId && !problem.contestOnly}
    />
  );
  const editorial: ReactNode = <EditorialView problem={problem} />;
  const submissions: ReactNode = (
    <SubmissionsView
      history={history}
      loading={historyLoading}
      error={historyError}
      detail={detail}
      onOpen={(id) => void showSource(id)}
      onSaved={refreshRating}
      event={event}
    />
  );
  const leftPane = (
    <div className="solver-left">
      <Tabs
        ariaLabel="Problem views"
        defaultValue="description"
        items={[
          { id: 'description', label: <><FileText size={14} aria-hidden="true" /> Description</>, content: statement },
          { id: 'editorial', label: <><BookOpen size={14} aria-hidden="true" /> Editorial</>, content: editorial },
          { id: 'submissions', label: <><History size={14} aria-hidden="true" /> Submissions{history.length > 0 && <span className="tab-count">{history.length}</span>}</>, content: submissions },
        ]}
        panelClassName="solver-left-panel"
        data-testid="solver-view-tabs"
      />
    </div>
  );
  const editorPane = (
    <div className="solver-editor-pane">
      <div className="editor-toolbar">
        <div className="editor-toolbar__group">
          <Code2 size={16} aria-hidden="true" className="muted" />
          <span className="editor-language-wrap">
            <select
              className="editor-language"
              aria-label="Editor language"
              value={language}
              disabled={Boolean(busy)}
              onChange={(event) => selectLanguage(event.target.value as PracticeLanguage)}
            >
              {problem.languages.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </span>
          <IconButton
            label="Reset draft"
            size="sm"
            disabled={Boolean(busy)}
            onClick={() => { if (code === starter || confirm('Replace the current draft with the starter code?')) changeDraft(starter); }}
          >
            <RotateCcw size={16} />
          </IconButton>
        </div>
        <div className="editor-toolbar__group">
          <IconButton
            ref={settingsTriggerRef}
            label="Editor settings"
            size="sm"
            aria-expanded={settingsOpen}
            aria-controls="editor-settings-panel"
            onClick={() => setSettingsOpen((value) => !value)}
            data-testid="editor-settings-trigger"
          >
            <Settings2 size={16} />
          </IconButton>
        </div>
        {settingsOpen && (
          <div className="editor-settings" ref={settingsRef} id="editor-settings-panel" role="group" aria-label="Editor settings" data-testid="editor-settings">
            <div className="editor-settings__row">
              <span className="editor-settings__label"><strong>Font size</strong><span>Editor text size</span></span>
              <div className="stepper" role="group" aria-label="Font size">
                <button type="button" aria-label="Decrease font size" disabled={prefs.fontSize <= 11} onClick={() => updatePrefs({ fontSize: prefs.fontSize - 1 })}><Minus size={14} /></button>
                <output aria-live="polite">{prefs.fontSize}</output>
                <button type="button" aria-label="Increase font size" disabled={prefs.fontSize >= 22} onClick={() => updatePrefs({ fontSize: prefs.fontSize + 1 })}><Plus size={14} /></button>
              </div>
            </div>
            <div className="editor-settings__row">
              <span className="editor-settings__label"><strong>Tab size</strong><span>Spaces per indent</span></span>
              <select aria-label="Tab size" value={prefs.tabSize} onChange={(event) => updatePrefs({ tabSize: Number(event.target.value) })}>
                {[2, 4, 8].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </div>
            <Button size="sm" variant="ghost" className="editor-settings__reset" onClick={resetEditorPrefs}>Reset editor settings</Button>
          </div>
        )}
      </div>
      <div className="editor-container">
        <Editor
          height="100%"
          language={languageInfo?.editor ?? 'javascript'}
          path={key}
          value={code}
          theme={editorTheme(theme)}
          onChange={(value) => changeDraft(value ?? '')}
          onMount={(editor) => { editorRef.current = editor; }}
          options={{
            automaticLayout: true,
            minimap: { enabled: false },
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: prefs.fontSize,
            tabSize: prefs.tabSize,
            padding: { top: 14 },
            readOnly: Boolean(busy),
            ariaLabel: (languageInfo?.label ?? 'Code') + ' solution',
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            cursorSmoothCaretAnimation: 'on',
            renderLineHighlight: 'line',
            lineNumbersMinChars: 3,
            glyphMargin: false,
            overviewRulerBorder: false,
            hideCursorInOverviewRuler: true,
            scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          }}
        />
      </div>
    </div>
  );
  const consolePane = (
    <div className="solver-console-pane">
      <Tabs
        ariaLabel="Test and result console"
        value={consoleTab}
        onChange={(id) => setConsoleTab(id as ConsoleTab)}
        items={[
          {
            id: 'testcase',
            label: <><FileText size={14} aria-hidden="true" /> Testcase</>,
            content: (
              <TestcaseConsole
                cases={testCases}
                activeId={activeCaseId}
                error={testError}
                busy={Boolean(busy)}
                executionPending={Boolean(problem.executionPending)}
                hasCode={Boolean(code.trim())}
                onSelect={setActiveCaseId}
                onFieldsChange={(id, fields) => updateTestCase(id, { fields })}
                onRawInputChange={(id, rawInput) => updateTestCase(id, { rawInput })}
                onExpectedChange={(id, expected) => updateTestCase(id, { expected })}
                onAddCase={addTestCase}
                onRemoveCase={removeTestCase}
                onRun={() => void execute('custom')}
              />
            ),
          },
          {
            id: 'result',
            label: <><Terminal size={14} aria-hidden="true" /> Result</>,
            content: (
              <ResultConsole
                run={run}
                runKind={runKind}
                submission={submission}
                busy={busy}
                error={error}
                executionPending={Boolean(problem.executionPending)}
                event={event}
                onSaved={refreshRating}
              />
            ),
          },
        ]}
        panelClassName="solver-console-panel"
        data-testid="solver-console-tabs"
      />
    </div>
  );

  return (
    <main className="solver-workspace" data-testid="solver">
      <header className="solver-workspace__header">
        <div className="solver-workspace__lead">
          <Link className="back-link" to={backTo} aria-label={backLabel}><ArrowLeft size={17} aria-hidden="true" /><span>{backLabel}</span></Link>
          <div className="solver-workspace__title">
            <strong>{problem.title}</strong>
            <span>{problem.topic} · {difficultyLabel(problem.difficulty)}{problem.status === 'SOLVED' ? ' · Solved' : ''}</span>
          </div>
        </div>
        <div className="solver-workspace__actions">
          <EditorStatus busy={busy} />
          {!problem.contestOnly && (
            <IconButton
              label={problem.saved ? 'Remove bookmark' : 'Bookmark problem'}
              aria-pressed={problem.saved}
              disabled={studyBusy}
              onClick={() => void saveStudy({ saved: !problem.saved })}
              className="solver-bookmark"
            >
              <Bookmark size={18} fill={problem.saved ? 'currentColor' : 'none'} />
            </IconButton>
          )}
          <Button
            variant="secondary"
            icon={<Play size={15} />}
            onClick={() => void execute('run')}
            disabled={!canRun}
            aria-keyshortcuts="Control+Enter"
            title={problem.executionPending ? 'The code runner is unavailable right now.' : 'Run examples (Ctrl+Enter)'}
            data-testid="run-button"
          >
            Run
          </Button>
          <Button
            variant="primary"
            icon={<Send size={15} />}
            onClick={() => void execute('submit')}
            disabled={!canRun}
            aria-keyshortcuts="Control+Shift+Enter"
            title={problem.executionPending ? 'The code runner is unavailable right now.' : 'Submit (Ctrl+Shift+Enter)'}
            data-testid="submit-button"
          >
            Submit
          </Button>
        </div>
      </header>
      {problem.executionPending && (
        <div className="solver-unavailable" role="status">
          <Terminal size={16} aria-hidden="true" />
          <p><strong>Code runner unavailable.</strong> You can still read, edit and save your draft. Check back later to run or submit.</p>
        </div>
      )}
      <div className="solver-workspace__body">
        {desktop ? (
          <Group
            orientation="horizontal"
            className="solver-panels"
            defaultLayout={layouts.horizontal}
            onLayoutChanged={(layout) => updateLayout('horizontal', layout)}
          >
            <Panel id="statement" defaultSize="42%" minSize="26%">{leftPane}</Panel>
            <Separator className="resize-handle vertical" aria-label="Resize problem and code panes" />
            <Panel id="work" minSize="32%">
              <Group
                orientation="vertical"
                defaultLayout={layouts.vertical}
                onLayoutChanged={(layout) => updateLayout('vertical', layout)}
              >
                <Panel id="editor" defaultSize="60%" minSize="30%">{editorPane}</Panel>
                <Separator className="resize-handle horizontal" aria-label="Resize editor and results" />
                <Panel id="console" minSize="18%">{consolePane}</Panel>
              </Group>
            </Panel>
          </Group>
        ) : (
          <>
            <nav className="mobile-tabs" aria-label="Workspace panes">
              <button type="button" aria-pressed={tab === 'problem'} onClick={() => setTab('problem')}><FileText size={15} aria-hidden="true" /> Problem</button>
              <button type="button" aria-pressed={tab === 'code'} onClick={() => setTab('code')}><Code2 size={15} aria-hidden="true" /> Code</button>
              <button type="button" aria-pressed={tab === 'results'} onClick={() => setTab('results')}><Terminal size={15} aria-hidden="true" /> Results</button>
            </nav>
            <div className="solver-mobile-panels">
              <div hidden={tab !== 'problem'}>{leftPane}</div>
              <div hidden={tab !== 'code'}>{editorPane}</div>
              <div hidden={tab !== 'results'}>{consolePane}</div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function Solver({ initial }: { initial?: ProblemDetail }) {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const competitionId = params.get('competition') ?? undefined;
  const assessmentId = params.get('assessment') ?? undefined;
  const assignmentId = params.get('assignment') ?? undefined;
  const event = useMemo(() => ({ competitionId, assessmentId, assignmentId }), [competitionId, assessmentId, assignmentId]);
  const key = JSON.stringify([slug, event]);
  if (initial && initial.slug === slug && !competitionId && !assessmentId && !assignmentId) {
    return <Workspace key={key} initial={initial} event={event} />;
  }
  return <LoadProblem key={key} slug={slug ?? ''} event={event} />;
}

function LoadProblem({ slug, event }: { slug: string; event: ProblemEvent }) {
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get<{ problem: ProblemDetail }>('/practice/problems/' + encodeURIComponent(slug), { signal: controller.signal, params: event })
      .then(({ data }) => setProblem(data.problem))
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(errorMessage(reason, 'Could not load the practice problem.')); });
    return () => controller.abort();
  }, [slug, retry, event]);
  if (error) {
    return (
      <main className="solver-status-page">
        <ErrorState
          title="The problem did not load"
          message={error}
          onRetry={() => { setError(''); setRetry((value) => value + 1); }}
          data-testid="solver-error"
        />
        <Link className="back-link" to="/practice"><ArrowLeft size={16} aria-hidden="true" />Back to problems</Link>
      </main>
    );
  }
  if (!problem) {
    return (
      <main className="solver-status-page" role="status" aria-live="polite">
        <EmptyState title="Loading problem…" description="Fetching the statement, starter code and examples." icon={<Code2 size={20} />} />
      </main>
    );
  }
  return <Workspace initial={problem} event={event} />;
}
