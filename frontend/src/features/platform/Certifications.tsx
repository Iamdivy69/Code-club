import { useState } from 'react';
import { ArrowLeft, Award, CheckCircle2, Download, ExternalLink, Link2, Trophy } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import type { CertificationTrack, CertificateDocument } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressBar } from '../../ui/Progress';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { useResource } from './resource';
import './learner.css';

const verificationPath = (id: string) => '/practice/verify/' + encodeURIComponent(id);
const verificationUrl = (id: string) => new URL(verificationPath(id), window.location.origin).href;
const issueDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function DownloadCertificate({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function download() {
    setBusy(true);
    setFailure('');
    try {
      const response = await api.get<CertificateDocument>('/practice/study/certificates/' + encodeURIComponent(id) + '/document');
      const { downloadCertificate } = await import('./certificate-pdf');
      await downloadCertificate(response.data, verificationUrl(response.data.id));
    } catch (error) {
      setFailure(errorMessage(error, 'Could not download the certificate.'));
    } finally {
      setBusy(false);
    }
  }

  return <div className="certificate-download">
    <Button variant="secondary" size="sm" icon={<Download size={15} />} loading={busy} onClick={() => void download()}>
      {busy ? 'Preparing PDF…' : 'Download PDF'}
    </Button>
    {failure && <p className="error" role="alert">{failure}</p>}
  </div>;
}

function TrackCard({ track, onClaim }: { track: CertificationTrack; onClaim(): void }) {
  const [claiming, setClaiming] = useState(false);
  const [failure, setFailure] = useState('');
  const [claimedId, setClaimedId] = useState<string>();
  const id = track.certificateId ?? claimedId;
  const remaining = Math.max(0, track.required - track.solved);
  const percentage = track.required ? Math.min(100, Math.round(track.solved / track.required * 100)) : 0;

  async function claim() {
    setFailure('');
    setClaiming(true);
    try {
      const { data } = await api.post<CertificateDocument>('/practice/study/certificate-tracks/' + track.id + '/claim');
      setClaimedId(data.id);
      onClaim();
    } catch (error) {
      setFailure(errorMessage(error, 'Could not claim the certificate.'));
    } finally {
      setClaiming(false);
    }
  }

  return <article className={'cert-card' + (id ? ' cert-card--earned' : '')}>
    <div className="cert-head">
      <span className="cert-seal" aria-hidden="true">{id ? <Trophy size={19} /> : <Award size={19} />}</span>
      <div className="cert-head__copy">
        <h2>{track.title}</h2>
        <p>{track.topic}</p>
        {id && <span className="cert-earned"><CheckCircle2 size={13} aria-hidden="true" /> Earned</span>}
      </div>
    </div>
    <div className="cert-progress">
      <div className="cert-progress__row">
        <span>{track.solved} / {track.required} solved</span>
        <strong>{percentage}%</strong>
      </div>
      <ProgressBar value={Math.min(track.solved, track.required)} max={track.required} label={track.title + ' progress'} tone={id ? 'success' : 'accent'} />
    </div>
    {id
      ? <div className="cert-actions">
        <DownloadCertificate id={id} />
        <Link className="learn-link" to={verificationPath(id)}>Verify<ExternalLink size={13} aria-hidden="true" /></Link>
      </div>
      : remaining === 0
        ? <div className="cert-actions"><Button variant="primary" size="sm" loading={claiming} onClick={() => void claim()}>{claiming ? 'Claiming…' : 'Claim certificate'}</Button></div>
        : <p className="cert-note">{remaining} more {remaining === 1 ? 'solve' : 'solves'} to qualify</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
  </article>;
}

export function CertificationsView() {
  const { data, error, reload } = useResource<{ tracks: CertificationTrack[] }>('/practice/study/certificate-tracks');
  const earned = data?.tracks.filter((track) => track.certificateId).length ?? 0;
  return <main className="learn-page" data-testid="certifications-page">
    <PageHeader
      title="Certifications"
      subtitle="Reach a topic’s solve target to earn a certificate that anyone can verify."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Certifications' }]}
      actions={<Link className="cc-btn cc-btn--secondary" to="/practice/dashboard">Back to your practice</Link>}
    />
    {error
      ? <ErrorState title="Certifications could not load" message={error} onRetry={reload} />
      : !data
        ? <><div className="cert-grid" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((item) => <div className="cert-card" key={item}><Skeleton width={40} height={40} radius="md" /><Skeleton width="62%" height={18} /><Skeleton width="38%" height={10} /><Skeleton width="100%" height={6} /></div>)}</div><p className="sr-only" role="status">Loading certifications…</p></>
        : data.tracks.length === 0
          ? <EmptyState title="No certification tracks yet" description="Tracks appear once a teacher or administrator configures the topics." icon={<Award size={20} />} />
          : <>
            <div className="learn-stats" role="group" aria-label="Certification summary">
              <div className="cc-stat">
                <span className="cc-stat__label">Tracks earned</span>
                <strong className="cc-stat__value">{earned}</strong>
                <span className="cc-stat__hint">of {data.tracks.length} available</span>
              </div>
              <div className="cc-stat">
                <span className="cc-stat__label">Closest track</span>
                <strong className="cc-stat__value">{Math.max(0, ...data.tracks.map((track) => track.certificateId ? 100 : track.required ? Math.min(100, Math.round(track.solved / track.required * 100)) : 0))}%</strong>
                <span className="cc-stat__hint">best progress so far</span>
              </div>
              <div className="cc-stat">
                <span className="cc-stat__label">Verifiable</span>
                <strong className="cc-stat__value">Public</strong>
                <span className="cc-stat__hint">each certificate has a link</span>
              </div>
              <div className="cc-stat">
                <span className="cc-stat__label">Print ready</span>
                <strong className="cc-stat__value">PDF</strong>
                <span className="cc-stat__hint">download or print</span>
              </div>
            </div>
            <div className="cert-grid">{data.tracks.map((track) => <TrackCard key={track.id} track={track} onClaim={reload} />)}</div>
          </>}
  </main>;
}

function CertificateVerification({ id }: { id: string }) {
  const cert = useResource<CertificateDocument>('/practice/study/verify/' + encodeURIComponent(id));
  const { user } = useSession();
  const [notice, setNotice] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(verificationUrl(id));
      setNotice('Verification link copied.');
    } catch {
      setNotice('Copy the address from this browser tab.');
    }
  }
  return <main className="learn-page public-content">
    <Link className="learn-link print-hide" to="/practice"><ArrowLeft size={15} aria-hidden="true" /> Practice Problems</Link>
    {!cert.data && <h1 className="sr-only">Certificate verification</h1>}
    {cert.error
      ? <ErrorState title="Certificate unavailable" message={cert.error} />
      : !cert.data
        ? <section className="cert-document" role="status"><Skeleton width={64} height={64} radius="full" /><Skeleton width="55%" height={30} /><Skeleton width="38%" height={12} /><span className="sr-only">Verifying certificate…</span></section>
        : <section className="cert-document" aria-label="Verified certificate">
          <span className="cert-document__seal" aria-hidden="true"><Award size={28} /></span>
          <span className="accepted certificate-verified"><CheckCircle2 size={15} aria-hidden="true" /> Verified by DSA V2 Practice</span>
          <h1>{cert.data.title}</h1>
          <p>Awarded to <strong><bdi>{cert.data.issuerName}</bdi></strong></p>
          <p className="muted">Issued <time dateTime={cert.data.createdAt}>{issueDate.format(new Date(cert.data.createdAt))}</time></p>
          <Badge tone="accent" size="sm">{cert.data.kind === 'practice-path' ? 'Practice path' : 'Certification'}</Badge>
          <div className="certificate-id"><span className="muted">Certificate ID</span><code>{cert.data.id}</code></div>
          <div className="cert-document__actions print-hide">
            {user && <DownloadCertificate id={cert.data.id} />}
            <Button variant="secondary" size="sm" icon={<Link2 size={15} />} onClick={() => void copy()}>Copy verification link</Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>Print certificate</Button>
          </div>
          {notice && <p className="muted print-hide" role="status">{notice}</p>}
        </section>}
  </main>;
}

export function VerifyCertificate() {
  const { id = '' } = useParams();
  return <CertificateVerification key={id} id={id} />;
}
