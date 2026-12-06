import { useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, FileJson, Trash2, UploadCloud } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { Badge, DifficultyBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { Dialog } from '../../ui/Dialog';
import { PageHeader } from '../../ui/PageHeader';
import { languageLabel } from '../practice/language-labels';
import { EmptyState } from '../../ui/States';
import { SectionHeader } from '../admin/controls';
import { slugUrl, useResource } from './resource';
import '../admin/admin.css';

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

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const formatDate = (value: string) => {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? date.format(new Date(parsed)) : '—';
};

export function TeacherProblems() {
  const { user } = useSession();
  if (!user || user.role === 'STUDENT') return <Navigate replace to="/practice/competitions" />;
  return <ProblemImports />;
}

function ProblemImports() {
  const list = useResource<{ problems: ImportedProblem[] }>(path);
  const [source, setSource] = useState('');
  const [fileName, setFileName] = useState('');
  const [report, setReport] = useState<Report[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState<ImportedProblem>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const mutating = pending || deleteBusy;

  function updateSource(value: string) {
    setSource(value); setReport([]); setError(''); setMessage('');
  }

  async function loadFile(file: File) {
    setPending(true);
    setFileName(file.name);
    try {
      if (file.size > maxBytes) { setFileName(''); setError('Choose a JSON file under 2 MB.'); return; }
      // Read and validate the file before replacing the editor's current source.
      updateSource(await file.text());
    } catch { setError('Could not read that file.'); setFileName(''); }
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
        setFileName('');
        setMessage(data.problems.length === 1 ? 'Problem imported.' : data.problems.length + ' problems imported.');
        list.reload();
      }
      setReport(data.problems);
    } catch (reason) {
      setError(errorMessage(reason, 'Could not process these problems.'));
      if (isAxiosError<{ problems?: Report[] }>(reason)) setReport(reason.response?.data?.problems ?? []);
    } finally { setPending(false); }
  }

  async function remove() {
    if (!deleting) return;
    setDeleteBusy(true); setError(''); setMessage('');
    try {
      await api.delete(path + '/' + encodeURIComponent(deleting.slug));
      setMessage('Problem deleted.');
      setDeleting(undefined);
      list.reload();
    } catch (reason) {
      setError(errorMessage(reason, 'Could not delete this problem.'));
      setDeleting(undefined);
      list.reload();
    } finally { setDeleteBusy(false); }
  }

  const columns = useMemo<DataColumn<ImportedProblem>[]>(() => [
    {
      key: 'title',
      header: 'Problem',
      sortable: true,
      sortValue: (problem) => problem.title,
      render: (problem) => <div className="admin-class-cell"><strong>{problem.title}</strong><span>{problem.slug}</span></div>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (problem) => problem.status,
      render: (problem) => <Badge tone={problem.status === 'private' ? 'warning' : 'success'} size="sm">{problem.status === 'private' ? 'Private' : 'Approved'}</Badge>,
    },
    {
      key: 'topic',
      header: 'Topic',
      sortable: true,
      sortValue: (problem) => problem.topic,
      render: (problem) => <div className="admin-tags"><Badge tone="neutral" size="sm">{problem.topic}</Badge><DifficultyBadge difficulty={problem.difficulty} /></div>,
    },
    {
      key: 'languages',
      header: 'Languages',
      render: (problem) => <div className="admin-tags">{problem.languages.map((language) => <Badge key={language} tone="accent" size="sm">{languageLabel(language)}</Badge>)}</div>,
    },
    {
      key: 'createdAt',
      header: 'Added',
      align: 'end',
      sortable: true,
      sortValue: (problem) => problem.createdAt,
      render: (problem) => <span className="admin-number">{formatDate(problem.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'end',
      render: (problem) => <div className="admin-row-actions">
        <Link className="cc-btn cc-btn--secondary cc-btn--sm" to={slugUrl(problem.slug)}>Open solver</Link>
        {problem.canDelete && <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} disabled={mutating} onClick={() => setDeleting(problem)}>Delete</Button>}
      </div>,
    },
  ], [mutating]);

  return <main className="catalogue feature-page tp-page" data-testid="teacher-problems">
    <PageHeader
      title="My problems"
      subtitle="Import problems for your contests. A super admin can approve a problem for public practice."
      breadcrumbs={[{ label: 'Competitions', to: '/practice/competitions' }, { label: 'My problems' }]}
      actions={<a className="cc-btn cc-btn--secondary" href={import.meta.env.BASE_URL + 'teacher-problem-template.json'} download><Download size={15} aria-hidden="true" /><span className="cc-btn__label">Download template</span></a>}
      data-testid="teacher-problems-header"
    />

    <section className="admin-section">
      <SectionHeader
        title="Import problems"
        description="Paste a bundle or choose a JSON file. Check first; importing creates private problems that only you can use."
        meta={<Badge tone="neutral">1–20 per batch</Badge>}
      />
      <div className="cc-card tp-import">
        <div className="tp-import__grid">
          <div className="tp-import__source">
            <label className="admin-drop" data-ready={fileName ? 'true' : undefined}>
              <input type="file" accept=".json,application/json" disabled={mutating} className="sr-only" onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void loadFile(file);
              }} />
              <span className="admin-drop__icon" aria-hidden="true">{fileName ? <FileJson size={24} /> : <UploadCloud size={24} />}</span>
              <strong>{fileName || 'Choose a JSON file'}</strong>
              <span>Bundle of 1–20 problems · up to 2 MB</span>
            </label>
            <label className="tp-import__label">Problem JSON
              <textarea className="font-mono" rows={12} spellCheck={false} value={source}
                disabled={mutating} onChange={(event) => updateSource(event.target.value)} placeholder="Paste the problem bundle here, or choose a file above." />
            </label>
          </div>
          <aside className="tp-import__aside">
            <h3>Before you import</h3>
            <ul>
              <li>Use the template so the required fields are present.</li>
              <li>Each problem needs starters and at least five hidden tests.</li>
              <li>Check reports every language and test count before importing.</li>
            </ul>
            <div className="tp-import__actions">
              <Button variant="secondary" icon={<CheckCircle2 size={15} />} disabled={mutating || !source.trim()} onClick={() => void submit(true)}>Check</Button>
              <Button variant={!mutating && source.trim() && !report.some((item) => !item.ok) ? 'primary' : 'secondary'} disabled={mutating || !source.trim() || report.some((item) => !item.ok)} onClick={() => void submit(false)}>Import</Button>
            </div>
            {pending && <p className="admin-working" role="status"><span className="cc-spinner cc-spin" aria-hidden="true"><FileJson size={15} /></span> Processing…</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {message && <p className="admin-note admin-note--success" role="status">{message}</p>}
          </aside>
        </div>

        {report.length > 0 && <div className="tp-report" aria-live="polite">
          <h3>Import report</h3>
          <div className="tp-report__rows">
            {report.map((item, index) => <article className="tp-report__row" key={(item.slug || 'problem') + '-' + index} data-ok={item.ok ? 'true' : 'false'}>
              <span className="tp-report__icon" aria-hidden="true">{item.ok ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
              <div className="tp-report__copy">
                <strong>{item.slug || 'Problem ' + (index + 1)}</strong>
                {item.ok
                  ? <p>{item.visibleCases} public · {item.hiddenCases} hidden tests</p>
                  : <p className="error">{item.error}</p>}
                {item.languages.length > 0 && <div className="admin-tags">{item.languages.map((language) => <Badge key={language} tone="success" size="sm">{languageLabel(language)}</Badge>)}</div>}
                {item.excludedLanguages.length > 0 && <p className="admin-field-help">Excluded (no compatible starter): {item.excludedLanguages.map(languageLabel).join(', ')}</p>}
              </div>
              <Badge tone={item.ok ? 'success' : 'danger'} size="sm">{item.ok ? 'Ready' : 'Needs attention'}</Badge>
            </article>)}
          </div>
        </div>}
      </div>
    </section>

    <section className="admin-section">
      <SectionHeader
        title="Imported problems"
        description="Private problems are only visible to you until a super admin approves them for public practice."
        meta={<Badge tone="neutral">{list.data ? `${list.data.problems.length} ${list.data.problems.length === 1 ? 'problem' : 'problems'}` : '— problems'}</Badge>}
      />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!list.data && !list.error && <div className="admin-loading" role="status"><div className="admin-loading__row"><span className="cc-skeleton" style={{ width: '32%', height: 14 }} /><span className="cc-skeleton" style={{ width: '58%', height: 10 }} /></div><span className="sr-only">Loading your problems…</span></div>}
      {list.data && (list.data.problems.length > 0 ? <DataTable
        rows={list.data.problems}
        columns={columns}
        rowKey={(problem) => problem.slug}
        rowHeader="title"
        caption="Problems you imported"
        data-testid="teacher-problems-table"
        className="admin-table--wide"
      /> : <EmptyState icon={<FileJson size={20} />} title="No imported problems yet" description="Import your first bundle above. Problems stay private until they are approved." />)}
    </section>

    <Dialog
      open={Boolean(deleting)}
      onClose={() => { if (!deleteBusy) setDeleting(undefined); }}
      title="Delete this problem?"
      description="The problem is removed from your imports. It cannot be recovered."
      size="sm"
      dismissible={!deleteBusy}
      footer={<>
        <Button variant="ghost" onClick={() => setDeleting(undefined)} disabled={deleteBusy}>Cancel</Button>
        <Button variant="danger" loading={deleteBusy} onClick={() => void remove()}>Delete problem</Button>
      </>}
    >
      {deleting && <p className="admin-dialog-count"><strong>{deleting.title}</strong><span>{deleting.slug}</span></p>}
    </Dialog>

    <Link className="back-link admin-back" to="/practice/competitions"><ArrowLeft size={16} aria-hidden="true" /> All competitions</Link>
  </main>;
}
