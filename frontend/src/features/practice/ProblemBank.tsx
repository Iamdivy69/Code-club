import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  FileJson,
  PencilLine,
  ScanSearch,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import type {
  ProblemBankActionReport, ProblemBankImportReport, ProblemBankPage, ProblemBankScope,
  ProblemBankStatus, ProblemBankTests,
} from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { Badge, DifficultyBadge, StatusBadge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { Dialog } from '../../ui/Dialog';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/States';
import { teacherProblemsPage } from '../platform/TeacherProblems';
import { slugUrl, useResource } from '../platform/resource';
import { SectionHeader } from '../admin/controls';
import { canOpenProblemBank, readProblemBundle } from './problem-bank-input';
import '../admin/admin.css';

const endpoint = '/practice/problem-bank';

const scopeLabels = { DRAFT: 'Draft', UNIVERSITY: 'University', PLATFORM: 'Platform' } satisfies Record<ProblemBankScope, string>;
const scopeTones: Record<ProblemBankScope, BadgeTone> = { DRAFT: 'neutral', UNIVERSITY: 'info', PLATFORM: 'accent' };
const statusLabels = {
  NOT_RUN: 'Not verified', PENDING: 'Verification queued', VERIFIED: 'Verified',
  UNVERIFIED: 'Starter checks passed', FAILED: 'Verification failed',
} satisfies Record<ProblemBankStatus, string>;
const statusTones: Record<ProblemBankStatus, BadgeTone> = {
  NOT_RUN: 'neutral', PENDING: 'warning', VERIFIED: 'success', UNVERIFIED: 'warning', FAILED: 'danger',
};
type Action = 'verify' | 'publish' | 'unpublish';

const languageLabel = (language: string) => language.charAt(0).toUpperCase() + language.slice(1);

function BundleImport({ onImport }: { onImport(): void }) {
  const [problems, setProblems] = useState<unknown[]>([]);
  const [report, setReport] = useState<ProblemBankImportReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function choose(file?: File) {
    setError('');
    setReport(undefined);
    setProblems([]);
    setFileName(file?.name ?? '');
    if (!file) return;
    setBusy(true);
    try {
      if (file.size >= 2 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 2 MiB.');
      setProblems(readProblemBundle(await file.text()));
    } catch (failure) {
      setError(failure instanceof SyntaxError ? 'This file is not valid JSON.' : errorMessage(failure, 'Could not read this file.'));
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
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
        setFileName('');
        if (fileRef.current) fileRef.current.value = '';
        if (data.problems.some((item) => item.imported)) onImport();
      }
    } catch (failure) {
      setError(errorMessage(failure, 'Could not process this bundle.'));
    } finally { setBusy(false); }
  }

  const valid = report?.problems.filter((item) => item.ok).length ?? 0;
  const invalid = report?.problems.filter((item) => !item.ok).length ?? 0;
  const canImport = problems.length > 0 && (!report || report.problems.some((item) => item.ok));

  return <section className="cc-card pb-import" data-testid="problem-bank-import">
    <div className="pb-import__head">
      <div>
        <h2>Import a problem bundle</h2>
        <p>Upload up to 50 problems in one JSON file. Every problem needs at least five hidden tests and a starter for each language it supports.</p>
      </div>
      <a className="inline-link" href={import.meta.env.BASE_URL + 'problem-bank-template.json'} download><FileJson size={15} aria-hidden="true" /> Bundle template</a>
    </div>

    <div className="pb-import__grid">
      <label className="admin-drop" data-ready={fileName ? 'true' : undefined}>
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" disabled={busy}
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void choose(file); }} />
        <span className="admin-drop__icon" aria-hidden="true">{fileName ? <FileJson size={24} /> : <UploadCloud size={24} />}</span>
        <strong>{fileName || 'Choose a JSON bundle'}</strong>
        <span>{problems.length ? problems.length + ' ' + (problems.length === 1 ? 'problem' : 'problems') + ' ready to check' : 'UTF-8 JSON · 1–50 problems · under 2 MiB'}</span>
      </label>
      <div className="pb-import__actions">
        <Button variant="secondary" icon={<ScanSearch size={15} />} disabled={busy || !problems.length} onClick={() => void upload(true)}>Check bundle</Button>
        <Button variant={canImport ? 'primary' : 'secondary'} disabled={busy || !canImport} onClick={() => void upload(false)}>Import valid problems</Button>
        <p className="admin-field-help">Checking is a dry run: it validates every problem and tests the starters without creating anything.</p>
      </div>
    </div>

    {busy && <p className="admin-working" role="status"><span className="cc-spinner cc-spin" aria-hidden="true"><FileJson size={15} /></span> Processing bundle…</p>}
    {error && <p className="error" role="alert">{error}</p>}

    {report && <div className="pb-report" aria-live="polite">
      <div className="pb-report__head">
        <h3>Bundle report</h3>
        <div className="pb-report__counts">
          <Badge tone="success" size="sm">{valid} ready</Badge>
          {invalid > 0 && <Badge tone="danger" size="sm">{invalid} {invalid === 1 ? 'needs' : 'need'} attention</Badge>}
        </div>
      </div>
      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Problem bundle validation report">
        <table className="cc-table admin-compact-table">
          <caption>Problem bundle validation report</caption>
          <thead><tr><th scope="col">#</th><th scope="col">Problem</th><th scope="col">Status</th><th scope="col">Languages</th><th scope="col">Tests</th></tr></thead>
          <tbody>{report.problems.map((item) => <tr key={item.index}>
            <td className="admin-number">{item.index + 1}</td>
            <td><strong>{item.slug || 'Problem ' + (item.index + 1)}</strong>{item.error && <p className="error">{item.error}</p>}</td>
            <td><Badge tone={item.ok ? 'success' : 'danger'} size="sm">{item.ok ? (item.imported ? 'Imported' : 'Ready') : 'Invalid'}</Badge></td>
            <td><div className="admin-tags">{(item.languages ?? []).map((language) => <Badge key={language} tone="accent" size="sm">{languageLabel(language)}</Badge>)}</div></td>
            <td className="admin-number">{item.visibleCases ?? '—'} public · {item.hiddenCases ?? '—'} hidden</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
  </section>;
}

function TestEditor({ slug, onSaved, onClose }: { slug: string; onSaved(): void; onClose(): void }) {
  const path = endpoint + '/' + encodeURIComponent(slug) + '/tests';
  const tests = useResource<ProblemBankTests>(path);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { contentVersion, ...cases } = tests.data ?? {};

  async function save(event: FormEvent<HTMLFormElement>) {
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

  return <Dialog
    open
    onClose={onClose}
    title={'Edit tests for ' + slug}
    description="Saving creates a new draft version and queues verification for every supported language."
    size="lg"
    dismissible={!busy}
    data-testid="problem-test-editor"
    footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      <Button type="submit" form="problem-test-form" variant="primary" loading={busy} disabled={!tests.data}>Save and verify</Button>
    </>}
  >
    {tests.error && <p className="error" role="alert">{tests.error}</p>}
    {!tests.data && !tests.error && <div className="admin-loading" role="status"><span className="cc-skeleton" style={{ width: '100%', height: 220, borderRadius: 'var(--radius-md)' }} /><span className="sr-only">Loading tests…</span></div>}
    {tests.data && <form id="problem-test-form" onSubmit={save} className="pb-editor">
      <div className="pb-editor__hint">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>Examples, public tests and hidden tests are all edited together. Hidden tests never appear in the solver.</span>
      </div>
      <label>Examples, public tests and hidden tests
        <textarea className="font-mono" rows={18} value={draft ?? JSON.stringify(cases, null, 2)} onChange={(event) => setDraft(event.target.value)} disabled={busy} spellCheck={false} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
    </form>}
  </Dialog>;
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
  const manageable = rows.filter((row) => row.canManage);
  const allChecked = manageable.length > 0 && manageable.every((row) => selected.includes(row.slug));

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

  const columns: DataColumn<ProblemBankPage['problems'][number]>[] = [
    {
      key: 'select',
      header: <input type="checkbox" aria-label="Select all manageable problems on this page" checked={allChecked}
        disabled={!manageable.length || busy}
        onChange={(event) => setSelected(event.target.checked ? manageable.map((row) => row.slug) : [])} />,
      width: '44px',
      render: (row) => row.canManage
        ? <input type="checkbox" aria-label={'Select ' + row.title} disabled={busy} checked={selected.includes(row.slug)}
          onChange={(event) => setSelected(event.target.checked ? [...selected, row.slug] : selected.filter((slug) => slug !== row.slug))} />
        : <span className="admin-muted-mark">—</span>,
    },
    {
      key: 'problem',
      header: 'Problem',
      sortable: true,
      sortValue: (row) => row.title,
      render: (row) => <div className="pb-problem">
        <Link to={slugUrl(row.slug)}>{row.title}</Link>
        <div className="admin-tags">
          <Badge tone="neutral" size="sm">{row.topic}</Badge>
          <DifficultyBadge difficulty={row.difficulty} />
        </div>
      </div>,
    },
    {
      key: 'owner',
      header: 'Owner',
      sortable: true,
      sortValue: (row) => row.owner ?? '',
      render: (row) => <span className="admin-activity">{row.owner ?? <span className="muted">Deleted account</span>}</span>,
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (row) => <Badge tone={scopeTones[row.scope]} size="sm">{scopeLabels[row.scope]}</Badge>,
    },
    {
      key: 'verification',
      header: 'Verification',
      render: (row) => <div className="pb-verification">
        <StatusBadge tone={statusTones[row.status]}>{statusLabels[row.status]}</StatusBadge>
        {row.verification
          ? <details className="pb-langs">
            <summary>Language results</summary>
            <ul>{row.verification.languages.map((result) => <li key={result.language}>
              <Badge tone={result.status === 'passed' ? 'success' : 'danger'} size="sm">{languageLabel(result.language)} · {result.status === 'passed' ? 'Passed' : 'Failed'}</Badge>
              <span>{result.method}</span>
              <span>{result.durationMs} ms</span>
              {result.reason && <small>{result.reason}</small>}
            </li>)}</ul>
          </details>
          : <div className="admin-tags">{row.languages.map((language) => <Badge key={language} tone="neutral" size="sm">{languageLabel(language)}</Badge>)}</div>}
      </div>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'end',
      render: (row) => row.canManage ? <div className="admin-row-actions">
        <Button size="sm" variant="secondary" disabled={busy || row.status === 'PENDING'} onClick={() => void act('verify', [row.slug])}>Verify</Button>
        {row.scope === 'DRAFT'
          ? <Button size="sm" variant="primary" disabled={busy || row.status !== 'VERIFIED'} onClick={() => void act('publish', [row.slug])}>Publish</Button>
          : <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act('unpublish', [row.slug])}>Unpublish</Button>}
        <Button size="sm" variant="ghost" icon={<PencilLine size={14} />} onClick={() => setEditing(row.slug)}>Edit tests</Button>
      </div> : <span className="muted">View only</span>,
    },
  ];

  return <main className="catalogue feature-page pb-page" data-testid="problem-bank">
    <PageHeader
      title="Problem Bank"
      subtitle="Draft, verify and publish judged problems. Verification runs every starter against the tests before a problem reaches the catalogue."
      actions={<Link className="cc-btn cc-btn--secondary" to={teacherProblemsPage}>Earlier imports</Link>}
      data-testid="problem-bank-header"
    />

    <BundleImport onImport={() => { setPage(1); reload(); }} />

    <section className="admin-section pb-bank">
      <SectionHeader
        title="Catalogue"
        description="Filter the bank, verify starters per language, then publish to a university or platform-wide."
        meta={data && <Badge tone="neutral">{rows.length} on this page</Badge>}
      />

      <div className="pb-filters">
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

      <div className="pb-actionbar">
        <span className="pb-actionbar__count">{checked.length} selected</span>
        <div className="pb-actionbar__actions">
          <Button size="sm" variant="secondary" disabled={!checked.length || busy} onClick={() => void act('verify', checked.map((row) => row.slug))}>Verify selected</Button>
          <Button size="sm" variant={checked.some((row) => row.status === 'VERIFIED') && !busy ? 'primary' : 'secondary'} disabled={!checked.some((row) => row.status === 'VERIFIED') || busy}
            onClick={() => void act('publish', checked.map((row) => row.slug))}>{scope === 'PLATFORM' ? 'Publish platform-wide' : 'Publish to university'}</Button>
          <Button size="sm" variant="secondary" disabled={!checked.some((row) => row.scope !== 'DRAFT') || busy}
            onClick={() => void act('unpublish', checked.map((row) => row.slug))}>Unpublish selected</Button>
        </div>
      </div>

      {(error || listError) && <p className="error" role="alert">{error || listError}</p>}
      {notice && <p className="admin-note admin-note--success" role="status">{notice}</p>}
      {report?.problems.some((row) => !row.ok) && <ul className="error pb-action-errors">
        {report.problems.filter((row) => !row.ok).map((row) => <li key={row.slug}>{row.slug} — {row.error}</li>)}
      </ul>}

      {!data && !listError && <DataTable
        rows={[]}
        columns={columns}
        rowKey={(row) => row.slug}
        caption="Problem Bank catalogue"
        loading
        data-testid="problem-bank-table"
        className="admin-table--wide"
      />}
      {data && (rows.length > 0 ? <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.slug}
        rowHeader="problem"
        caption="Problem Bank catalogue"
        rowProps={(row) => ({ 'data-selected': selected.includes(row.slug) ? 'true' : undefined })}
        data-testid="problem-bank-table"
        className="admin-table--wide"
      /> : <EmptyState
        icon={<ShieldCheck size={20} />}
        title={Object.values(filter).some(Boolean) ? 'No problems match these filters' : 'No problems in the bank yet'}
        description={Object.values(filter).some(Boolean) ? 'Try a different scope, status, owner, topic or difficulty.' : 'Import a bundle to create drafts, or approve a teacher submission from the earlier imports page.'}
      />)}

      {(page > 1 || data?.hasNext) && <nav className="pb-pager" aria-label="Problem Bank pages">
        <Button size="sm" variant="secondary" icon={<ChevronLeft size={15} />} disabled={page === 1} onClick={() => { setPage(page - 1); setSelected([]); }}>Previous</Button>
        <span>Page {page}</span>
        <Button size="sm" variant="secondary" iconRight={<ChevronRight size={15} />} disabled={!data?.hasNext} onClick={() => { setPage(page + 1); setSelected([]); }}>Next</Button>
      </nav>}
    </section>

    {editing && <TestEditor key={editing} slug={editing} onClose={() => setEditing('')} onSaved={reload} />}
  </main>;
}

export function ProblemBank() {
  const { user } = useSession();
  return canOpenProblemBank(user?.role) ? <Bank /> : <Navigate replace to="/practice" />;
}
