import { useState } from 'react';
import { isAxiosError } from 'axios';
import { ArrowLeft, Download } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { slugUrl, useResource } from './resource';

const path = '/practice/teacher/problems';
export const teacherProblemsPage = '/practice/competitions/my-problems';
const maxBytes = 2 * 1024 * 1024;
type Report = {
  slug: string; ok: boolean; error?: string; languages: string[]; excludedLanguages: string[];
  visibleCases: number; hiddenCases: number;
};
type ImportedProblem = {
  slug: string; title: string; topic: string; difficulty: string; languages: string[];
  status: 'private' | 'approved'; createdAt: string; canDelete: boolean;
};

export function TeacherProblems() {
  const { user } = useSession();
  if (!user || user.role === 'STUDENT') return <Navigate replace to="/practice/competitions" />;
  return <ProblemImports />;
}

function ProblemImports() {
  const list = useResource<{ problems: ImportedProblem[] }>(path);
  const [source, setSource] = useState('');
  const [report, setReport] = useState<Report[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function updateSource(value: string) {
    setSource(value); setReport([]); setError(''); setMessage('');
  }

  async function loadFile(file: File) {
    setPending(true);
    updateSource('');
    try {
      if (file.size > maxBytes) setError('Choose a JSON file under 2 MB.');
      else updateSource(await file.text());
    } catch { setError('Could not read that file.'); }
    finally { setPending(false); }
  }

  async function submit(dryRun: boolean) {
    setError(''); setMessage(''); setReport([]);
    let parsed: unknown;
    try { parsed = JSON.parse(source.replace(/^\uFEFF/, '')); }
    catch { setError('Enter valid JSON or choose a JSON file.'); return; }
    const problems = Array.isArray(parsed) ? parsed : [parsed];
    if (problems.length < 1 || problems.length > 20) {
      setError('Provide between 1 and 20 problem bundles.');
      return;
    }
    const body = JSON.stringify({ problems });
    if (new TextEncoder().encode(body).length > maxBytes) {
      setError('Reduce the JSON to less than 2 MB or import it in smaller batches.');
      return;
    }
    setPending(true);
    try {
      const { data } = await api.post<{ problems: Report[] }>(path + '?dryRun=' + dryRun, body,
        { headers: { 'Content-Type': 'application/json' } });
      if (!dryRun) {
        updateSource('');
        setMessage(data.problems.length === 1 ? 'Problem imported.' : data.problems.length + ' problems imported.');
        list.reload();
      }
      setReport(data.problems);
    } catch (reason) {
      setError(errorMessage(reason, 'Could not process these problems.'));
      if (isAxiosError<{ problems?: Report[] }>(reason)) setReport(reason.response?.data?.problems ?? []);
    } finally { setPending(false); }
  }

  async function remove(problem: ImportedProblem) {
    if (!window.confirm('Delete "' + problem.title + '"?')) return;
    setPending(true); setError(''); setMessage('');
    try {
      await api.delete(path + '/' + encodeURIComponent(problem.slug));
      setMessage('Problem deleted.');
      list.reload();
    } catch (reason) {
      setError(errorMessage(reason, 'Could not delete this problem.'));
      list.reload();
    } finally { setPending(false); }
  }

  return <main className="catalogue feature-page">
    <Link className="back-link" to="/practice/competitions"><ArrowLeft size={18} /> Competitions</Link>
    <header className="catalogue-header">
      <div><h1>My problems</h1><p className="muted">Import problems to use in your contests. A super admin can approve them for public practice.</p></div>
      <a className="button" href={import.meta.env.BASE_URL + 'teacher-problem-template.json'} download><Download size={16} /> Download template</a>
    </header>
    <section className="feature-card feature-form" aria-labelledby="teacher-import-heading">
      <h2 id="teacher-import-heading">Import problems</h2>
      <label>JSON file<input type="file" accept=".json,application/json" disabled={pending} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void loadFile(file);
      }} /></label>
      <label>Problem JSON<textarea className="font-mono" rows={10} spellCheck={false} value={source}
        disabled={pending} onChange={(event) => updateSource(event.target.value)} /></label>
      <div className="inline-controls">
        <button className="button" disabled={pending || !source.trim()} onClick={() => void submit(true)}>Check</button>
        <button className="button primary" disabled={pending || !source.trim() || report.some((item) => !item.ok)}
          onClick={() => void submit(false)}>Import</button>
      </div>
      {report.length > 0 && <div aria-live="polite">
        <h3>Import report</h3>
        {report.map((item, index) => <div className="feature-row" key={index}>
          <div><strong>{item.slug || 'Problem ' + (index + 1)}</strong>
            <p className={item.ok ? 'muted' : 'error'}>{item.ok ? 'Ready' : item.error}</p>
            {item.languages.length > 0 && <p className="muted">{item.languages.join(', ')} | {item.visibleCases} visible and {item.hiddenCases} hidden tests</p>}
            {item.excludedLanguages.length > 0 && <p className="muted">Excluded languages would need compatible starters. {item.excludedLanguages.join(', ')}</p>}
          </div>
        </div>)}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
    <section className="feature-card" aria-labelledby="teacher-problems-heading">
      <h2 id="teacher-problems-heading">Imported problems</h2>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!list.data && !list.error && <p role="status">Loading your problems...</p>}
      {list.data?.problems.length === 0 && <p className="muted">Your imported problems will appear here.</p>}
      {list.data?.problems.map((problem) => <div className="feature-row" key={problem.slug}>
        <div><strong>{problem.title}</strong>
          <p className="muted">{problem.status === 'private' ? 'Private' : 'Approved'} | {problem.topic} | {problem.difficulty.toLowerCase()} | {problem.languages.join(', ')}</p>
        </div>
        <div className="inline-controls">
          <Link className="button" to={slugUrl(problem.slug)}>Open in solver</Link>
          {problem.canDelete && <button className="button" disabled={pending} onClick={() => void remove(problem)}>Delete</button>}
        </div>
      </div>)}
    </section>
  </main>;
}
