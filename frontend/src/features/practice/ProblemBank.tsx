import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type {
  ProblemBankActionReport, ProblemBankImportReport, ProblemBankPage, ProblemBankScope,
  ProblemBankStatus, ProblemBankTests,
} from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { teacherProblemsPage } from '../platform/TeacherProblems';
import { slugUrl, useResource } from '../platform/resource';
import { canOpenProblemBank, readProblemBundle } from './problem-bank-input';
import './problem-bank.css';

const endpoint = '/practice/problem-bank';

const scopeLabels = { DRAFT: 'Draft', UNIVERSITY: 'University', PLATFORM: 'Platform' } satisfies Record<ProblemBankScope, string>;
const statusLabels = {
  NOT_RUN: 'Not verified', PENDING: 'Verification queued', VERIFIED: 'Verified',
  UNVERIFIED: 'Starter checks passed', FAILED: 'Verification failed',
} satisfies Record<ProblemBankStatus, string>;
type Action = 'verify' | 'publish' | 'unpublish';

function BundleImport({ onImport }: { onImport(): void }) {
  const [problems, setProblems] = useState<unknown[]>([]);
  const [report, setReport] = useState<ProblemBankImportReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function choose(file?: File) {
    setError('');
    setReport(undefined);
    setProblems([]);
    if (!file) return;
    setBusy(true);
    try {
      if (file.size >= 2 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 2 MiB.');
      setProblems(readProblemBundle(await file.text()));
    } catch (failure) {
      setError(failure instanceof SyntaxError ? 'This file is not valid JSON.' : errorMessage(failure, 'Could not read this file.'));
    } finally { setBusy(false); }
  }

  async function upload(preview: boolean) {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<ProblemBankImportReport>(endpoint + '/import?dryRun=' + preview, { problems });
      setReport(data);
      if (!preview) {
        setProblems([]);
        if (data.problems.some((item) => item.imported)) onImport();
      }
    } catch (failure) {
      setError(errorMessage(failure, 'Could not process this bundle.'));
    } finally { setBusy(false); }
  }

  return <details className="feature-card bank-import">
    <summary>Import a problem bundle</summary>
    <p>Upload up to 50 problems in one JSON file. Include at least five hidden tests per problem.</p>
    <p><a className="inline-link" href="/problem-bank-template.json" download>Download bundle template</a></p>
    <label>Bundle file<input type="file" accept=".json,application/json" disabled={busy}
      onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void choose(file); }} /></label>
    <div className="inline-actions">
      <button className="button" disabled={busy || !problems.length} onClick={() => void upload(true)}>Check bundle</button>
      <button className="button primary" disabled={busy || !problems.length} onClick={() => void upload(false)}>Import valid problems</button>
    </div>
    {busy && <p role="status">Processing bundle...</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {report && <div aria-live="polite">
      <h3>Bundle report</h3>
      <ol>{report.problems.map((item) => <li key={item.index}>
        <strong>{item.slug || 'Problem ' + (item.index + 1)}</strong>{' '}
        {item.ok ? (item.imported ? 'Imported as draft' : 'Ready to import') + ' (' + item.visibleCases + ' public, ' + item.hiddenCases + ' hidden)'
          : <span className="error">{item.error}</span>}
      </li>)}</ol>
    </div>}
  </details>;
}

function TestEditor({ slug, onSaved, onClose }: { slug: string; onSaved(): void; onClose(): void }) {
  const path = endpoint + '/' + encodeURIComponent(slug) + '/tests';
  const tests = useResource<ProblemBankTests>(path);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { contentVersion, ...cases } = tests.data ?? {};

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    let payload: object;
    try {
      const value = JSON.parse(draft ?? JSON.stringify(cases));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      payload = { ...value, contentVersion };
    } catch { setError('Enter a valid JSON object.'); return; }
    setBusy(true);
    try {
      await api.put(path, payload);
      onSaved();
      onClose();
    } catch (failure) { setError(errorMessage(failure, 'Could not save the tests.')); }
    finally { setBusy(false); }
  }

  return <section className="feature-card bank-test-editor">
    <h2>Edit tests for {slug}</h2>
    {tests.error ? <p className="error" role="alert">{tests.error}</p> : !tests.data ? <p role="status">Loading tests...</p> :
      <form onSubmit={save}>
        <p>Saving creates a new draft version and queues verification.</p>
        <label>Examples, public tests and hidden tests
          <textarea rows={14} value={draft ?? JSON.stringify(cases, null, 2)} onChange={(event) => setDraft(event.target.value)} disabled={busy} />
        </label>
        <button className="button primary" disabled={busy}>Save and verify</button>
      </form>}
    <button className="button" onClick={onClose} disabled={busy}>Close test editor</button>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}

function Bank() {
  const [filter, setFilter] = useState({ scope: '', status: '', owner: '', topic: '', difficulty: '' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<ProblemBankActionReport>();
  const params = new URLSearchParams(Object.entries(filter).filter(([, value]) => value.trim()));
  params.set('page', String(page));
  const { data, error: listError, reload } = useResource<ProblemBankPage>(endpoint + '?' + params);
  const pending = data?.problems.some((item) => item.status === 'PENDING');
  const scope = data?.canPublishPlatform ? 'PLATFORM' : 'UNIVERSITY';
  const rows = data?.problems ?? [];
  const checked = rows.filter((row) => row.canManage && selected.includes(row.slug));

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [pending, reload]);

  function changeFilter(key: keyof typeof filter, value: string) {
    setFilter((current) => ({ ...current, [key]: value }));
    setSelected([]);
    setPage(1);
  }

  async function act(action: Action, slugs: string[]) {
    setBusy(true);
    setReport(undefined);
    setNotice('');
    setError('');
    try {
      const { data: result } = await api.post<ProblemBankActionReport>(endpoint + '/actions', {
        action, slugs, ...(action === 'publish' && { scope }),
      });
      setReport(result);
      setSelected(result.problems.filter((item) => !item.ok).map((item) => item.slug));
      const applied = result.problems.filter((item) => item.ok).length;
      setNotice(applied + (applied === 1 ? ' problem ' : ' problems ') +
        (action === 'verify' ? 'queued for verification.' : action === 'publish' ? 'published.' : 'unpublished.'));
      reload();
    } catch (failure) { setError(errorMessage(failure, 'Could not complete the action.')); }
    finally { setBusy(false); }
  }

  return <main className="catalogue feature-page problem-bank">
    <header className="catalogue-header"><h1>Problem Bank</h1><Link className="inline-link" to={teacherProblemsPage}>Earlier imports</Link></header>
    <BundleImport onImport={() => { setPage(1); reload(); }} />
    <section className="feature-card" aria-label="Bank problems">
      <div className="bank-filters">
        <label>Scope<select value={filter.scope} onChange={(event) => changeFilter('scope', event.target.value)}>
          <option value="">All scopes</option>
          {Object.entries(scopeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Verification<select value={filter.status} onChange={(event) => changeFilter('status', event.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Owner<input type="search" maxLength={100} value={filter.owner} onChange={(event) => changeFilter('owner', event.target.value)} /></label>
        <label>Topic<input type="search" maxLength={50} value={filter.topic} onChange={(event) => changeFilter('topic', event.target.value)} /></label>
        <label>Difficulty<select value={filter.difficulty} onChange={(event) => changeFilter('difficulty', event.target.value)}>
          <option value="">All difficulties</option><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option>
        </select></label>
      </div>
      <div className="inline-actions bank-actions">
        <label className="check-label"><input type="checkbox" checked={checked.length > 0 && checked.length === rows.filter((row) => row.canManage).length}
          disabled={!rows.some((row) => row.canManage) || busy}
          onChange={(event) => setSelected(event.target.checked ? rows.filter((row) => row.canManage).map((row) => row.slug) : [])} />Select all on page</label>
        <span>{checked.length} selected</span>
        <button className="button" disabled={!checked.length || busy} onClick={() => void act('verify', checked.map((row) => row.slug))}>Verify selected</button>
        <button className="button primary" disabled={!checked.some((row) => row.status === 'VERIFIED') || busy}
          onClick={() => void act('publish', checked.map((row) => row.slug))}>{scope === 'PLATFORM' ? 'Publish platform-wide' : 'Publish to university'}</button>
        <button className="button" disabled={!checked.some((row) => row.scope !== 'DRAFT') || busy}
          onClick={() => void act('unpublish', checked.map((row) => row.slug))}>Unpublish selected</button>
      </div>
      {(error || listError) && <p className="error" role="alert">{error || listError}</p>}
      {notice && <p role="status">{notice}</p>}
      {report?.problems.some((row) => !row.ok) && <ul className="error">
        {report.problems.filter((row) => !row.ok).map((row) => <li key={row.slug}>{row.slug} ({row.error})</li>)}
      </ul>}
      {data ? rows.length ? <div className="bank-table"><table>
        <thead><tr><th scope="col">Select</th><th scope="col">Problem</th><th scope="col">Owner</th><th scope="col">Scope</th>
          <th scope="col">Verification</th><th scope="col">Actions</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.slug}>
          <td>{row.canManage && <input type="checkbox" aria-label={'Select ' + row.title} disabled={busy} checked={selected.includes(row.slug)}
            onChange={(event) => setSelected(event.target.checked ? [...selected, row.slug] : selected.filter((slug) => slug !== row.slug))} />}</td>
          <td><Link className="inline-link" to={slugUrl(row.slug)}>{row.title}</Link><br /><small>{row.topic} / {row.difficulty.toLowerCase()}</small></td>
          <td>{row.owner ?? 'Deleted account'}</td><td>{scopeLabels[row.scope]}</td>
          <td><strong>{statusLabels[row.status]}</strong>
            {row.verification && <details><summary>Language results</summary><ul>{row.verification.languages.map((result) =>
              <li key={result.language}>{result.language} ({result.method}, {result.status}, {result.durationMs} ms){result.reason && ' - ' + result.reason}</li>)}</ul></details>}
            {!row.verification && <small>{row.languages.join(', ')}</small>}
          </td>
          <td>{row.canManage && <div className="inline-actions">
            <button className="button" disabled={busy || row.status === 'PENDING'} onClick={() => void act('verify', [row.slug])}>Verify</button>
            {row.scope === 'DRAFT'
              ? <button className="button" disabled={busy || row.status !== 'VERIFIED'} onClick={() => void act('publish', [row.slug])}>Publish</button>
              : <button className="button" disabled={busy} onClick={() => void act('unpublish', [row.slug])}>Unpublish</button>}
            <button className="button" onClick={() => setEditing(row.slug)}>Edit tests</button>
          </div>}</td>
        </tr>)}</tbody>
      </table></div> : <p>No problems match these filters.</p> : !listError && <p role="status">Loading problems...</p>}
      {(page > 1 || data?.hasNext) && <div className="inline-actions">
        <button className="button" disabled={page === 1} onClick={() => { setPage(page - 1); setSelected([]); }}>Previous</button>
        <span>Page {page}</span>
        <button className="button" disabled={!data?.hasNext} onClick={() => { setPage(page + 1); setSelected([]); }}>Next</button>
      </div>}
    </section>
    {editing && <TestEditor key={editing} slug={editing} onClose={() => setEditing('')} onSaved={reload} />}
  </main>;
}

export function ProblemBank() {
  const { user } = useSession();
  return canOpenProblemBank(user?.role) ? <Bank /> : <Navigate replace to="/practice" />;
}
