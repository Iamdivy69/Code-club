import { useRef, useState, type FormEvent } from 'react';
import type {
  AdminBulkFailure, AdminBulkImport, AdminBulkKind, AdminBulkPreview, AdminUniversity,
} from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useResource } from '../platform/resource';
import { adminApi, LoadState, UniversityOptions } from './controls';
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
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function BulkAccounts({ platform }: { platform: boolean }) {
  return platform ? <PlatformBulkAccounts /> : <ImportForm />;
}

function PlatformBulkAccounts() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  const [universityId, setUniversity] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    <section className="feature-card feature-form">
      <label>University<select value={universityId} disabled={busy} onChange={(event) => setUniversity(event.target.value)}>
        <UniversityOptions universities={schools.data} />
      </select></label>
      <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} />
    </section>
    {universityId && <ImportForm key={universityId} universityId={universityId} onBusy={setBusy} />}
  </>;
}

function RowErrors({ rows }: { rows: AdminBulkFailure[] }) {
  return rows.length > 0 && <details open className="opportunity-import">
    <summary>{rows.length} {rows.length === 1 ? 'row needs' : 'rows need'} attention</summary>
    <ul>{rows.map(({ row, email, error }) => <li key={row}>Row {row}{email ? ' / ' + email : ''} / {error}</li>)}</ul>
  </details>;
}

type Upload = { csv: string; fileName: string; universityId?: string };

function ImportForm({ universityId, onBusy }: { universityId?: string; onBusy?(busy: boolean): void }) {
  const [kind, setKind] = useState<AdminBulkKind>('students');
  const [preview, setPreview] = useState<{ upload: Upload; report: AdminBulkPreview }>();
  const [result, setResult] = useState<AdminBulkImport>();
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const base = adminApi + '/bulk/' + kind;

  function changeBusy(value: boolean) {
    setBusy(value);
    onBusy?.(value);
  }

  function clearResults() {
    setPreview(undefined);
    setResult(undefined);
    setDownloaded(false);
    setError('');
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
    try {
      const csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const upload = { csv, fileName: file.name, universityId };
      const { data } = await api.post<AdminBulkPreview>(base + '/validate-csv', upload);
      setPreview({ upload, report: data });
    } catch (reason) { setError(errorMessage(reason, 'Could not read the CSV. Check its UTF-8 encoding.')); }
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
      if (fileInput.current) fileInput.current.value = '';
    } catch (reason) { setError(errorMessage(reason, 'Could not complete the import.')); }
    finally { changeBusy(false); }
  }

  function downloadResult() {
    if (!result) return;
    saveCsv(kind + '_import_results.csv', importResultsCsv(result));
    setResult({ ...result, success: result.success.map(({ temporaryPassword: _password, ...row }) => row) });
    setDownloaded(true);
  }

  return <section className="feature-card feature-form">
    <h2>Bulk account import</h2>
    <form className="feature-form" onSubmit={preflight}>
      <label>Account type<select value={kind} disabled={busy} onChange={(event) => {
        setKind(event.target.value as AdminBulkKind);
        if (fileInput.current) fileInput.current.value = '';
        clearResults();
      }}><option value="students">Students</option><option value="teachers">Teachers</option></select></label>
      <label>CSV file<input required ref={fileInput} type="file" accept=".csv,text/csv" disabled={busy} onChange={clearResults} /></label>
      <p className="muted">Upload up to 2,000 accounts. Leave a password blank to generate a temporary one.</p>
      <div className="inline-controls">
        <button type="button" className="button" disabled={busy} onClick={() => void downloadTemplate()}>Download template</button>
        <button type="submit" className="button primary" disabled={busy}>Preview CSV</button>
      </div>
    </form>
    {busy && <p role="status">Working on your CSV...</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {preview && <div className="feature-form">
      <h3>Import preview</h3>
      <p>{preview.report.summary.valid} ready to import / {preview.report.summary.invalid} invalid</p>
      <RowErrors rows={preview.report.invalid} />
      {preview.report.valid.length > 0 && <details className="opportunity-import">
        <summary>View valid rows</summary>
        <ul>{preview.report.valid.map(({ row, name, email }) => <li key={row}>Row {row} / {name} / {email}</li>)}</ul>
      </details>}
      <button type="button" className="button primary" disabled={busy || !preview.report.summary.valid}
        onClick={() => void confirm()}>Import {preview.report.summary.valid} {kind}</button>
    </div>}
    {result && <div className="feature-form">
      <h3>Import complete</h3>
      <p role="status">{result.summary.successful} created / {result.summary.failed} failed</p>
      <RowErrors rows={result.failed} />
      {!downloaded && <>
        {result.success.some((row) => row.temporaryPassword) && <p className="muted">Download the results now to keep the generated temporary passwords.</p>}
        <button type="button" className="button" onClick={downloadResult}>Download results CSV</button>
      </>}
    </div>}
  </section>;
}
