import { useState } from 'react';
import type { WeeklyReviewPreference } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useResource } from './resource';
import './learner.css';

const endpoint = '/practice/study/weekly-review';

export function WeeklyReviewSettings() {
  const { data, error } = useResource<WeeklyReviewPreference>(endpoint);
  const [saved, setSaved] = useState<WeeklyReviewPreference>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const preference = saved ?? data;
  if (preference && !preference.eligible) return null;

  async function change(enabled: boolean) {
    setSaving(true);
    setFailure('');
    try {
      const response = await api.put<WeeklyReviewPreference>(endpoint, { enabled });
      setSaved(response.data);
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not save your preference.'));
    } finally {
      setSaving(false);
    }
  }

  return <section className="learn-card" aria-labelledby="weekly-review-title">
    <div className="learn-section-head">
      <div>
        <h2 id="weekly-review-title">Weekly practice review</h2>
        <p>Get a weekly email with solve totals, acceptance rate, and an AI-generated suggestion after a week with an accepted solution.</p>
      </div>
    </div>
    {error ? <p role="alert">{error}</p> : preference ? <>
      <label className="cc-check">
        <input type="checkbox" checked={preference.enabled} disabled={saving}
          onChange={(event) => void change(event.target.checked)} />
        <span className="cc-check__text">Email me a weekly practice review</span>
      </label>
      {!preference.emailVerified && <p className="pf-note">Verify your account email to receive reviews.</p>}
      {!preference.deliveryEnabled && <p className="pf-note">Email delivery is currently disabled.</p>}
      {preference.lastSentAt && <p className="pf-note">Last sent {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(preference.lastSentAt))}.</p>}
      {saving && <p role="status" className="pf-note">Saving…</p>}
      {failure && <p role="alert">{failure}</p>}
    </> : <p role="status" className="muted">Loading email preference…</p>}
  </section>;
}
