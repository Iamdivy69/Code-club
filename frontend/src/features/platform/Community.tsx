import { OperationalSettings } from './OperationalSettings';
import { useRef, useState } from 'react';
import { ArrowUpRight, Coins, Flag, Gift, Lightbulb, ThumbsUp, UsersRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { opportunityCategories } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { ActionForm } from './ActionForm';
import { ProblemBankAdmin } from './ProblemBankAdmin';
import { AdminAudit } from './AdminAudit';
import { OpportunityImport } from './OpportunityImport';
import { AdminAccounts } from './AdminAccounts';
import { Ambassador } from './Ambassador';
import { AdminAnalytics } from './AdminAnalytics';
import { Badge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { useResource } from './resource';
import './learner.css';

const base = '/practice/community';
const kinds: Record<string, string> = { FEATURE: 'Feature request', CONTRIBUTION: 'Contribution', AMBASSADOR: 'Ambassador application', REPORT: 'Community report' };
type Entry = { id: string; kind: string; state: string; title: string; body: string; ambassadorCollegeDomain?: string | null; payload?: unknown; reviewReason?: string | null };
type Opportunity = { id: string; title: string; company: string; summary: string; category: string; remote: boolean; applyUrl: string; closesAt: string | null };
type Reward = { id: string; title: string; details: string; stock: number; cost: number };
type CreditsData = { balance: number; qualified: number; referred: number; referral: string | null;
  entries: Array<{ id: string; reason: string; amount: number }>; store: Reward[];
  redemptions: Array<{ id: string; cost: number; state: string; reward: { title: string } }> };

const closeDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const stateTone = (state: string): BadgeTone => state === 'APPROVED' ? 'success' : state === 'REJECTED' ? 'danger' : state === 'SHIPPED' ? 'accent' : 'warning';

function ReportItem({ targetType, targetId }: { targetType: 'FEATURE' | 'OPPORTUNITY'; targetId: string }) {
  return <details className="cm-report"><summary><Flag size={11} aria-hidden="true" /> Report this item</summary><ActionForm submit="Send report" action={async form => {
    await api.post(base + '/reports', { targetType, targetId, reason: form.get('reason') });
  }}><label>Reason<textarea name="reason" required minLength={10} maxLength={1000} rows={3} /></label>
    <p className="muted">A moderator will review your report. Your report is private.</p>
  </ActionForm></details>;
}

function Board() {
  const board = useResource<{ requests: Array<Entry & { voted: boolean; votes: number }>; mine: Entry[] }>(base + '/board');
  const [error, setError] = useState('');
  const [submissionKind, setSubmissionKind] = useState('FEATURE');
  const [contributionType, setContributionType] = useState('new_problem');
  async function change(path: string, body?: { voted: boolean }) {
    setError('');
    try {
      if (body) await api.put(base + path, body);
      else await api.post(base + path);
      board.reload();
    } catch (reason) { setError(errorMessage(reason, 'Could not update this request.')); }
  }
  return <div className="cm-grid">
    <section className="learn-card" aria-labelledby="board-title" data-testid="community-board">
      <div className="learn-section-head">
        <div>
          <h2 id="board-title"><Lightbulb size={18} aria-hidden="true" /> Feature board</h2>
          <p>Vote for ideas that would make practice better. Approved requests appear here.</p>
        </div>
        {board.data && <Badge tone="neutral">{board.data.requests.length} ideas</Badge>}
      </div>
      {(error || board.error) && <p role="alert" className="error">{error || board.error}</p>}
      {!board.data && !board.error && <div className="learn-skeleton-lines" role="status"><Skeleton width="70%" height={16} /><Skeleton width="100%" height={46} /><Skeleton width="62%" height={16} /><span className="sr-only">Loading requests…</span></div>}
      {board.data && board.data.requests.length === 0 && <EmptyState
        title="No approved requests yet"
        description="Send the first feature request, or support one from a classmate once it is reviewed."
        icon={<Lightbulb size={20} />}
      />}
      {board.data && board.data.requests.length > 0 && <div className="cm-board">
        {board.data.requests.map((item) => <article key={item.id} className="cm-request">
          <div className="cm-request__main">
            <strong>{item.title}</strong>
            <p>{item.body}</p>
            <div className="cm-request__meta">
              <Badge tone={stateTone(item.state)} size="sm">{item.state.toLowerCase()}</Badge>
              <span>{item.votes} {item.votes === 1 ? 'vote' : 'votes'}</span>
              <ReportItem targetType="FEATURE" targetId={item.id} />
            </div>
          </div>
          <button
            type="button"
            className="cm-vote"
            aria-pressed={item.voted}
            aria-label={(item.voted ? 'Remove your vote from ' : 'Vote for ') + item.title}
            onClick={() => void change('/board/' + item.id + '/vote', { voted: !item.voted })}
          >
            <ThumbsUp size={15} aria-hidden="true" />
            <span>{item.votes}</span>
          </button>
        </article>)}
      </div>}
      <div className="learn-divider" />
      <div className="learn-section-head"><div><h2>Your submissions</h2><p>Feature requests and problem contributions you sent for review.</p></div></div>
      {board.data?.mine.length === 0 && <p className="muted">Nothing submitted yet. Use the form beside this list to send your first idea.</p>}
      {board.data?.mine.map((item) => <div className="feature-row" key={item.id}>
        <div className="cm-request__main">
          <strong>{item.title}</strong>
          <div className="cm-request__meta"><Badge tone={stateTone(item.state)} size="sm">{kinds[item.kind]}</Badge><span>{item.state.toLowerCase()}</span></div>
          {item.reviewReason && <p>Review: {item.reviewReason}</p>}
          {item.payload != null && <details><summary>Submission details</summary><pre>{JSON.stringify(item.payload, null, 2)}</pre></details>}
        </div>
        {item.state === 'PENDING' && <Button variant="secondary" size="sm" onClick={() => void change('/board/' + item.id + '/withdraw')}>Withdraw</Button>}
      </div>)}
    </section>
    <ActionForm submit="Send for review" onDone={board.reload} action={async (form) => {
      if (submissionKind === 'FEATURE') {
        await api.post(base + '/board', { kind: 'FEATURE', title: form.get('title'), body: form.get('body') });
      } else {
        const testcases = JSON.parse(String(form.get('testcases') ?? ''));
        const payload = contributionType === 'new_problem' ? {
          type: contributionType, title: form.get('title'), statement: form.get('body'),
          topic: form.get('topic'), difficulty: form.get('difficulty'), functionName: form.get('functionName'),
          examples: JSON.parse(String(form.get('examples') ?? '')), testcases,
        } : { type: contributionType, problemSlug: form.get('problemSlug'), reason: form.get('body'), testcases };
        await api.post(base + '/contributions', payload);
      }
    }}>
      <h2>Send a submission</h2>
      <p className="muted">Feature requests are public once approved. Contributions and grading cases stay private to you and administrators.</p>
      <label>Type<select value={submissionKind} onChange={event => setSubmissionKind(event.target.value)}><option value="FEATURE">Feature request</option><option value="CONTRIBUTION">Contribution</option></select></label>
      {submissionKind === 'CONTRIBUTION' && <label>Contribution type<select value={contributionType} onChange={event => setContributionType(event.target.value)}><option value="new_problem">New problem</option><option value="testcase_improvement">Testcase improvement</option></select></label>}
      {(submissionKind === 'FEATURE' || contributionType === 'new_problem') && <label>Title<input name="title" required minLength={3} maxLength={120} /></label>}
      {submissionKind === 'CONTRIBUTION' && (contributionType === 'new_problem' ? <>
        <label>Topic<input name="topic" required minLength={2} maxLength={50} /></label>
        <label>Difficulty<select name="difficulty"><option>EASY</option><option>MEDIUM</option><option>HARD</option></select></label>
        <label>Function name<input name="functionName" required pattern="[A-Za-z_$][A-Za-z0-9_$]*" maxLength={100} /></label>
        <label>Examples (JSON)<textarea name="examples" required rows={3} placeholder={'[{"input":"values = [2,3]","output":"5"}]'} /></label>
      </> : <label>Published problem slug<input name="problemSlug" required maxLength={200} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>)}
      <label>{submissionKind === 'FEATURE' ? 'Details' : contributionType === 'new_problem' ? 'Problem statement' : 'Reason for improvement'}<textarea name="body" required minLength={10} maxLength={submissionKind === 'FEATURE' ? 15000 : contributionType === 'new_problem' ? 10000 : 2000} rows={4} /></label>
      {submissionKind === 'CONTRIBUTION' && <>
        <label>Proposed grading cases (JSON)<textarea name="testcases" required rows={4} placeholder={'[{"input":{"values":[2,3]},"expectedOutput":5}]'} /></label>
        <p className="muted">Proposals and grading cases stay private to you and administrators. Approval does not automatically change a published problem or its tests.</p>
      </>}
    </ActionForm>
  </div>;
}

function Opportunities() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [remote, setRemote] = useState(false);
  const [closingSoon, setClosingSoon] = useState(false);
  const filters = new URLSearchParams({ q, ...(category && { category }), ...(remote && { remote: 'true' }), ...(closingSoon && { closingSoon: 'true' }) });
  const resource = useResource<{ opportunities: Opportunity[] }>(base + '/opportunities?' + filters);
  return <div className="learn-stack" data-testid="community-opportunities">
    <div className="learn-card cm-opportunity-toolbar">
      <Input label="Find an opportunity" hideLabel icon={<UsersRound size={15} />} placeholder="Search roles or companies" value={q} maxLength={80} onChange={(event) => setQ(event.target.value)} />
      <label className="learn-field"><span className="sr-only">Opportunity type</span><select value={category} onChange={event => setCategory(event.target.value)}><option value="">All types</option>{opportunityCategories.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="cc-check"><input type="checkbox" checked={remote} onChange={event => setRemote(event.target.checked)} /><span className="cc-check__text">Remote only</span></label>
      <label className="cc-check"><input type="checkbox" checked={closingSoon} onChange={event => setClosingSoon(event.target.checked)} /><span className="cc-check__text">Closing within seven days</span></label>
    </div>
    {resource.error && <ErrorState title="Opportunities could not load" message={resource.error} onRetry={resource.reload} />}
    {!resource.data && !resource.error && <><div className="cm-opportunity-grid" aria-hidden="true">
      {[0, 1, 2].map((item) => <div className="cm-opportunity" key={item}><Skeleton width="42%" height={11} /><Skeleton width="72%" height={18} /><Skeleton width="100%" height={12} /><Skeleton width="88%" height={12} /></div>)}
    </div><p className="sr-only" role="status">Loading opportunities…</p></>}
    {resource.data?.opportunities.length === 0 && <EmptyState
      title="No open opportunities match this search"
      description="Try a different type, clear the filters, or check back after the next review."
      action={<Button variant="secondary" onClick={() => { setQ(''); setCategory(''); setRemote(false); setClosingSoon(false); }}>Clear filters</Button>}
    />}
    {resource.data && resource.data.opportunities.length > 0 && <div className="cm-opportunity-grid">
      {resource.data.opportunities.map((item) => <article className="cm-opportunity" key={item.id}>
        <span className="cm-opportunity__eyebrow">{item.category} · {item.company}{item.remote ? ' · Remote' : ''}</span>
        <h2>{item.title}</h2>
        <p>{item.summary}</p>
        <div className="cm-opportunity__foot">
          <a className="cc-btn cc-btn--secondary cc-btn--sm" href={item.applyUrl} target="_blank" rel="noopener noreferrer" onClick={() => {
            void api.post(base + '/opportunities/' + item.id + '/click').catch(() => undefined);
          }}>Apply<ArrowUpRight size={14} aria-hidden="true" /></a>
          {item.closesAt && <span className="cm-opportunity__close">Closes {closeDate.format(new Date(item.closesAt))}</span>}
        </div>
        <ReportItem targetType="OPPORTUNITY" targetId={item.id} />
      </article>)}
    </div>}
  </div>;
}

function Credits() {
  const account = useResource<CreditsData>(base + '/credits');
  const [error, setError] = useState('');
  const requests = useRef<Record<string, string>>({});
  async function update(id: string, cancel: boolean) {
    setError('');
    try {
      if (cancel) await api.post(base + '/credits/redemptions/' + id + '/cancel');
      else {
        const requestKey = requests.current[id] ??= crypto.randomUUID();
        await api.post(base + '/credits/redeem', { rewardId: id, requestKey });
        delete requests.current[id];
      }
      account.reload();
    } catch (cause) { setError(errorMessage(cause, 'The redemption could not be updated.')); }
  }
  const data = account.data;
  if (account.error && !data) return <ErrorState title="Credits could not load" message={account.error} onRetry={account.reload} />;
  if (!data) return <>
    <div className="learn-dash" aria-hidden="true">
      <div className="learn-card"><Skeleton width={90} height={52} /><Skeleton width="60%" height={12} /><Skeleton width="100%" height={44} /></div>
      <div className="learn-card"><Skeleton width="50%" height={18} /><Skeleton width="100%" height={52} /></div>
    </div>
    <p className="sr-only" role="status">Loading credits…</p>
  </>;
  const referral = data.referral ? location.origin + '/signup?ref=' + encodeURIComponent(data.referral) : null;
  const reasonLabel = (reason: string) => reason.toLowerCase().replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
  return <div className="learn-stack" data-testid="community-credits">
    {account.error && <p className="error" role="alert">{account.error}</p>}
    <div className="learn-dash">
      <section className="learn-card" aria-labelledby="credits-title">
        <div className="cm-credit-hero">
          <div className="cm-balance-ring">
            <strong className="cm-balance">{data.balance}</strong>
            <span className="cm-balance-label">credits available</span>
          </div>
          <div className="cm-credit-copy">
            <h2 id="credits-title"><Coins size={18} aria-hidden="true" /> Credits</h2>
            <p>{data.qualified} of {data.referred} referrals have solved their first problem. Credits are earned from qualified referrals.</p>
            {referral
              ? <label className="cm-referral">Referral link<input readOnly value={referral} onFocus={(event) => event.target.select()} /></label>
              : <Link className="learn-link" to="/practice/dashboard?tab=profile">Set a handle to get a referral link<ArrowUpRight size={14} aria-hidden="true" /></Link>}
          </div>
        </div>
        <div className="learn-divider" />
        <div className="learn-section-head"><div><h2>Credit history</h2><p>Every credit earned or spent on this account.</p></div></div>
        {data.entries.length === 0
          ? <EmptyState title="No credit activity yet" description="Share your referral link. Credits appear after a referral solves their first problem." icon={<Coins size={20} />} />
          : <div className="cm-ledger">
            {data.entries.map((item) => <div className="cm-ledger__row" key={item.id}>
              <span>{reasonLabel(item.reason)}</span>
              <span className={'cm-ledger__amount' + (item.amount < 0 ? ' cm-ledger__amount--spend' : '')}>{item.amount > 0 ? '+' : ''}{item.amount}</span>
            </div>)}
          </div>}
      </section>
      <section className="learn-card" aria-labelledby="rewards-title">
        <div className="learn-section-head">
          <div><h2 id="rewards-title"><Gift size={18} aria-hidden="true" /> Rewards store</h2><p>Redeem credits for practice access and campus rewards.</p></div>
          {data.balance > 0 && <Badge tone="accent">{data.balance} credits</Badge>}
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {!data.store.length
          ? <EmptyState title="No rewards available" description="The store is being restocked. Check back soon." icon={<Gift size={20} />} />
          : <div className="cm-store">
            {data.store.map((item) => <div className="cm-store__row" key={item.id}>
              <div className="cm-store__copy">
                <strong>{item.title}</strong>
                <p>{item.details}</p>
                <span className="cm-store__cost">{item.cost} credits · {item.stock} available</span>
              </div>
              <Button variant="secondary" size="sm" disabled={!item.stock || item.cost > data.balance} onClick={() => {
                if (confirm('Redeem ' + item.title + ' for ' + item.cost + ' credits?')) void update(item.id, false);
              }}>Redeem</Button>
            </div>)}
          </div>}
      </section>
    </div>
    <section className="learn-card" aria-labelledby="redemptions-title">
      <div className="learn-section-head"><div><h2 id="redemptions-title">Your redemptions</h2><p>Pending rewards can be cancelled before they are fulfilled.</p></div></div>
      {data.redemptions.length === 0
        ? <EmptyState title="Nothing redeemed yet" description="Rewards you redeem will be listed here with their state." icon={<Gift size={20} />} />
        : <div className="cm-store">
          {data.redemptions.map((item) => <div className="cm-store__row" key={item.id}>
            <div className="cm-store__copy"><strong>{item.reward.title}</strong><span className="cm-store__cost">{item.cost} credits · {item.state.toLowerCase()}</span></div>
            {item.state === 'PENDING' && <Button variant="secondary" size="sm" onClick={() => void update(item.id, true)}>Cancel</Button>}
          </div>)}
        </div>}
    </section>
  </div>;
}

function Administration() {
  const queue = useResource<{ entries: Entry[] }>(base + '/admin/board');
  const opportunities = useResource<{ opportunities: Array<Opportunity & { published: boolean; clicks: number; imported: boolean; verifiedAt: string | null; sourceUrl: string | null }> }>(base + '/admin/opportunities');
  const redemptions = useResource<{ redemptions: Array<{ id: string; reward: { title: string }; user: { name: string }; cost: number }> }>(base + '/admin/redemptions');
  const [error, setError] = useState('');
  async function update(path: string, reload: () => void, values?: object) {
    try {
      if (values) await api.patch(base + path, values);
      else await api.post(base + path);
      setError(''); reload();
    } catch (failure) { setError(errorMessage(failure, 'The change could not be saved.')); }
  }
  return <div className="feature-grid">
    <ProblemBankAdmin />
    {(error || queue.error || opportunities.error || redemptions.error) && <p className="error" role="alert">{error || queue.error || opportunities.error || redemptions.error}</p>}
    <section className="feature-card"><h2>Review submissions</h2>
      {queue.data?.entries.length === 0 && <p className="muted">Nothing awaiting review.</p>}
      {queue.data?.entries.map((item) => <div className="feature-row" key={item.id}>
        <div><strong>{item.title}</strong><p>{item.body}</p><p className="muted">{kinds[item.kind]}{item.ambassadorCollegeDomain && ' · ' + item.ambassadorCollegeDomain}</p>{item.payload != null && <details><summary>Review submitted details</summary><pre>{JSON.stringify(item.payload, null, 2)}</pre></details>}</div>
        <div className="inline-controls">{item.kind === 'REPORT' ? <>
          <button className="button" onClick={() => { const reason = window.prompt('Reason for removing this reported item'); if (reason) void update('/admin/reports/' + item.id, queue.reload, { state: 'APPROVED', reason }); }}>Remove reported item</button>
          <button className="button" onClick={() => { const reason = window.prompt('Reason for dismissing this report'); if (reason) void update('/admin/reports/' + item.id, queue.reload, { state: 'REJECTED', reason }); }}>Dismiss report</button>
        </> : item.state === 'PENDING' ? <>
          <button className="button primary" onClick={() => void update('/admin/board/' + item.id, queue.reload, { state: 'APPROVED' })}>Approve</button>
          <button className="button" onClick={() => {
            const reason = window.prompt('Enter an optional reason for declining this submission.');
            if (reason !== null) void update('/admin/board/' + item.id, queue.reload, { state: 'REJECTED', reason });
          }}>Reject</button>
        </> : <button className="button" onClick={() => void update('/admin/board/' + item.id, queue.reload, { state: 'SHIPPED' })}>Mark shipped</button>}</div>
      </div>)}
    </section>
    <ActionForm submit="Save opportunity" onDone={opportunities.reload} action={async (form) => {
      const due = String(form.get('due') ?? '');
      await api.post(base + '/admin/opportunities', { title: form.get('title'), company: form.get('company'),
        category: form.get('category'), summary: form.get('summary'), applyUrl: form.get('applyUrl'),
        closesAt: due ? new Date(due).toISOString() : null, published: form.has('published'), remote: form.has('remote') });
    }}>
      <h2>New opportunity</h2><label>Title<input name="title" required minLength={3} maxLength={120} /></label>
      <label>Company<input name="company" required minLength={2} maxLength={100} /></label>
      <label>Type<select name="category">{opportunityCategories.map((label) => <option key={label}>{label}</option>)}</select></label>
      <label>Summary<textarea name="summary" required minLength={10} maxLength={2000} /></label>
      <label>Application URL<input type="url" name="applyUrl" placeholder="https://" required /></label>
      <label>Closing date<input type="datetime-local" name="due" /></label>
      <label className="check-label"><input type="checkbox" name="remote" />Remote</label>
      <label className="check-label"><input type="checkbox" name="published" />Publish</label>
    </ActionForm>
    <OpportunityImport onImported={opportunities.reload} />
    {opportunities.error && <p className="error" role="alert">{opportunities.error}</p>}
    <section className="feature-card"><h2>Manage opportunities</h2>{opportunities.data?.opportunities.map((item) =>
      <div className="feature-row opportunity-admin-row" key={item.id}>
        <div><strong>{item.title}</strong><p className="muted">{item.clicks} apply clicks
          {item.imported && (item.verifiedAt ? ' · Source verified' : ' · Pending verification')}</p>
          {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Official source</a>}
        </div>
        {item.imported && !item.verifiedAt
          ? <button className="button" type="button" onClick={() => {
            if (window.confirm('Confirm you checked the official source and application details.')) {
              void update('/admin/opportunities/' + item.id + '/verify', opportunities.reload, { confirmed: true });
            }
          }}>Verify source</button>
          : <button className="button" type="button" onClick={() => void update('/admin/opportunities/' + item.id, opportunities.reload, { published: !item.published })}>{item.published ? 'Unpublish' : 'Publish'}</button>}
      </div>)}
    </section>
    <ActionForm submit="Add reward" action={async (form) => {
      await api.post(base + '/admin/rewards', { title: form.get('title'), details: form.get('details'), stock: Number(form.get('stock')), cost: Number(form.get('cost')) });
    }}>
      <h2>Add store reward</h2><label>Title<input name="title" required minLength={3} maxLength={120} /></label>
      <label>Details<textarea name="details" required minLength={2} maxLength={1500} /></label>
      <div className="field-grid"><label>Stock<input type="number" name="stock" min={1} max={10000} defaultValue={1} required /></label>
        <label>Credits<input type="number" name="cost" min={1} max={1000000} required /></label></div>
    </ActionForm>
    <section className="feature-card"><h2>Pending redemptions</h2>
      {redemptions.error && <p className="error" role="alert">{redemptions.error}</p>}
      {redemptions.data?.redemptions.map((row) => <div className="feature-row" key={row.id}><div><strong>{row.reward.title}</strong><p>{row.user.name}</p></div>
        <button className="button" onClick={() => void update('/admin/redemptions/' + row.id + '/fulfill', redemptions.reload)}>Mark fulfilled</button></div>)}
    </section>
  </div>;
}

export default function Community() {
  const [params, setParams] = useSearchParams();
  const { user } = useSession();
  const admin = user?.role === 'SUPER_ADMIN';
  const tab = params.get('view') ?? 'board';
  const items = [['board', 'Feature board'], ['opportunities', 'Opportunities'], ['credits', 'Credits and rewards'], ['ambassador', 'Ambassador'], ...(admin ? [['admin', 'Administration'], ['accounts', 'Accounts'], ['analytics', 'Analytics'], ['audit', 'Audit log'], ['settings', 'Settings']] : [])];
  return <main className="learn-page" data-testid="community-page">
    <PageHeader
      title="Community"
      subtitle="Suggest improvements, find opportunities, and use the credits you earn."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Community' }]}
    />
    <nav className="learn-tabs" aria-label="Community views">{items.map(([id, label]) => <button key={id} aria-pressed={id === tab} onClick={() => setParams({ view: id! })}>{label}</button>)}</nav>
    {tab === 'settings' && admin ? <OperationalSettings /> : tab === 'opportunities' ? <Opportunities /> : tab === 'credits' ? <Credits /> : tab === 'ambassador' ? <Ambassador /> : tab === 'admin' && admin ? <Administration /> : tab === 'accounts' && admin ? <AdminAccounts /> : tab === 'audit' && admin ? <AdminAudit /> : tab === 'analytics' && admin ? <AdminAnalytics /> : <Board />}
  </main>;
}
