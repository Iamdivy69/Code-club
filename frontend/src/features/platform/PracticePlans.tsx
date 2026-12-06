import { useRef, useState } from 'react';
import { BookOpen, CheckCircle2, FileText, MessagesSquare, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import type { PracticeMembership, PracticePlanCatalogue, PracticeGrantPlanId } from '../../../../shared/src/types/practice';
import { Badge } from '../../ui/Badge';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { ErrorState } from '../../ui/States';
import { ActionForm } from './ActionForm';
import { useResource } from './resource';
import './learner.css';

const billing = '/practice/billing';
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const price = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const planPrice = (plan: Plan) => plan.amountPaise === 0 ? 'Free' : price.format(plan.amountPaise / 100);

type Grant = {
  id: string; plan: PracticeGrantPlanId; grantedAt: string; expiresAt: string | null;
  reason: string; revokedAt: string | null; revocationReason: string | null;
};
type Account = { userId: string; name: string; grants: Grant[]; next: string | null };
type Plan = PracticePlanCatalogue['plans'][number];

function planLabel(plan: PracticeMembership['plan'], plans: Plan[]) {
  if (plan === 'ambassador_reward') return 'Ambassador reward';
  if (plan === 'free') return 'Free plan';
  return plans.find((item) => item.id === plan)?.label ?? plan.replace(/_/g, ' ');
}

function MembershipAdmin({ plans }: { plans: Plan[] }) {
  const [account, setAccount] = useState<Account>();
  const [email, setEmail] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState('');
  const lookupVersion = useRef(0);
  const pending = useRef<{ details: string; key: string } | null>(null);

  function grantLabel(plan: PracticeGrantPlanId) {
    return plan === 'ambassador_reward' ? 'Ambassador reward' : plans.find((item) => item.id === plan)?.label ?? plan;
  }

  async function load(address: string) {
    const version = ++lookupVersion.current;
    setPageError('');
    const response = await api.post<Account>(billing + '/admin/lookup', { email: address });
    if (version !== lookupVersion.current) return;
    setAccount(response.data);
    setEmail(address);
  }

  async function loadMore() {
    if (!account?.next || loadingMore) return;
    const version = lookupVersion.current;
    setLoadingMore(true); setPageError('');
    try {
      const { data } = await api.post<Account>(billing + '/admin/lookup', { email, before: account.next });
      if (version === lookupVersion.current) setAccount(current => current?.userId === data.userId
        ? { ...data, grants: [...current.grants, ...data.grants.filter(grant => !current.grants.some(old => old.id === grant.id))] } : current);
    } catch (reason) { if (version === lookupVersion.current) setPageError(errorMessage(reason, 'Could not load older grants. Try again.')); }
    finally { setLoadingMore(false); }
  }
  return <section className="feature-grid" aria-label="Membership administration">
    <ActionForm submit="Find account" action={async (form) => {
      setAccount(undefined);
      await load(String(form.get('email')).trim());
    }}>
      <h2>Membership administration</h2>
      <label>Account email<input name="email" type="email" required maxLength={254} /></label>
    </ActionForm>
    {account && <>
      <ActionForm key={account.userId} submit="Grant membership" action={async (form) => {
        const grant = { userId: account.userId, plan: form.get('plan'), reason: String(form.get('reason')).trim() };
        const details = JSON.stringify(grant);
        if (pending.current?.details !== details) pending.current = { details, key: crypto.randomUUID() };
        await api.post(billing + '/admin/grants', { ...grant, requestKey: pending.current.key });
        await load(email);
        pending.current = null;
      }}>
        <h2>Grant access to {account.name}</h2>
        <label>Plan<select name="plan">{plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.label}</option>)}</select></label>
        <label>Reason<textarea name="reason" required minLength={3} maxLength={280} /></label>
      </ActionForm>
      <section className="feature-card">
        <h2>Grant history</h2>
        {account.next && <button type="button" className="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading grants...' : 'Load older grants'}</button>}
        {pageError && <p className="error" role="alert">{pageError}</p>}
        {!account.grants.length && <p className="muted">This account has no grants.</p>}
        {account.grants.map((grant) => <article className="playlist" key={grant.id}>
          <strong>{grantLabel(grant.plan)}</strong>
          <p>{grant.reason}</p>
          <p className="muted">{date.format(new Date(grant.grantedAt))} · {
            grant.revokedAt ? 'Revoked' : grant.expiresAt ? 'Expires ' + date.format(new Date(grant.expiresAt)) : 'Lifetime'
          }</p>
          {grant.revocationReason && <p>{grant.revocationReason}</p>}
        </article>)}
      </section>
      {account.grants.some((grant) => !grant.revokedAt) && <ActionForm submit="Revoke grant" action={async (form) => {
        await api.post(billing + '/admin/grants/' + form.get('grant') + '/revoke', { reason: form.get('reason') });
        await load(email);
      }}>
        <h2>Revoke access</h2>
        <label>Grant<select name="grant">{account.grants.filter((grant) => !grant.revokedAt).map((grant) =>
          <option value={grant.id} key={grant.id}>{(grantLabel(grant.plan)) + ' · ' + grant.reason}</option>)}</select></label>
        <label>Revocation reason<textarea name="reason" required minLength={3} maxLength={280} /></label>
      </ActionForm>}
    </>}
  </section>;
}

export default function PracticePlans() {
  const { user } = useSession();
  const catalogue = useResource<PracticePlanCatalogue>(billing + '/plans');
  const membership = useResource<PracticeMembership>(billing + '/membership');
  const plans = catalogue.data?.plans ?? [];
  const current = membership.data;
  const selected = plans.find((plan) => plan.id === current?.plan);
  const reportLine = current
    ? current.profilePdf.remaining === null ? 'Activity PDF downloads are unlimited.'
      : current.profilePdf.remaining === 0 ? 'You’ve used your free activity report this month.'
        : 'One free activity report is available this month.'
    : null;
  const features = [
    { icon: <Sparkles size={17} />, title: 'AI hints', body: !current || !current.enabled || current.plan !== 'free' ? 'Unlimited hints when the coaching service is connected.' : 'Three AI hints per IST day on the free plan.' },
    { icon: <BookOpen size={17} />, title: 'Editorials', body: !current || !current.enabled || current.plan !== 'free' ? 'Read available editorials before solving a problem.' : 'Solve a problem to unlock its editorial.' },
    { icon: <MessagesSquare size={17} />, title: 'Mock interviews', body: !current || !current.enabled || current.plan !== 'free' ? 'Start timed mock interviews and request interviewer follow-ups.' : 'An active membership unlocks timed mock interviews and follow-ups.' },
  ];

  return <main className="learn-page" data-testid="practice-plans">
    <PageHeader
      title="Practice plans"
      subtitle="Your access, learning benefits, and the plans administrators can grant."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Plans' }]}
      actions={<Link className="cc-btn cc-btn--secondary" to="/practice/dashboard?tab=profile">Back to profile</Link>}
    />
    {(catalogue.error || membership.error) && <ErrorState title="Plan details could not load" message={catalogue.error || membership.error} onRetry={() => { catalogue.reload(); membership.reload(); }} />}
    {!current && !membership.error && <><section className="learn-card" aria-hidden="true"><Skeleton width="32%" height={24} /><Skeleton width="55%" height={12} /><Skeleton width="70%" height={12} /></section><p className="sr-only" role="status">Loading plan details…</p></>}
    {current && <section className="learn-card plan-hero" aria-labelledby="membership-title">
      <div className="plan-hero__copy">
        <div className="plan-hero__name">
          <h2 id="membership-title">{planLabel(current.plan, plans)}</h2>
          <Badge tone={current.plan === 'free' ? 'neutral' : 'success'} dot>{current.plan === 'free' ? 'Free' : 'Active'}</Badge>
        </div>
        <p>{current.expiresAt ? `Access through ${date.format(new Date(current.expiresAt))}.` : current.plan === 'free' ? 'No membership is attached to this account.' : 'Lifetime access.'}</p>
      </div>
      <span className="plan-allowance">
        {current.profilePdf.remaining === 0 ? <CheckCircle2 size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />}
        {reportLine}
      </span>
    </section>}
    {current && <section className="learn-card" aria-labelledby="benefits-title">
      <div className="learn-section-head">
        <div>
          <h2 id="benefits-title">Your learning benefits</h2>
          <p>What this plan changes in the solver and interview room.</p>
        </div>
        {selected && <span className="learn-muted">{planPrice(selected)} · {selected.durationDays ? selected.durationDays + ' days' : 'lifetime'}</span>}
      </div>
      <div className="plan-benefits">
        {features.map((feature) => <div className="plan-benefit" key={feature.title}>
          <span className="plan-benefit__icon" aria-hidden="true">{feature.icon}</span>
          <span className="plan-benefit__copy"><strong>{feature.title}</strong><span>{feature.body}</span></span>
        </div>)}
      </div>
      <p className="pf-note">AI features are available when the coaching service is connected. Your saved interview transcripts remain available if your membership ends.</p>
    </section>}
    {catalogue.data?.enabled && plans.length > 0 && <section className="learn-card" aria-labelledby="plan-list-title">
      <div className="learn-section-head">
        <div><h2 id="plan-list-title">Personal plans</h2><p>Administrators manage plan access for this deployment.</p></div>
      </div>
      <div className="plan-grid">{plans.map((plan) => <article className={'plan-card' + (current?.plan === plan.id ? ' plan-card--current' : '')} key={plan.id}>
        {current?.plan === plan.id && <Badge tone="success" size="sm" className="plan-card__badge">Current</Badge>}
        <h3>{plan.label}</h3>
        <span className="plan-card__price">{planPrice(plan)}</span>
        <span className="plan-card__duration">{plan.durationDays ? plan.durationDays + ' days of access' : 'Lifetime access'}</span>
      </article>)}</div>
    </section>}
    {user?.role === 'SUPER_ADMIN' && plans.length > 0 && <MembershipAdmin plans={plans} />}
  </main>;
}
