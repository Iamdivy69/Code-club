import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ExamBuilderInput, ExamBuilderOptions, ExamDashboard, ExamSummary, PracticeLanguage } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { ExamBack, ExamError, staffRoot, useExamResource } from './common';

const languages: Record<PracticeLanguage, string> = {
  python: 'Python', javascript: 'JavaScript', java: 'Java', cpp: 'C++', c: 'C', typescript: 'TypeScript',
};
const localTime = (date: string) => {
  const time = new Date(date);
  return new Date(+time - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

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

function Builder({ data }: { data?: ExamDashboard }) {
  const [form, setForm] = useState(() => initial(data));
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
  const ready = Boolean(options.data?.universityId && form.problems.length && form.classIds.length && form.allowedLanguages.length);

  async function save(event: FormEvent) {
    event.preventDefault();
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

  return <main className="exam-page">
    <ExamBack to={data ? staffRoot + '/' + data.exam.id : undefined}>{data ? 'Exam dashboard' : 'Exams'}</ExamBack>
    <h1>{data ? 'Edit exam draft' : 'New exam'}</h1>
    <form className="exam-builder" onSubmit={save}>
      <section className="exam-panel">
        <h2>Exam details</h2>
        <label>Title<input required maxLength={150} value={form.title} onChange={(event) => set('title', event.target.value)} /></label>
        <label>Instructions<textarea rows={5} maxLength={12000} value={form.instructions} onChange={(event) => set('instructions', event.target.value)} /></label>
        <div className="exam-form-grid">
          <label>Window opens<input required type="datetime-local" value={form.startsAt} onChange={(event) => set('startsAt', event.target.value)} /></label>
          <label>Window closes<input required type="datetime-local" value={form.endsAt} onChange={(event) => set('endsAt', event.target.value)} /></label>
          <label>Time per candidate (minutes)<input required type="number" min={1} max={720} value={form.durationMinutes}
            onChange={(event) => set('durationMinutes', Number(event.target.value))} /></label>
          <label>Late check-in (minutes)<input required type="number" min={0} max={720} value={form.lateJoinMinutes}
            onChange={(event) => set('lateJoinMinutes', Number(event.target.value))} /></label>
          <label>Submit grace (seconds)<input required type="number" min={0} max={300} value={form.submitGraceSeconds}
            onChange={(event) => set('submitGraceSeconds', Number(event.target.value))} /></label>
        </div>
        <p className="muted">Submit grace only lets a submission that was already in flight when time expired finish. A new
          submission received after the deadline is refused, even within the grace. It is enforced by the server and shown
          to candidates as part of the deadline.</p>
      </section>
      <section className="exam-panel">
        <h2>Classes</h2>
        {Boolean(options.data?.universities.length) && <label>University
          <select disabled={Boolean(data)} value={form.universityId ?? ''} onChange={(event) => {
            setForm((previous) => ({ ...previous, universityId: event.target.value || undefined, classIds: [], problems: [] }));
            selectProblem('');
          }}><option value="">Choose a university</option>{options.data?.universities.map((row) =>
            <option value={row.id} key={row.id}>{row.name}</option>)}</select>
        </label>}
        <div className="exam-checks">{options.data?.classes.map((row) => <label key={row.id}>
          <input type="checkbox" checked={form.classIds.includes(row.id)} onChange={(event) => selectClass(row.id, event.target.checked)} />
          <span>{row.name} <span className="muted">({row.code})</span></span>
        </label>)}</div>
        {options.data?.universityId && options.data.classes.length === 0 && <p className="muted">No eligible classes are available.</p>}
      </section>
      <section className="exam-panel">
        <h2>Problems and marks</h2>
        <label>Search problems<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); selectProblem(''); }} /></label>
        <div className="exam-actions">
          <select aria-label="Choose a problem" value={choice} onChange={(event) => selectProblem(event.target.value)}>
            <option value="">Choose a problem</option>
            {choices.map((row) => <option value={row.slug} key={row.slug}>{row.title} ({row.languages.map((key) => languages[key]).join(', ')}){row.unverified ? ' — unverified' : ''}</option>)}
          </select>
          <button type="button" className="button" disabled={!choices.some(({ slug }) => slug === choice) || form.problems.length >= 20}
            onClick={() => { set('problems', [...form.problems, { slug: choice, marks: 10 }]); selectProblem(''); }}>Add problem</button>
        </div>
        <ol className="exam-problem-list">{form.problems.map(({ slug, marks }, index) => {
          const option = options.data?.problems.find((row) => row.slug === slug);
          const title = option?.title ?? slug;
          return <li key={slug}>
            <strong>{title}</strong>{option?.unverified && <span className="muted"> unverified</span>}<label>Marks<input type="number" required min={1} max={1000} value={marks}
              onChange={(event) => set('problems', form.problems.map((row) => row.slug === slug ? { slug, marks: Number(event.target.value) } : row))} /></label>
            <div className="exam-actions">
              <button type="button" className="button" aria-label={'Move ' + title + ' up'} disabled={index === 0} onClick={() => moveProblem(index, index - 1)}>Up</button>
              <button type="button" className="button" aria-label={'Move ' + title + ' down'} disabled={index === form.problems.length - 1} onClick={() => moveProblem(index, index + 1)}>Down</button>
              <button type="button" className="button" aria-label={'Remove ' + title} onClick={() => set('problems', form.problems.filter((row) => row.slug !== slug))}>Remove</button>
            </div>
          </li>;
        })}</ol>
      </section>
      <section className="exam-panel">
        <h2>Languages and integrity</h2>
        <fieldset className="exam-checks">
          <legend>Allowed languages</legend>
          {Object.entries(languages).map(([value, label]) => {
            const key = value as PracticeLanguage;
            return <label key={key}><input type="checkbox" checked={form.allowedLanguages.includes(key)}
              onChange={(event) => changeLanguage(key, event.target.checked)} />{label}</label>;
          })}
        </fieldset>
        <div className="exam-checks">
          <label><input type="checkbox" checked={form.requireFullscreen} onChange={(event) => set('requireFullscreen', event.target.checked)} />Require fullscreen</label>
          <label><input type="checkbox" checked={form.blockPaste} onChange={(event) => set('blockPaste', event.target.checked)} />Block pasting in the browser</label>
          <label><input type="checkbox" checked={form.autoDisqualify} onChange={(event) => set('autoDisqualify', event.target.checked)} />Disqualify above the focus-loss limit</label>
          <label><input type="checkbox" checked={form.autoSubmitDrafts} onChange={(event) => set('autoSubmitDrafts', event.target.checked)} />Grade unsubmitted drafts when time expires</label>
        </div>
        <label>Focus losses allowed before flagging<input required type="number" min={0} max={200} value={form.maxFocusLosses}
          onChange={(event) => set('maxFocusLosses', Number(event.target.value))} /></label>
      </section>
      <ExamError message={error || options.error} />
      <button className="button primary" disabled={!ready || pending}>{pending ? 'Saving...' : 'Save draft'}</button>
    </form>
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
