import { useState } from 'react';
import { ArrowUpRight, Download, ShieldCheck } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import type { ProfileSnapshot, ProfileVerification } from '../../../../shared/src/types/practice';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { ErrorState } from '../../ui/States';
import { useResource } from './resource';
import './learner.css';

const verificationPath = (id: string) => '/practice/verify-profile/' + id;
const signedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function ProfileProofActions({ busy }: { busy: boolean }) {
  const [snapshot, setSnapshot] = useState<ProfileSnapshot>();
  const [action, setAction] = useState<'sign' | 'export'>();
  const [error, setError] = useState('');

  async function sign(exportPdf = false) {
    setAction(exportPdf ? 'export' : 'sign');
    setError('');
    try {
      const { data } = await api.post<ProfileSnapshot>('/practice/study/profile/sign');
      setSnapshot(data);
      if (exportPdf) {
        const { downloadProfileProof } = await import('./profile-proof-pdf');
        await downloadProfileProof(data, new URL(verificationPath(data.id), window.location.origin).href);
      }
    } catch (reason) {
      setError(errorMessage(reason, exportPdf ? 'Could not download your profile.' : 'Could not sign your profile.'));
    } finally {
      setAction(undefined);
    }
  }

  return <fieldset className="pf-fieldset">
    <legend>Profile verification</legend>
    <p className="pf-note">Share a signed record of your practice progress. Making your profile private or changing your handle revokes the verification link.</p>
    <div className="learn-inline">
      <Button variant="secondary" size="sm" icon={<ShieldCheck size={15} />} disabled={busy || Boolean(action)} loading={action === 'sign'} onClick={() => void sign()}>
        {action === 'sign' ? 'Signing…' : 'Sign profile'}
      </Button>
      <Button variant="secondary" size="sm" icon={<Download size={15} />} disabled={busy || Boolean(action)} loading={action === 'export'} onClick={() => void sign(true)}>
        {action === 'export' ? 'Preparing PDF…' : 'Download profile PDF'}
      </Button>
    </div>
    {snapshot && <Link className="learn-link" to={verificationPath(snapshot.id)}>Open verification<ArrowUpRight size={14} aria-hidden="true" /></Link>}
    {error && <p className="error" role="alert">{error}</p>}
  </fieldset>;
}

export function VerifyProfile() {
  const { id } = useParams();
  const { data, error, reload } = useResource<ProfileVerification>('/practice/study/profile/verify/' + encodeURIComponent(id ?? ''));
  return <main className="learn-page public-content">
    <Link className="learn-link" to="/practice">Practice Problems<ArrowUpRight size={15} aria-hidden="true" /></Link>
    <PageHeader title="Practice profile verification" subtitle="A signed snapshot of practice totals, shared by the learner." />
    {error
      ? <ErrorState title="This signature could not be checked" message={error} onRetry={reload} />
      : !data
        ? <section className="learn-card" role="status"><p className="muted">Checking profile…</p></section>
        : data.status === 'invalid'
          ? <section className="learn-card" role="status"><h2>This signature could not be verified</h2><p className="muted">The link may be incomplete, or the profile was changed after it was signed.</p></section>
          : <section className="learn-card" aria-labelledby="verified-profile-title">
            <div className="learn-section-head">
              <div>
                <h2 id="verified-profile-title">{data.status === 'verified' ? 'Verified profile' : 'Profile progress has changed'}</h2>
                <p><Link className="learn-link" to={'/practice/p/' + data.snapshot.handle}>@{data.snapshot.handle}</Link> · Signed {signedDate.format(new Date(data.snapshot.signedAt))}</p>
              </div>
              <Badge tone={data.status === 'verified' ? 'success' : 'warning'} dot>{data.status === 'verified' ? 'Signature valid' : 'Changed since signing'}</Badge>
            </div>
            <dl className="verify-stats">
              {[
                ['Problems solved', data.snapshot.solved], ['XP', data.snapshot.xp], ['Level', data.snapshot.level],
                ['Easy', data.snapshot.easy], ['Medium', data.snapshot.medium], ['Hard', data.snapshot.hard],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            {data.status === 'changed' && <p className="pf-note">These are the signed totals. Ask the candidate for a new verification link to see their current totals.</p>}
          </section>}
  </main>;
}
