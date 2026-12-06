import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarClock, Check, CheckCircle2, ClipboardList, Flag, GraduationCap,
  ListChecks, ShieldCheck, Sparkles,
} from 'lucide-react';
import type { ExamBuilderInput, ExamBuilderOptions, ExamDashboard, ExamSummary, PracticeLanguage } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { ExamBack, ExamError, markLabel, staffRoot, useExamResource } from './common';

const languages: Record<PracticeLanguage, string> = {
  python: 'Python', javascript: 'JavaScript', java: 'Java', cpp: 'C++', c: 'C', typescript: 'TypeScript',
};
const localTime = (date: string) => {
  const time = new Date(date);
  return new Date(+time - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

type StepId = 'details' | 'problems' | 'schedule' | 'integrity' | 'classes' | 'review';
const steps: Array<{ id: StepId; label: string; hint: string; icon: typeof ClipboardList }> = [
  { id: 'details', label: 'Details', hint: 'Title and instructions', icon: ClipboardList },
  { id: 'problems', label: 'Problems and marks', hint: 'Choose and order questions', icon: ListChecks },
  { id: 'schedule', label: 'Schedule and grace', hint: 'Window, timer and late join', icon: CalendarClock },
  { id: 'integrity', label: 'Integrity', hint: 'Focus, paste and fullscreen', icon: ShieldCheck },
  { id: 'classes', label: 'Classes and languages', hint: 'Who sits the exam, in what', icon: GraduationCap },
  { id: 'review', label: 'Review', hint: 'Check before saving the draft', icon: CheckCircle2 },
];

function initial(data?: ExamDashboard): ExamBuilderInput {
  if (data) {
    const { title, instructions, startsAt, endsAt, durationMinutes, lateJoinMinutes, submitGraceSeconds, requireFullscreen,
      blockPaste, maxFocusLosses, autoDisqualify, autoSubmitDrafts, allowedLanguages } = data.exam;
    return { title, instructions, startsAt: localTime(startsAt), endsAt: localTime(endsAt), durationMinutes, lateJoinMinutes,
      submitGraceSeconds, requireFullscreen, blockPaste, maxFocusLosses, autoDisqualify, autoSubmitDrafts, allowedLanguages,
      universityId: data.universityId, classIds: data.classIds, problems: data.problems.map(({ slug, marks }) => ({ slug, marks })) };
  }
  return {
    title: '', instructions: '', startsAt: localTime(new Date(Date.now() + 3_600_000).toISOString()),
    endsAt: localTime(new Date(Date.now() + 7_200_000).toISOString()), durationMinutes: 60, lateJoinMinutes: 10, submitGraceSeconds: 5,
    requireFullscreen: false, blockPaste: false, maxFocusLosses: 3, autoDisqualify: false, autoSubmitDrafts: true,
    allowedLanguages: ['javascript'], classIds: [], problems: [],
  };
}

function StepRail({ step, setStep, complete, visited }: { step: number; setStep(index: number): void; complete: boolean[]; visited: Set<number> }) {
  return <nav className="exam-steps" aria-label="Exam builder steps">
    <ol>
      {steps.map((item, index) => {
        const Icon = item.icon;
        const state = index === step ? 'current' : visited.has(index) && complete[index] ? 'complete' : 'pending';
        return <li key={item.id}>
          <button type="button" className="exam-step" data-state={state} aria-current={index === step ? 'step' : undefined}
            onClick={() => setStep(index)}>
            <span className="exam-step__marker" aria-hidden="true">
              {visited.has(index) && complete[index] && index !== step ? <Check size={14} strokeWidth={3} /> : <Icon size={15} />}
            </span>
            <span className="exam-step__copy">
              <span className="exam-step__label">{index + 1}. {item.label}</span>
              <span className="exam-step__hint">{item.hint}</span>
            </span>
          </button>
        </li>;
      })}
    </ol>
  </nav>;
}

function Builder({ data }: { data?: ExamDashboard }) {
  const [form, setForm] = useState(() => initial(data));
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([0]));
  const heading = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    heading.current?.focus();
  }, [step]);
  const go = (index: number) => { setStep(index); setVisited((previous) => new Set(previous).add(index)); };
  const [choice, selectProblem] = useState('');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const path = staffRoot + '/options' + (form.universityId ? '?universityId=' + form.universityId : '');
  const options = useExamResource<ExamBuilderOptions>(path);
  const set = <Key extends keyof ExamBuilderInput>(key: Key, value: ExamBuilderInput[Key]) => setForm((previous) => ({ ...previous, [key]: value }));
  const selectClass = (id: string, selected: boolean) => set('classIds', selected ? [...form.classIds, id] : form.classIds.filter((item) => item !== id));
  const changeLanguage = (key: PracticeLanguage, selected: boolean) => set('allowedLanguages', selected
    ? [...form.allowedLanguages, key] : form.allowedLanguages.filter((item) => item !== key));
  const moveProblem = (index: number, target: number) => {
    const problems = [...form.problems];
    [problems[index], problems[target]] = [problems[target]!, problems[index]!];
    set('problems', problems);
  };
  const choices = options.data?.problems.filter((problem) => !form.problems.some(({ slug }) => slug === problem.slug)
    && (problem.title + ' ' + problem.topic).toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const windowValid = Boolean(form.startsAt && form.endsAt && new Date(form.endsAt) > new Date(form.startsAt));
  const scheduleValid = Number.isInteger(form.durationMinutes) && form.durationMinutes >= 1 && form.durationMinutes <= 720
    && Number.isInteger(form.lateJoinMinutes) && form.lateJoinMinutes >= 0 && form.lateJoinMinutes <= 720
    && Number.isInteger(form.submitGraceSeconds) && form.submitGraceSeconds >= 0 && form.submitGraceSeconds <= 300;
  const marksValid = form.problems.every(({ marks }) => Number.isInteger(marks) && marks >= 1 && marks <= 1000);
  const focusValid = Number.isInteger(form.maxFocusLosses) && form.maxFocusLosses >= 0 && form.maxFocusLosses <= 200;
  const settingsValid = scheduleValid && focusValid && marksValid && form.problems.length <= 20;
  const ready = Boolean(form.title.trim() && windowValid && settingsValid && options.data?.universityId && form.problems.length && form.classIds.length && form.allowedLanguages.length);
  const totalMarks = form.problems.reduce((sum, problem) => sum + problem.marks, 0);
  const complete = [
    form.title.trim().length > 0,
    form.problems.length > 0 && marksValid,
    windowValid && scheduleValid,
    focusValid,
    Boolean(options.data?.universityId && form.classIds.length && form.allowedLanguages.length),
    false,
  ];
  const selectedClasses = options.data?.classes.filter((row) => form.classIds.includes(row.id)) ?? [];
  const universityName = options.data?.universities.find((row) => row.id === options.data?.universityId)?.name
    ?? (options.data?.universityId ? 'Your university' : undefined);
  const missing = useMemo(() => [
    !form.title.trim() && 'a title',
    !form.problems.length && 'at least one problem',
    !settingsValid && 'settings within the allowed ranges',
    !windowValid && 'a valid window',
    !options.data?.universityId && 'a university',
    !form.classIds.length && 'at least one class',
    !form.allowedLanguages.length && 'at least one language',
  ].filter(Boolean) as string[], [form.title, form.problems.length, settingsValid, windowValid, options.data?.universityId, form.classIds.length, form.allowedLanguages.length]);

  async function save() {
    setPending(true);
    setError('');
    try {
      const body = { ...form, universityId: options.data?.universityId ?? undefined,
        startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString() };
      const response = data ? await api.put<ExamSummary>(staffRoot + '/' + data.exam.id, body) : await api.post<ExamSummary>(staffRoot, body);
      navigate(staffRoot + '/' + response.data.id);
    } catch (reason) { setError(errorMessage(reason, 'Could not save the exam draft.')); }
    finally { setPending(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // Enter in a field must not skip a step; Continue and the step rail drive navigation.
    if (step === steps.length - 1 && ready && !pending) void save();
  }

  const last = steps.length - 1;
  return <main className="exam-page exam-builder-page">
    <ExamBack to={data ? staffRoot + '/' + data.exam.id : undefined}>{data ? 'Exam dashboard' : 'Exams'}</ExamBack>
    <PageHeader
      title={data ? 'Edit exam draft' : 'New exam'}
      subtitle="Build the exam step by step. Nothing is visible to students until you schedule the draft."
      meta={<span className="exam-builder-progress" aria-live="polite">Step {step + 1} of {steps.length} · {steps[step]!.label}</span>}
    />
    <div className="exam-builder-layout">
      <StepRail step={step} setStep={go} complete={complete} visited={visited} />
      <form className="exam-builder" onSubmit={submit} noValidate>
        <section className="exam-panel exam-step-panel" aria-labelledby={'exam-step-' + steps[step]!.id}>
          <header className="exam-step-head">
            <div>
              <span className="eyebrow">Step {step + 1}</span>
              <h2 id={'exam-step-' + steps[step]!.id} ref={heading} tabIndex={-1}>{steps[step]!.label}</h2>
              <p className="muted">{steps[step]!.hint}</p>
            </div>
            {step === 1 && form.problems.length > 0 && <span className="exam-step-total">{markLabel(totalMarks)} marks · {form.problems.length} {form.problems.length === 1 ? 'problem' : 'problems'}</span>}
          </header>

          {step === 0 && <div className="exam-fields">
            <label className="exam-field">Title
              <input required maxLength={150} value={form.title} onChange={(event) => set('title', event.target.value)} placeholder="e.g. Midterm — Arrays and strings" />
            </label>
            <label className="exam-field">Instructions
              <textarea rows={7} maxLength={12000} value={form.instructions} onChange={(event) => set('instructions', event.target.value)}
                placeholder="What candidates should know before they start: allowed materials, submission rules and what happens at the deadline." />
            </label>
            <p className="exam-note">Instructions are shown in the candidate lobby before the exam starts. Keep them short and specific.</p>
          </div>}

          {step === 1 && <div className="exam-fields">
            <div className="exam-problem-picker">
              <label className="exam-field">Search problems
                <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); selectProblem(''); }} placeholder="Search by title or topic" />
              </label>
              <div className="exam-problem-add">
                <label className="exam-field">Choose a problem
                  <select aria-label="Choose a problem" value={choice} onChange={(event) => selectProblem(event.target.value)}>
                    <option value="">Choose a problem</option>
                    {choices.map((row) => <option value={row.slug} key={row.slug}>{row.title} ({row.languages.map((key) => languages[key]).join(', ')}){row.unverified ? ' — unverified' : ''}</option>)}
                  </select>
                </label>
                <Button variant="primary" disabled={!choices.some(({ slug }) => slug === choice) || form.problems.length >= 20}
                  onClick={() => { set('problems', [...form.problems, { slug: choice, marks: 10 }]); selectProblem(''); }}>
                  Add problem
                </Button>
              </div>
            </div>
            {form.problems.length === 0
              ? <div className="exam-inline-empty"><ListChecks size={18} aria-hidden="true" /><p>No problems yet. Search above and add up to 20 questions.</p></div>
              : <ol className="exam-problem-list">{form.problems.map(({ slug, marks }, index) => {
                const option = options.data?.problems.find((row) => row.slug === slug);
                const title = option?.title ?? slug;
                return <li key={slug}>
                  <span className="exam-problem-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                  <span className="exam-problem-copy"><strong>{title}</strong>
                    <span className="muted">{option?.topic ?? 'Problem'}{option?.unverified ? ' · unverified tests' : ''}</span></span>
                  <label className="exam-marks">Marks<input type="number" required min={1} max={1000} value={marks} aria-label={'Marks for ' + title}
                    onChange={(event) => set('problems', form.problems.map((row) => row.slug === slug ? { slug, marks: Number(event.target.value) } : row))} /></label>
                  <span className="exam-problem-actions">
                    <button type="button" className="cc-icon-btn cc-icon-btn--sm cc-icon-btn--ghost" aria-label={'Move ' + title + ' up'} disabled={index === 0} onClick={() => moveProblem(index, index - 1)}><ArrowUp size={15} aria-hidden="true" /></button>
                    <button type="button" className="cc-icon-btn cc-icon-btn--sm cc-icon-btn--ghost" aria-label={'Move ' + title + ' down'} disabled={index === form.problems.length - 1} onClick={() => moveProblem(index, index + 1)}><ArrowDown size={15} aria-hidden="true" /></button>
                    <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" aria-label={'Remove ' + title} onClick={() => set('problems', form.problems.filter((row) => row.slug !== slug))}>Remove</button>
                  </span>
                </li>;
              })}</ol>}
            {form.problems.length > 0 && <p className="exam-note">Problems appear to candidates in this order. The total is {markLabel(totalMarks)} marks.</p>}
          </div>}

          {step === 2 && <div className="exam-fields">
            <div className="exam-form-grid">
              <label className="exam-field">Window opens<input required type="datetime-local" value={form.startsAt} onChange={(event) => set('startsAt', event.target.value)} /></label>
              <label className="exam-field">Window closes<input required type="datetime-local" value={form.endsAt} onChange={(event) => set('endsAt', event.target.value)} /></label>
              <label className="exam-field">Time per candidate (minutes)<input required type="number" min={1} max={720} value={form.durationMinutes}
                onChange={(event) => set('durationMinutes', Number(event.target.value))} /></label>
              <label className="exam-field">Late check-in (minutes)<input required type="number" min={0} max={720} value={form.lateJoinMinutes}
                onChange={(event) => set('lateJoinMinutes', Number(event.target.value))} /></label>
              <label className="exam-field">Submit grace (seconds)<input required type="number" min={0} max={300} value={form.submitGraceSeconds}
                onChange={(event) => set('submitGraceSeconds', Number(event.target.value))} /></label>
            </div>
            {!windowValid && form.startsAt && form.endsAt && <p className="error" role="alert">The window must close after it opens.</p>}
            <div className="exam-grace-note">
              <CalendarClock size={18} aria-hidden="true" />
              <p>Submit grace only lets a submission that was already in flight when time expired finish. A new
                submission received after the deadline is refused, even within the grace. It is enforced by the server and shown
                to candidates as part of the deadline.</p>
            </div>
          </div>}

          {step === 3 && <div className="exam-fields">
            <div className="exam-toggle-list">
              <label className="exam-toggle">
                <input type="checkbox" checked={form.requireFullscreen} onChange={(event) => set('requireFullscreen', event.target.checked)} />
                <span><strong>Require fullscreen</strong><small>Leaving fullscreen is recorded and candidates are asked to return.</small></span>
              </label>
              <label className="exam-toggle">
                <input type="checkbox" checked={form.blockPaste} onChange={(event) => set('blockPaste', event.target.checked)} />
                <span><strong>Block pasting in the browser</strong><small>Paste is prevented and still recorded as an integrity event.</small></span>
              </label>
              <label className="exam-toggle">
                <input type="checkbox" checked={form.autoDisqualify} onChange={(event) => set('autoDisqualify', event.target.checked)} />
                <span><strong>Disqualify above the focus-loss limit</strong><small>When the limit is crossed, the candidate is disqualified automatically.</small></span>
              </label>
              <label className="exam-toggle">
                <input type="checkbox" checked={form.autoSubmitDrafts} onChange={(event) => set('autoSubmitDrafts', event.target.checked)} />
                <span><strong>Grade unsubmitted drafts when time expires</strong><small>The latest saved draft for each problem is graded at the deadline.</small></span>
              </label>
            </div>
            <label className="exam-field exam-field--narrow">Focus losses allowed before flagging<input required type="number" min={0} max={200} value={form.maxFocusLosses}
              onChange={(event) => set('maxFocusLosses', Number(event.target.value))} /></label>
            <p className="exam-note">Integrity events are visible to the exam owner and class teacher. They are advisory unless automatic disqualification is on.</p>
          </div>}

          {step === 4 && <div className="exam-fields">
            {Boolean(options.data?.universities.length) && <label className="exam-field">University
              <select disabled={Boolean(data)} value={form.universityId ?? ''} onChange={(event) => {
                setForm((previous) => ({ ...previous, universityId: event.target.value || undefined, classIds: [], problems: [] }));
                selectProblem('');
              }}><option value="">Choose a university</option>{options.data?.universities.map((row) =>
                <option value={row.id} key={row.id}>{row.name}</option>)}</select>
            </label>}
            {options.data?.universityId && <>
              {!options.data.universities.length && <p className="exam-note">Showing classes at your university.</p>}
              <fieldset className="exam-fieldset">
                <legend>Classes</legend>
                <div className="exam-checks">{options.data.classes.map((row) => <label key={row.id}>
                  <input type="checkbox" checked={form.classIds.includes(row.id)} onChange={(event) => selectClass(row.id, event.target.checked)} />
                  <span>{row.name} <span className="muted">({row.code})</span></span>
                </label>)}</div>
                {options.data.classes.length === 0 && <p className="muted">No eligible classes are available for this university.</p>}
              </fieldset>
              <fieldset className="exam-fieldset">
                <legend>Allowed languages</legend>
                <div className="exam-checks">{Object.entries(languages).map(([value, label]) => {
                  const key = value as PracticeLanguage;
                  return <label key={key}><input type="checkbox" checked={form.allowedLanguages.includes(key)}
                    onChange={(event) => changeLanguage(key, event.target.checked)} />{label}</label>;
                })}</div>
              </fieldset>
            </>}
            {options.data && !options.data.universityId && <div className="exam-inline-empty"><GraduationCap size={18} aria-hidden="true" /><p>Choose a university to see its classes. This list is limited to classes you can run.</p></div>}
          </div>}

          {step === 5 && <div className="exam-review">
            <div className="exam-review-grid">
              <section className="exam-review-block">
                <h3>Details</h3>
                <p className="exam-review-title">{form.title || 'Untitled exam'}</p>
                <p className="muted">{form.instructions ? form.instructions.slice(0, 240) + (form.instructions.length > 240 ? '…' : '') : 'No instructions yet.'}</p>
              </section>
              <section className="exam-review-block">
                <h3>Schedule</h3>
                <dl className="exam-facts">
                  <div><dt>Opens</dt><dd>{form.startsAt ? new Date(form.startsAt).toLocaleString() : '—'}</dd></div>
                  <div><dt>Closes</dt><dd>{form.endsAt ? new Date(form.endsAt).toLocaleString() : '—'}</dd></div>
                  <div><dt>Per candidate</dt><dd>{form.durationMinutes} min</dd></div>
                  <div><dt>Late check-in</dt><dd>{form.lateJoinMinutes} min</dd></div>
                  <div><dt>Submit grace</dt><dd>{form.submitGraceSeconds} s</dd></div>
                </dl>
              </section>
              <section className="exam-review-block">
                <h3>Problems · {markLabel(totalMarks)} marks</h3>
                {form.problems.length === 0 ? <p className="muted">No problems added.</p> : <ol className="exam-review-problems">
                  {form.problems.map(({ slug, marks }) => <li key={slug}><span>{options.data?.problems.find((row) => row.slug === slug)?.title ?? slug}</span><strong>{markLabel(marks)}</strong></li>)}
                </ol>}
              </section>
              <section className="exam-review-block">
                <h3>Integrity</h3>
                <ul className="exam-review-flags">
                  <li className={form.requireFullscreen ? 'is-on' : undefined}>{form.requireFullscreen ? 'Fullscreen required' : 'Fullscreen optional'}</li>
                  <li className={form.blockPaste ? 'is-on' : undefined}>{form.blockPaste ? 'Paste blocked' : 'Paste allowed and recorded'}</li>
                  <li className={form.autoDisqualify ? 'is-on' : undefined}>{form.autoDisqualify ? 'Auto-disqualify after ' + form.maxFocusLosses + ' focus losses' : 'Flag after ' + form.maxFocusLosses + ' focus losses'}</li>
                  <li className={form.autoSubmitDrafts ? 'is-on' : undefined}>{form.autoSubmitDrafts ? 'Grade unsubmitted drafts at deadline' : 'Only submitted code counts'}</li>
                </ul>
              </section>
              <section className="exam-review-block">
                <h3>Audience</h3>
                <p>{universityName ?? 'No university selected'}</p>
                <p className="muted">{selectedClasses.length ? selectedClasses.map((row) => row.name).join(', ') : 'No classes selected'}</p>
                <p className="muted">{form.allowedLanguages.length ? form.allowedLanguages.map((key) => languages[key]).join(', ') : 'No languages selected'}</p>
              </section>
            </div>
            {missing.length > 0 && <div className="exam-missing" role="status">
              <Flag size={18} aria-hidden="true" />
              <p>Before saving: add {missing.join(', ')}.</p>
            </div>}
            <div className="exam-review-submit">
              <Button type="submit" variant="primary" loading={pending} icon={<Sparkles size={16} />} disabled={!ready}>{pending ? 'Saving…' : 'Save draft'}</Button>
              <span className="exam-builder-foot__hint">This saves a private draft. Students see nothing until you schedule it.</span>
            </div>
          </div>}
        </section>

        <div className="exam-builder-foot">
          <Button variant="ghost" icon={<ArrowLeft size={16} />} disabled={step === 0} onClick={() => go(Math.max(0, step - 1))}>Back</Button>
          <span className="exam-builder-foot__hint">{step < last ? 'You can jump between steps at any time.' : 'Review the items above, then save the draft.'}</span>
          {step < last && <Button variant="primary" iconRight={<ArrowRight size={16} />} onClick={() => go(step + 1)}>Continue</Button>}
        </div>
        <ExamError message={error || options.error} />
        {options.data && <p className="exam-builder-foot__saved">Drafts are only visible to you until you schedule the exam.</p>}
      </form>
    </div>
  </main>;
}

export function ExamBuilder() {
  const { examId } = useParams();
  const exam = useExamResource<ExamDashboard>(examId ? staffRoot + '/' + examId + '/live' : '');
  if (examId && (!exam.data || exam.data.exam.status !== 'DRAFT')) return <main className="exam-page">
    <ExamBack /><ExamError message={exam.error || (exam.data ? 'Only exam drafts can be edited.' : '')} />
    {!exam.error && !exam.data && <p role="status">Loading exam draft...</p>}
  </main>;
  return <Builder key={examId ?? 'new'} data={exam.data} />;
}
