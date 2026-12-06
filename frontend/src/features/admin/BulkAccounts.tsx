import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GraduationCap,
  RotateCcw,
  UploadCloud,
  UsersRound,
  Building2,
} from 'lucide-react';
import type {
  AdminBulkFailure, AdminBulkImport, AdminBulkKind, AdminBulkPreview, AdminUniversity,
} from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Badge, StatusBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { useResource } from '../platform/resource';
import { adminApi, LoadState, MetricStrip, SectionHeader, UniversityOptions } from './controls';
import { importResultsCsv } from './import-results';

const fileLimit = 2 * 1024 * 1024;

function saveCsv(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const steps = [
  { label: 'Upload CSV', hint: 'Choose the accounts and file' },
  { label: 'Review rows', hint: 'Check valid and invalid rows' },
  { label: 'Confirm import', hint: 'Create the accounts' },
  { label: 'Results', hint: 'Download passwords and failures' },
];

function Stepper({ step }: { step: number }) {
  return <ol className="admin-stepper" aria-label="Import progress">
    {steps.map((item, index) => (
      <li key={item.label} data-state={index < step ? 'complete' : index === step ? 'current' : 'upcoming'} aria-current={index === step ? 'step' : undefined}>
        <span className="admin-stepper__marker" aria-hidden="true">{index < step ? <Check size={14} /> : index + 1}</span>
        <span className="admin-stepper__copy">
          <strong>{item.label}</strong>
          <small>{item.hint}</small>
        </span>
      </li>
    ))}
  </ol>;
}

export function BulkAccounts({ platform }: { platform: boolean }) {
  return platform ? <PlatformBulkAccounts /> : <ImportForm />;
}

function PlatformBulkAccounts() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  const [universityId, setUniversity] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className="admin-section" data-testid="bulk-import">
    <SectionHeader
      title="Bulk account import"
      description="Create many accounts from a CSV. Validate first, review every row, then import."
      meta={<Badge tone="accent">Students or teachers</Badge>}
      actions={<label className="admin-scope">University
        <select value={universityId} disabled={busy || !schools.data} onChange={(event) => setUniversity(event.target.value)}>
          <UniversityOptions universities={schools.data} />
        </select>
      </label>}
    />
    {schools.error && <LoadState error={schools.error} loading={false} retry={schools.reload} />}
    {!schools.data && !schools.error && <p className="admin-note" role="status">Loading universities…</p>}
    {!universityId ? <>
      <Stepper step={0} />
      <section className="cc-card admin-import">
        <div className="admin-import__grid">
          <div className="admin-drop admin-drop--static">
            <span className="admin-drop__icon" aria-hidden="true"><Building2 size={24} /></span>
            <strong>Choose a university above</strong>
            <span>Imported students and teachers are created inside one university at a time.</span>
          </div>
          <div className="admin-import__aside">
            <h3>What happens next</h3>
            <ul>
              <li>Pick the university and account type.</li>
              <li>Upload a CSV and review every row.</li>
              <li>Confirm the import and download the generated passwords.</li>
            </ul>
          </div>
        </div>
      </section>
    </> : <ImportForm key={universityId} universityId={universityId} onBusy={setBusy} embedded />}
  </section>;
}

function FailureTable({ rows }: { rows: AdminBulkFailure[] }) {
  if (!rows.length) return null;
  return <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Rows that need attention">
    <table className="cc-table admin-compact-table">
      <caption>Rows that need attention</caption>
      <thead><tr><th scope="col">Row</th><th scope="col">Email</th><th scope="col">Problem</th></tr></thead>
      <tbody>{rows.map(({ row, email, error }) => <tr key={row}>
        <td className="admin-number">{row}</td>
        <td>{email || '—'}</td>
        <td><span className="error">{error}</span></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

type Upload = { csv: string; fileName: string; universityId?: string };

function ImportForm({ universityId, onBusy, embedded = false }: { universityId?: string; onBusy?(busy: boolean): void; embedded?: boolean }) {
  const [kind, setKind] = useState<AdminBulkKind>('students');
  const [preview, setPreview] = useState<{ upload: Upload; report: AdminBulkPreview }>();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<AdminBulkImport>();
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const base = adminApi + '/bulk/' + kind;
  const step = result ? 3 : confirming ? 2 : preview ? 1 : 0;

  function changeBusy(value: boolean) {
    setBusy(value);
    onBusy?.(value);
  }

  function clearResults() {
    setPreview(undefined);
    setConfirming(false);
    setResult(undefined);
    setDownloaded(false);
    setError('');
  }

  function changeKind(next: AdminBulkKind) {
    if (next === kind) return;
    setKind(next);
    setFileName('');
    if (fileInput.current) fileInput.current.value = '';
    clearResults();
  }

  async function downloadTemplate() {
    changeBusy(true);
    setError('');
    try {
      const { data } = await api.get<string>(base + '/template', { responseType: 'text' });
      saveCsv(kind + '_import_template.csv', data);
    } catch (reason) { setError(errorMessage(reason, 'Could not download the template.')); }
    finally { changeBusy(false); }
  }

  async function preflight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = fileInput.current?.files?.[0];
    if (!file || file.size > fileLimit) {
      setError('Choose a UTF-8 CSV file under 2 MB.');
      return;
    }
    clearResults();
    changeBusy(true);
    let csv: string;
    try {
      csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      setError('Choose a UTF-8 CSV file. Check its encoding and try again.');
      changeBusy(false);
      return;
    }
    try {
      const upload = { csv, fileName: file.name, universityId };
      const { data } = await api.post<AdminBulkPreview>(base + '/validate-csv', upload);
      setPreview({ upload, report: data });
    } catch (reason) { setError(errorMessage(reason, 'The CSV could not be validated.')); }
    finally { changeBusy(false); }
  }

  async function confirm() {
    if (!preview) return;
    changeBusy(true);
    setError('');
    try {
      const { data } = await api.post<AdminBulkImport>(base + '/upload-csv', preview.upload);
      setResult(data);
      setPreview(undefined);
      setConfirming(false);
      if (fileInput.current) fileInput.current.value = '';
    } catch (reason) {
      setError(errorMessage(reason, 'Could not complete the import.'));
      setConfirming(false);
    } finally { changeBusy(false); }
  }

  function downloadResult() {
    if (!result) return;
    saveCsv(kind + '_import_results.csv', importResultsCsv(result));
    setResult({ ...result, success: result.success.map(({ temporaryPassword: _password, ...row }) => row) });
    setDownloaded(true);
  }

  function startOver() {
    clearResults();
    setFileName('');
    if (fileInput.current) fileInput.current.value = '';
  }

  const card = <section className="cc-card admin-import">
      {step === 0 && <form className="admin-import__upload" onSubmit={preflight}>
        <div className="admin-segmented" role="group" aria-label="Account type">
          <button type="button" aria-pressed={kind === 'students'} disabled={busy} onClick={() => changeKind('students')}>
            <UsersRound size={16} aria-hidden="true" /> Students
          </button>
          <button type="button" aria-pressed={kind === 'teachers'} disabled={busy} onClick={() => changeKind('teachers')}>
            <GraduationCap size={16} aria-hidden="true" /> Teachers
          </button>
        </div>

        <div className="admin-import__grid">
          <label className="admin-drop" data-ready={fileName ? 'true' : undefined}>
            <input
              required
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              className="sr-only"
              onChange={(event) => {
                setFileName(event.target.files?.[0]?.name ?? '');
                clearResults();
              }}
            />
            <span className="admin-drop__icon" aria-hidden="true">{fileName ? <FileSpreadsheet size={24} /> : <UploadCloud size={24} />}</span>
            <strong>{fileName || 'Choose a CSV file'}</strong>
            <span>UTF-8 · up to 2 MB · up to 2,000 accounts</span>
          </label>

          <div className="admin-import__aside">
            <h3>Before you upload</h3>
            <ul>
              <li>Download the template so column names and order match.</li>
              <li>Leave a password blank to generate a temporary one.</li>
              <li>Invalid rows are reported and never imported.</li>
            </ul>
            <Button variant="secondary" icon={<Download size={15} />} disabled={busy} onClick={() => void downloadTemplate()}>Download template</Button>
          </div>
        </div>

        {busy && <p className="admin-working" role="status"><span className="cc-spinner cc-spin" aria-hidden="true"><FileSpreadsheet size={15} /></span> Working…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="admin-import__actions">
          <Button type="submit" variant={fileName ? 'primary' : 'secondary'} iconRight={<ArrowRight size={15} />} loading={busy}>Preview CSV</Button>
        </div>
      </form>}

      {step === 1 && preview && <div className="admin-import__review">
        <div className="admin-import__file"><FileSpreadsheet size={16} aria-hidden="true" /><strong>{preview.upload.fileName}</strong><span>{kind}</span></div>
        <MetricStrip label="Import preview totals" items={[
          { label: 'Rows in file', value: preview.report.summary.total },
          { label: 'Ready to import', value: preview.report.summary.valid, tone: 'success' },
          { label: 'Need attention', value: preview.report.summary.invalid, tone: preview.report.summary.invalid ? 'warning' : 'neutral' },
        ]} />
        {preview.report.invalid.length > 0 && <div className="admin-import__section">
          <h3><AlertTriangle size={16} aria-hidden="true" /> Rows that will be skipped</h3>
          <FailureTable rows={preview.report.invalid} />
        </div>}
        {preview.report.valid.length > 0 && <details className="admin-import__section admin-fold">
          <summary>View {preview.report.valid.length} ready {preview.report.valid.length === 1 ? 'row' : 'rows'}</summary>
          <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Rows ready to import">
            <table className="cc-table admin-compact-table">
              <caption>Rows ready to import</caption>
              <thead><tr><th scope="col">Row</th><th scope="col">Name</th><th scope="col">Email</th></tr></thead>
              <tbody>{preview.report.valid.map(({ row, name, email }) => <tr key={row}>
                <td className="admin-number">{row}</td><td>{name}</td><td>{email}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="admin-import__actions">
          <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={startOver} disabled={busy}>Choose another file</Button>
          <Button variant="primary" iconRight={<ArrowRight size={15} />} disabled={!preview.report.summary.valid}
            onClick={() => setConfirming(true)}>Review import</Button>
        </div>
      </div>}

      {step === 2 && preview && <div className="admin-import__confirm">
        <span className="admin-import__confirm-icon" aria-hidden="true"><AlertTriangle size={22} /></span>
        <h3>Import {preview.report.summary.valid} {kind}?</h3>
        <p>This creates {preview.report.summary.valid} {preview.report.summary.valid === 1 ? 'account' : 'accounts'} in one step. Generated temporary passwords appear only in the results download.</p>
        <dl className="admin-import__confirm-facts">
          <div><dt>File</dt><dd>{preview.upload.fileName}</dd></div>
          <div><dt>Ready</dt><dd>{preview.report.summary.valid}</dd></div>
          {preview.report.summary.invalid > 0 && <div><dt>Skipped</dt><dd>{preview.report.summary.invalid}</dd></div>}
        </dl>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="admin-import__actions">
          <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={() => setConfirming(false)} disabled={busy}>Back to review</Button>
          <Button variant="primary" loading={busy} onClick={() => void confirm()}>Import accounts now</Button>
        </div>
      </div>}

      {step === 3 && result && <div className="admin-import__result">
        <div className="admin-import__result-head">
          <span className="admin-import__result-icon" aria-hidden="true"><CheckCircle2 size={24} /></span>
          <div><h3>Import complete</h3><p role="status">{result.summary.successful} created · {result.summary.failed} failed</p></div>
          <StatusBadge tone={result.summary.failed ? 'warning' : 'success'}>{result.summary.failed ? 'Needs review' : 'All created'}</StatusBadge>
        </div>
        <MetricStrip label="Import results" items={[
          { label: 'Rows', value: result.summary.total },
          { label: 'Created', value: result.summary.successful, tone: 'success' },
          { label: 'Failed', value: result.summary.failed, tone: result.summary.failed ? 'danger' : 'neutral' },
        ]} />
        {result.failed.length > 0 && <div className="admin-import__section">
          <h3>Rows that failed</h3>
          <FailureTable rows={result.failed} />
        </div>}
        {!downloaded && <div className="admin-import__download">
          <div>
            <h3><Download size={16} aria-hidden="true" /> Download the results</h3>
            <p>{result.success.some((row) => row.temporaryPassword)
              ? 'This file contains temporary passwords. Download it now; passwords cannot be shown again.'
              : 'Keep a record of which rows were created and which failed.'}</p>
          </div>
          <Button variant="primary" icon={<Download size={15} />} onClick={downloadResult}>Download results CSV</Button>
        </div>}
        {downloaded && <div className="admin-import__download is-done">
          <div><h3><Check size={16} aria-hidden="true" /> Results downloaded</h3><p>Temporary passwords are no longer shown in this page.</p></div>
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="admin-import__actions">
          <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={startOver}>Start another import</Button>
        </div>
      </div>}

    </section>;

  if (embedded) return <><Stepper step={step} />{card}</>;
  return <section className="admin-section" data-testid="bulk-import">
    <SectionHeader
      title="Bulk account import"
      description="Create many accounts from a CSV. Validate first, review every row, then import."
      meta={<Badge tone={kind === 'students' ? 'accent' : 'violet'}>{kind === 'students' ? 'Students' : 'Teachers'}</Badge>}
    />
    <Stepper step={step} />
    {card}
  </section>;
}
