import { Link } from 'react-router-dom';
import {
  CheckCircle2, ExternalLink, FlaskConical, History, Lightbulb, LockKeyhole, MessageSquareCode, Plus,
  ShieldCheck, TerminalSquare, X, XCircle,
} from 'lucide-react';
import type {
  PracticeCase, PracticeReflectionRating, ProblemDetail, ProblemEvent, RunResult,
  Submission, SubmissionDetail, SubmissionResult, PracticeVerdict,
} from '../../../../shared/src/types/practice';
import { Badge, DifficultyBadge, VerdictBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/States';
import { Spinner } from '../../ui/Spinner';
import { cx } from '../../ui/utils';
import { practiceLanguageLabels } from './Catalogue';
import { expectedError, fieldError, formatExampleInput, formatExampleOutput, rawInputError } from './solver-format';
import type { ParameterField } from './solver-format';
import { SubmissionReflection } from './SubmissionReflection';
import { SolverHints } from './SolverHints';

type VerdictTone = 'success' | 'danger' | 'warning' | 'violet' | 'orange' | 'pink';

export const MAX_TEST_CASES = 10;

export type TestCaseDraft = {
  id: string;
  kind: 'sample' | 'custom';
  sampleIndex?: number;
  fields: ParameterField[];
  rawInput: string;
  expected: string;
};

export function verdictTone(verdict: PracticeVerdict): VerdictTone {
  if (verdict === 'Accepted') return 'success';
  if (verdict === 'Wrong Answer') return 'danger';
  if (verdict === 'Time Limit Exceeded') return 'warning';
  if (verdict === 'Memory Limit Exceeded') return 'violet';
  if (verdict === 'Runtime Error') return 'orange';
  return 'pink';
}

export function expectedLabel(test: PracticeCase) {
  return test.comparison === 'weighted-indices' ? 'Draw frequencies proportional to the weights' : formatExampleOutput(test.expected);
}

function isRunnerUnavailable(message: string) {
  return /runner|unavailable|not configured|not available/i.test(message);
}

function runErrorTitle(message: string) {
  return isRunnerUnavailable(message) ? 'Code runner unavailable' : 'Could not run';
}

function paragraphs(text: string) {
  return text.split(/\n{2,}/).map((line) => line.trim()).filter(Boolean);
}

/* -------------------------------------------------------------------------- */
/* Description                                                                 */
/* -------------------------------------------------------------------------- */
export interface StatementViewProps {
  problem: ProblemDetail;
  note: string;
  onNoteChange(value: string): void;
  noteBusy: boolean;
  noteMessage: string;
  onSaveNote(): void;
  showHints: boolean;
  showInterview: boolean;
}

export function StatementView({ problem, note, onNoteChange, noteBusy, noteMessage, onSaveNote, showHints, showInterview }: StatementViewProps) {
  return (
    <article className="statement-doc" aria-label="Problem description">
      <div className="statement-doc__meta">
        <span className="problems-topic">{problem.topic}</span>
        <DifficultyBadge difficulty={problem.difficulty} />
        {problem.status === 'SOLVED' && <Badge tone="success" size="sm" icon={<CheckCircle2 size={12} aria-hidden="true" />}>Solved</Badge>}
        {problem.executionPending && <Badge tone="neutral" size="sm">Read &amp; edit</Badge>}
        {!problem.contestOnly && problem.publicReading !== false && (
          <a className="statement-doc__offline" href={'/practice-reading/?slug=' + encodeURIComponent(problem.slug)} target="_blank" rel="noreferrer">
            <ExternalLink size={12} aria-hidden="true" /> Offline copy
          </a>
        )}
      </div>
      <h1>{problem.title}</h1>
      {paragraphs(problem.description).map((line, index) => <p className="statement-doc__lede" key={index}>{line}</p>)}

      <h2>Examples</h2>
      {problem.examples
        ? problem.examples.map((item, index) => (
          <section className="example-block" key={index}>
            <header className="example-block__head"><strong>Example {index + 1}</strong></header>
            <div className="example-block__rows">
              <div className="example-block__row"><span className="example-block__label">Input</span><pre>{formatExampleInput(item.input)}</pre></div>
              <div className="example-block__row"><span className="example-block__label">Output</span><pre>{formatExampleOutput(item.output)}</pre></div>
            </div>
            {item.explanation && <p className="example-block__note">{item.explanation}</p>}
          </section>
        ))
        : problem.cases.map((item) => (
          <section className="example-block" key={item.index}>
            <header className="example-block__head"><strong>Case {item.index + 1}</strong></header>
            <div className="example-block__rows">
              <div className="example-block__row"><span className="example-block__label">Input</span><pre>{formatExampleInput(item.input)}</pre></div>
              <div className="example-block__row"><span className="example-block__label">Output</span><pre>{expectedLabel(item)}</pre></div>
            </div>
          </section>
        ))}

      <h2>Constraints</h2>
      <ul className="constraint-list">{problem.constraints.map((line) => <li key={line}>{line}</li>)}</ul>

      {problem.hints.length > 0 && !problem.hintsLocked && !problem.contestOnly && (
        <>
          <h2>Hints</h2>
          <div className="hint-list">
            {problem.hints.map((hint, index) => (
              <details className="hint-item" key={index}>
                <summary><span>Hint {index + 1}</span></summary>
                <div className="hint-item__body"><p>{hint}</p></div>
              </details>
            ))}
          </div>
        </>
      )}

      {showHints && <SolverHints key={problem.slug} slug={problem.slug} />}

      <div className="statement-doc__footer">
        {!problem.contestOnly && (
          <section className="statement-doc__note">
            <label htmlFor="personal-note">Your notes</label>
            <textarea id="personal-note" maxLength={10000} value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="Keep a thought for the next attempt…" />
            <div className="statement-doc__note-actions">
              <Button size="sm" variant="secondary" onClick={onSaveNote} loading={noteBusy}>Save note</Button>
              {noteMessage && <span className="muted" role="status">{noteMessage}</span>}
            </div>
          </section>
        )}
        {showInterview && (
          <Link className="cc-btn cc-btn--secondary cc-btn--sm" to={'/practice/interviews/start/' + encodeURIComponent(problem.slug)}>
            <MessageSquareCode size={15} aria-hidden="true" /><span className="cc-btn__label">Mock interview</span>
          </Link>
        )}
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/* Editorial                                                                   */
/* -------------------------------------------------------------------------- */
export function EditorialView({ problem }: { problem: ProblemDetail }) {
  return (
    <article className="editorial-doc" aria-label="Editorial">
      {problem.editorialLocked ? (
        <div className="editorial-locked">
          <strong><LockKeyhole size={17} aria-hidden="true" /> Editorial locked</strong>
          <p>Solve this problem once, or use an active Practice membership, to read the walkthrough.</p>
        </div>
      ) : problem.editorial ? (
        <>
          <h2>Walkthrough</h2>
          {paragraphs(problem.editorial).map((line, index) => <p key={index}>{line}</p>)}
        </>
      ) : (
        <EmptyState
          title="No editorial yet"
          description="A written walkthrough will appear here once it is published."
          icon={<Lightbulb size={20} />}
        />
      )}
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/* Submission metrics                                                          */
/* -------------------------------------------------------------------------- */
function formatMemory(memoryKb: number) {
  return (memoryKb / 1024).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function SubmissionMetrics({ submission }: { submission: SubmissionResult }) {
  const { runtimeMs, memoryKb, percentiles } = submission;
  const language = practiceLanguageLabels[submission.language];
  if (submission.verdict !== 'Accepted') {
    if (runtimeMs === null && memoryKb === null) return null;
    return <p className="result-footnote">
      {runtimeMs !== null && <span>{runtimeMs} ms</span>}
      {runtimeMs !== null && memoryKb !== null && <span aria-hidden="true"> · </span>}
      {memoryKb !== null && <span>{formatMemory(memoryKb)} MB</span>}
    </p>;
  }
  const runtime = percentiles?.runtime ?? null;
  const memory = percentiles?.memory ?? null;
  const none = runtime === null && memory === null;
  return (
    <>
      <div className="metric-grid">
        <div className={cx('metric-card', runtime === null && 'metric-card--muted')}>
          <div className="metric-card__head">
            <span className="metric-card__label">Runtime</span>
            {runtimeMs !== null ? <strong className="metric-card__value">{runtimeMs.toLocaleString()} <small>ms</small></strong> : <strong className="metric-card__value">—</strong>}
          </div>
          <div className="metric-card__bar" aria-hidden="true">
            <span className="metric-card__fill" style={{ width: `${runtime ?? 0}%` }} />
          </div>
          <p className="metric-card__note">
            {runtime !== null
              ? <>beats <strong>{runtime}%</strong> of {language} submissions</>
              : 'Not enough submissions to compare runtime.'}
          </p>
        </div>
        <div className={cx('metric-card', memory === null && 'metric-card--muted')}>
          <div className="metric-card__head">
            <span className="metric-card__label">Memory</span>
            {memoryKb !== null ? <strong className="metric-card__value">{formatMemory(memoryKb)} <small>MB</small></strong> : <strong className="metric-card__value">—</strong>}
          </div>
          <div className="metric-card__bar" aria-hidden="true">
            <span className="metric-card__fill" style={{ width: `${memory ?? 0}%` }} />
          </div>
          <p className="metric-card__note">
            {memory !== null
              ? <>beats <strong>{memory}%</strong> on memory</>
              : 'Not enough submissions to compare memory.'}
          </p>
        </div>
      </div>
      {none && <p className="result-footnote">Not enough submissions to compare yet. This submission is counted once more peers submit.</p>}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Submissions history                                                         */
/* -------------------------------------------------------------------------- */
export interface SubmissionsViewProps {
  history: Submission[];
  loading: boolean;
  error: string;
  detail: SubmissionDetail | null;
  onOpen(id: string): void;
  onSaved(id: string, rating: PracticeReflectionRating): void;
  event: ProblemEvent;
}

export function SubmissionsView({ history, loading, error, detail, onOpen, onSaved, event }: SubmissionsViewProps) {
  if (loading) {
    return <div className="submissions-pane"><p className="console-busy" role="status"><Spinner size={16} /> Loading your submissions…</p></div>;
  }
  if (error && !history.length) {
    return <div className="submissions-pane"><ErrorState title="Submissions did not load" message={error} /></div>;
  }
  if (!history.length) {
    return (
      <div className="submissions-pane">
        <EmptyState
          title="No submissions yet"
          description="Submit a solution and every attempt will be recorded here."
          icon={<History size={20} />}
        />
      </div>
    );
  }
  return (
    <div className="submissions-pane" data-testid="submissions-list">
      {error && <p className="error" role="alert">{error}</p>}
      <header className="submissions-pane__head"><h2>Your attempts</h2><span>{history.length}</span></header>
      {history.map((item) => {
        const expanded = detail?.id === item.id;
        return (
          <section className={cx('submission-item')} key={item.id}>
            <button type="button" onClick={() => onOpen(item.id)} aria-expanded={expanded}>
              <VerdictBadge verdict={item.verdict} />
              <span className="submission-item__when">
                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
                <span>{practiceLanguageLabels[item.language]} · {item.visiblePassed ?? 0} visible / {item.hiddenPassed ?? 0} hidden</span>
              </span>
              <span className="submission-item__score">{item.passed}/{item.total}</span>
            </button>
            {expanded && detail && (
              <div className="submission-item__body">
                <SubmissionMetrics submission={detail} />
                <pre aria-label="Submitted code">{detail.code}</pre>
                {detail.verdict === 'Accepted' && <SubmissionReflection key={detail.id} submission={detail} onSaved={onSaved} event={event} />}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Testcase console                                                            */
/* -------------------------------------------------------------------------- */
export interface TestcaseConsoleProps {
  cases: TestCaseDraft[];
  activeId: string;
  error: string;
  busy: boolean;
  executionPending: boolean;
  hasCode: boolean;
  onSelect(id: string): void;
  onFieldsChange(id: string, fields: ParameterField[]): void;
  onRawInputChange(id: string, value: string): void;
  onExpectedChange(id: string, value: string): void;
  onAddCase(): void;
  onRemoveCase(id: string): void;
  onRun(): void;
}

export function TestcaseConsole({
  cases, activeId, error, busy, executionPending, hasCode,
  onSelect, onFieldsChange, onRawInputChange, onExpectedChange, onAddCase, onRemoveCase, onRun,
}: TestcaseConsoleProps) {
  const active = cases.find((item) => item.id === activeId) ?? cases[0];
  const fields = active?.fields ?? [];
  const errors = fields.map((field) => fieldError(field.value));
  const expectedFieldError = expectedError(active?.expected ?? '');
  const rawError = fields.length ? '' : rawInputError(active?.rawInput ?? '');
  const invalid = fields.length ? errors.some(Boolean) : Boolean(rawError);
  const customCases = cases.filter((item) => item.kind === 'custom');
  const runTitle = executionPending ? 'The code runner is unavailable right now.'
    : !hasCode ? 'Write some code first.'
      : invalid ? 'Fix the highlighted parameter values first.'
        : expectedFieldError ? 'Fix the expected output first.' : undefined;
  return (
    <form className="console-body testcase-form" onSubmit={(event) => { event.preventDefault(); onRun(); }}>
      <div className="testcase-form__samples" role="group" aria-label="Test cases">
        <span>Examples</span>
        {cases.map((item) => {
          if (item.kind === 'sample') {
            return (
              <button
                type="button"
                className="sample-chip"
                key={item.id}
                aria-pressed={active?.id === item.id}
                onClick={() => onSelect(item.id)}
              >
                Case {(item.sampleIndex ?? 0) + 1}
              </button>
            );
          }
          const number = customCases.findIndex((entry) => entry.id === item.id) + 1;
          return (
            <span className="testcase-chip" key={item.id}>
              <button
                type="button"
                className="sample-chip"
                aria-pressed={active?.id === item.id}
                onClick={() => onSelect(item.id)}
              >
                Custom {number}
              </button>
              <button
                type="button"
                className="testcase-chip__remove"
                aria-label={'Remove custom case ' + number}
                title="Remove custom case"
                onClick={() => onRemoveCase(item.id)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          );
        })}
        {!cases.length && <span className="muted">No sample cases for this problem.</span>}
        <button
          type="button"
          className="sample-chip testcase-form__add"
          aria-label="Add custom test case"
          title={cases.length >= MAX_TEST_CASES ? 'Up to ' + MAX_TEST_CASES + ' test cases.' : 'Copy the current case'}
          disabled={cases.length >= MAX_TEST_CASES || !active}
          onClick={onAddCase}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
      </div>
      {fields.length ? (
        <div className="testcase-form__fields" role="group" aria-label="Test case parameters">
          {fields.map((field, index) => {
            const id = 'custom-test-' + field.name;
            const message = errors[index];
            return (
              <div className="testcase-form__field" key={field.name}>
                <label htmlFor={id}><code>{field.name}</code></label>
                <textarea
                  id={id}
                  rows={2}
                  maxLength={30_000}
                  spellCheck={false}
                  disabled={busy}
                  value={field.value}
                  aria-invalid={Boolean(message)}
                  aria-describedby={message ? id + '-error' : undefined}
                  onChange={(event) => onFieldsChange(active.id, fields.map((entry, position) =>
                    position === index ? { ...entry, value: event.target.value } : entry))}
                  placeholder="JSON value"
                />
                {message && <p className="testcase-form__error" id={id + '-error'}>{message}</p>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="testcase-form__field">
          <label htmlFor="custom-test-input">Input (JSON object)</label>
          <textarea
            id="custom-test-input"
            rows={3}
            maxLength={30_000}
            spellCheck={false}
            disabled={busy}
            value={active?.rawInput ?? ''}
            aria-invalid={Boolean(rawError)}
            aria-describedby={rawError ? 'custom-test-input-error' : undefined}
            onChange={(event) => active && onRawInputChange(active.id, event.target.value)}
            placeholder={'{"values": [1, 2, 3], "threshold": 2}'}
          />
          {rawError && <p className="testcase-form__error" id="custom-test-input-error">{rawError}</p>}
        </div>
      )}
      <div className="testcase-form__field testcase-form__field--wide">
        <label htmlFor="custom-test-expected">Expected output (optional)</label>
        <textarea
          id="custom-test-expected"
          rows={2}
          maxLength={30_000}
          spellCheck={false}
          disabled={busy}
          value={active?.expected ?? ''}
          aria-invalid={Boolean(expectedFieldError)}
          aria-describedby={expectedFieldError ? 'custom-test-expected-error' : undefined}
          onChange={(event) => active && onExpectedChange(active.id, event.target.value)}
          placeholder="2"
        />
        {expectedFieldError && <p className="testcase-form__error" id="custom-test-expected-error">{expectedFieldError}</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="testcase-form__actions">
        <Button
          type="submit"
          size="sm"
          icon={<FlaskConical size={15} />}
          disabled={busy || executionPending || !hasCode || invalid || Boolean(expectedFieldError)}
          title={runTitle}
        >
          Run custom test
        </Button>
        <span className="console-note">Runs only this case. Submit to grade every hidden test.</span>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Result console                                                              */
/* -------------------------------------------------------------------------- */
export interface ResultConsoleProps {
  run: RunResult | null;
  runKind?: 'run' | 'custom';
  submission: SubmissionResult | null;
  busy: 'run' | 'custom' | 'submit' | null;
  error: string;
  executionPending: boolean;
  event: ProblemEvent;
  onSaved(id: string, rating: PracticeReflectionRating): void;
}

export function ResultConsole({ run, runKind = 'run', submission, busy, error, executionPending, event, onSaved }: ResultConsoleProps) {
  if (busy) {
    return (
      <div className="console-body">
        <p className="console-busy" role="status">
          <Spinner size={17} />
          {busy === 'submit' ? 'Grading against the hidden tests…' : 'Running your code against the cases…'}
        </p>
        <p className="console-note">Large inputs can take a moment. Keep this tab open.</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="console-body">
        <div className={cx('verdict', isRunnerUnavailable(error) ? 'verdict--warning' : 'verdict--danger')} role="alert">
          <div className="verdict__copy">
            <h3 className="verdict__title">{runErrorTitle(error)}</h3>
            <p className="verdict__sub">{error}</p>
          </div>
        </div>
      </div>
    );
  }
  if (submission) {
    const tone = verdictTone(submission.verdict);
    return (
      <div className="console-body verdict-panel" data-testid="verdict-panel">
        <div className={cx('verdict', `verdict--${tone}`)} role="status">
          <div className="verdict__copy">
            <h3 className="verdict__title">{submission.verdict}</h3>
            <p className="verdict__sub">
              <span className="verdict__score">{submission.passed} / {submission.total}</span> testcases passed
              {submission.verdict !== 'Accepted' && ' · hidden tests included'}
            </p>
          </div>
          <div className="verdict__stamp">
            <strong>{practiceLanguageLabels[submission.language]}</strong>
            <span>{submission.passed} of {submission.total} passed</span>
          </div>
        </div>
        {submission.diagnostic && <pre className="result-diagnostic">{submission.diagnostic}</pre>}
        {submission.verdict === 'Accepted' && <SubmissionMetrics submission={submission} />}
        {submission.verdict !== 'Accepted' && (submission.runtimeMs !== null || submission.memoryKb !== null) && <SubmissionMetrics submission={submission} />}
        {submission.verdict === 'Wrong Answer' && (
          <p className="result-footnote">Run the examples to compare your output against the expected output case by case.</p>
        )}
        {submission.verdict === 'Accepted' && <SubmissionReflection key={submission.id} submission={submission} onSaved={onSaved} event={event} />}
      </div>
    );
  }
  if (run?.compileFailed) {
    return (
      <div className="console-body verdict-panel">
        <div className="verdict verdict--pink" role="status">
          <div className="verdict__copy">
            <h3 className="verdict__title">Compilation Error</h3>
            <p className="verdict__sub">The compiler rejected the program before any test ran.</p>
          </div>
        </div>
        <pre className="result-diagnostic">{run.error || 'No compiler output was returned.'}</pre>
      </div>
    );
  }
  if (run && run.results.length === 0) {
    return (
      <div className="console-body">
        <div className="console-empty">
          <TerminalSquare size={19} aria-hidden="true" />
          <p>This problem has no public example cases. Submit to run the hidden tests.</p>
        </div>
      </div>
    );
  }
  if (run) {
    const passed = run.results.filter((item) => item.passed).length;
    const allPassed = passed === run.results.length && run.results.length > 0;
    const custom = runKind === 'custom';
    const caseLabel = custom ? 'custom cases' : 'example cases';
    return (
      <div className="console-body verdict-panel" data-testid="verdict-panel">
        <div className={cx('verdict', allPassed ? 'verdict--success' : 'verdict--danger')} role="status">
          <div className="verdict__copy">
            <h3 className="verdict__title">{allPassed ? (custom ? 'Custom test passed' : 'All examples passed') : 'Wrong Answer'}</h3>
            <p className="verdict__sub"><span className="verdict__score">{passed} / {run.results.length}</span> {caseLabel} passed</p>
          </div>
          <div className="verdict__stamp">
            <strong>{custom ? 'Custom run' : 'Example run'}</strong>
            <span>not a final grade</span>
          </div>
        </div>
        <p className="result-summary"><strong>{passed}</strong> of <strong>{run.results.length}</strong> {custom ? 'custom cases' : 'cases'} passed. Failed cases are expanded below.</p>
        <ul className="case-list">
          {run.results.map((item) => (
            <li key={item.index}>
              <details className="case-item" open={!item.passed}>
                <summary>
                  <span className="case-item__name">Case {item.index + 1}</span>
                  <span className={cx('case-item__state', item.passed ? 'is-pass' : 'is-fail')}>
                    {item.passed ? <CheckCircle2 size={13} aria-hidden="true" /> : <XCircle size={13} aria-hidden="true" />}
                    {item.passed ? 'Passed' : 'Failed'}
                  </span>
                </summary>
                <div className="case-item__body">
                  <div className="case-diff">
                    <div className="case-diff__cell"><span className="case-diff__label">Input</span><pre>{formatExampleInput(item.input)}</pre></div>
                    <div className="case-diff__cell"><span className="case-diff__label">Expected</span><pre>{expectedLabel(item)}</pre></div>
                    <div className={cx('case-diff__cell', !item.passed && 'is-output')}><span className="case-diff__label">{item.passed ? 'Output' : 'Your output'}</span><pre>{item.actual ? formatExampleOutput(item.actual) : 'No output'}</pre></div>
                  </div>
                  {item.error && <pre className="case-error">{item.error}</pre>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="console-body">
      <div className="console-empty">
        {executionPending ? <ShieldCheck size={19} aria-hidden="true" /> : <TerminalSquare size={19} aria-hidden="true" />}
        <p>{executionPending ? 'The code runner is unavailable right now. Your draft is safe and you can keep editing.' : 'Run the examples or submit to see results here.'}</p>
      </div>
      {!executionPending && <p className="console-note">Ctrl+Enter runs the examples. Ctrl+Shift+Enter submits for grading.</p>}
    </div>
  );
}

/* Small helper reused by the workspace header. */
export function EditorStatus({ busy }: { busy: string | null }) {
  return (
    <span className="editor-status" aria-live="polite">
      <span className={cx('editor-status__dot', busy && 'editor-status__dot--running')} aria-hidden="true" />
      {busy ? (busy === 'submit' ? 'Grading' : 'Running') : 'Ready'}
    </span>
  );
}
