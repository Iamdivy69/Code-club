import { useState } from 'react';
import { Megaphone } from 'lucide-react';
import type { AmbassadorStatus } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ProgressBar } from '../../ui/Progress';
import { ErrorState } from '../../ui/States';
import { ActionForm } from './ActionForm';
import { useResource } from './resource';
import './learner.css';

const base = '/practice/community/ambassador';

export function Ambassador() {
  const { data, error, reload } = useResource<AmbassadorStatus>(base);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');

  async function claim(milestone: string) {
    setBusy(true);
    setMessage('');
    setFailure('');
    try {
      const { data } = await api.post<{ rewardDays: number }>(base + '/claim', { milestone });
      setMessage(data.rewardDays + ' access days earned.');
      reload();
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not claim the milestone.'));
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    setBusy(true);
    setMessage('');
    setFailure('');
    try {
      const { data } = await api.post<{ activatedDays: number }>(base + '/activate');
      setMessage(data.activatedDays ? data.activatedDays + ' days added to your Practice access.' : 'Your earned days are already scheduled.');
      reload();
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not activate the earned days.'));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <section className="learn-card" aria-labelledby="ambassador-title">
    <div className="learn-section-head"><div><h2 id="ambassador-title"><Megaphone size={18} aria-hidden="true" /> Campus ambassador</h2><p>Represent Practice at your college and earn access days.</p></div></div>
    {error ? <ErrorState title="Ambassador status could not load" message={error} onRetry={reload} /> : <p role="status" className="muted">Loading your application…</p>}
  </section>;
  const { application, dashboard } = data;
  if (!application) return <div className="cm-form-narrow"><ActionForm submit="Apply to become an ambassador" onDone={reload} action={async (form) => {
    await api.post(base + '/apply', Object.fromEntries(form));
  }}>
    <h2>Campus ambassador</h2>
    <p className="muted">Represent Practice at your college and earn access days through qualified referrals.</p>
    <label>College name<input name="collegeName" minLength={2} maxLength={200} required /></label>
    <label>College domain<input name="collegeDomain" maxLength={253} placeholder="college.edu" required /></label>
    <label>Why do you want to join?<textarea name="motivation" rows={4} maxLength={1000} /></label>
  </ActionForm></div>;

  const shareUrl = dashboard?.referral ? location.origin + '/signup?ref=' + encodeURIComponent(dashboard.referral) : null;
  return <div className="learn-stack">
    <section className="learn-card" aria-labelledby="ambassador-title">
      <div className="learn-section-head">
        <div>
          <h2 id="ambassador-title"><Megaphone size={18} aria-hidden="true" /> Campus ambassador</h2>
          <p>{application.collegeName}</p>
        </div>
        <Badge tone={application.state === 'APPROVED' ? 'success' : application.state === 'REJECTED' ? 'danger' : 'warning'} dot>
          {application.state === 'PENDING' ? 'Pending review' : application.state.charAt(0) + application.state.slice(1).toLowerCase()}
        </Badge>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {application.state === 'PENDING' && <p role="status" className="muted">Application pending review.</p>}
      {application.state === 'REJECTED' && <p role="status" className="muted">Application declined.{application.rejectionReason && ' ' + application.rejectionReason}</p>}
      {dashboard && <>
        {shareUrl && <label className="cm-referral">Ambassador referral link<input readOnly value={shareUrl} onFocus={(event) => event.target.select()} /></label>}
        <div className="mi-facts">
          <div className="mi-fact"><strong>{dashboard.referred}</strong><span>Qualified referrals</span></div>
          <div className="mi-fact"><strong>{dashboard.earnedDays}</strong><span>Access days earned</span></div>
          <div className="mi-fact"><strong>{dashboard.bankedDays}</strong><span>Days available</span></div>
        </div>
      </>}
    </section>
    {dashboard && <section className="learn-card" aria-labelledby="milestones-title">
      <div className="learn-section-head"><div><h2 id="milestones-title">Milestones</h2><p>Claim access days as qualified referrals reach each threshold.</p></div></div>
      <div className="plan-benefits">
        {dashboard.milestones.map((item) => <div className="plan-benefit plan-benefit--action" key={item.id}>
          <span className="plan-benefit__icon" aria-hidden="true">{item.claimed ? '✓' : item.threshold}</span>
          <div className="plan-benefit__copy">
            <strong>{item.threshold} qualified referrals</strong>
            <span>{item.rewardDays} access days</span>
            <ProgressBar value={Math.min(item.threshold, dashboard.referred)} max={item.threshold} label={item.threshold + ' signup milestone'} tone={item.claimed ? 'success' : 'accent'} />
          </div>
          <Button variant={item.achieved && !item.claimed ? 'primary' : 'secondary'} size="sm" disabled={busy || !item.achieved || item.claimed} onClick={() => void claim(item.id)}>
            {item.claimed ? 'Claimed' : 'Claim ' + item.rewardDays + ' days'}
          </Button>
        </div>)}
      </div>
      {dashboard.bankedDays > 0 && (dashboard.billingEnabled
        ? <Button variant="primary" className="cm-activate" disabled={busy} onClick={() => void activate()}>Activate earned days</Button>
        : <p className="muted">Your days are saved for when Practice membership is enabled.</p>)}
      {failure && <p className="error" role="alert">{failure}</p>}
      {message && <p role="status">{message}</p>}
    </section>}
    <p className="learn-note">Ambassadors are reviewed by the Practice team before milestones unlock.</p>
  </div>;
}
