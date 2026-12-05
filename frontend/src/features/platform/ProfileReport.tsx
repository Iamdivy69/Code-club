import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { api, errorMessage } from '../../app/api';
import type { ProfileActivityReport } from '../../../../shared/src/types/practice';
import { Button } from '../../ui/Button';
import './learner.css';

export function ProfileReport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestKey = useRef<string | null>(null);

  async function download() {
    setBusy(true);
    setError('');
    try {
      const { downloadProfileReport } = await import('./profile-report-pdf');
      requestKey.current ??= crypto.randomUUID();
      const { data } = await api.post<ProfileActivityReport>('/practice/study/profile/report', { requestKey: requestKey.current });
      await downloadProfileReport(data);
      requestKey.current = null;
    } catch (reason) {
      setError(errorMessage(reason, 'Could not download the activity report.'));
    } finally {
      setBusy(false);
    }
  }

  return <fieldset className="pf-fieldset">
    <legend>Practice activity</legend>
    <p className="pf-note">A PDF summary of solves, difficulty split, strongest topics and recent activity.</p>
    <div className="learn-inline">
      <Button variant="secondary" size="sm" icon={<Download size={15} />} loading={busy} onClick={() => void download()}>
        {busy ? 'Preparing PDF…' : 'Download activity report'}
      </Button>
      <Link className="learn-link" to="/practice/plans">Practice plans</Link>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </fieldset>;
}
