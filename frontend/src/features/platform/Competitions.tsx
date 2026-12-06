import { Fragment, memo, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, ChevronRight, Clock, Crown, LockKeyhole, Search, Shield, Swords,
  Trophy, Users,
} from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ProblemSummary } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { Badge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { DifficultyBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/States';
import { slugUrl, useResource } from './resource';
import { canOpenProblemBank, problemBankPage } from '../practice/problem-bank-input';
import { clockLabel, countdownLabel } from '../exams/common';
import './contests.css';

type Event = { id: string; title: string; description: string; kind: 'CONTEST' | 'BATTLE'; isPrivate: boolean;
  startsAt: string | null; endsAt: string | null; status: 'Lobby' | 'Upcoming' | 'Active' | 'Ended'; submitGraceSeconds: number;
  battleDurationMinutes: number | null; battleMaxTeamSize: number | null; joined: boolean; host: boolean; players: number };
type Competition = Omit<Event, 'players'> & {
  joinCode: string | null;
  myTeam: number | null;
  roster: RosterEntry[];
  problems: Array<Pick<ProblemSummary, 'slug' | 'title' | 'difficulty'> & { solved?: boolean; teamSolved?: boolean; contestOnly?: boolean }>;
  teams: Array<{ name: string; points: number; solved: number }>;

  rows: Array<{ displayName: string; team: number | null; points: number; solved: number; own: boolean }>;
};
type RosterEntry = { userId?: string; displayName: string; team: number | null; own: boolean };
type StatusTab = 'all' | 'upcoming' | 'live' | 'past';
const teamLabel = (team: number | null) => team === 0 ? 'Team Alpha' : team === 1 ? 'Team Beta' : 'Unassigned';
const dateLabel = (value: string) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const eventUrl = (id: string) => '/practice/competitions/' + id;
const eventDay = (value: string) => new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' });
const eventTime = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const statusTone: Record<Event['status'], BadgeTone> = { Lobby: 'info', Upcoming: 'info', Active: 'accent', Ended: 'neutral' };
const statusLabel: Record<Event['status'], string> = { Lobby: 'Lobby', Upcoming: 'Upcoming', Active: 'Live', Ended: 'Ended' };
function localInput(value: number) {
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function inStatus(event: Event, tab: StatusTab) {
  if (tab === 'all') return true;
  if (tab === 'live') return event.status === 'Active';
  if (tab === 'past') return event.status === 'Ended';
  return event.status === 'Upcoming' || event.status === 'Lobby';
}
function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

const EventWhen = memo(function EventWhen({ event }: { event: Event }) {
  const now = useNow(event.status === 'Active' || event.status === 'Upcoming');
  if (event.status === 'Active' && event.endsAt) return <span className="contest-when contest-when--live">
    <Clock size={13} aria-hidden="true" /> {clockLabel(event.endsAt, now)} remaining
  </span>;
  if (event.status === 'Upcoming' && event.startsAt) return <span className="contest-when">
    <Clock size={13} aria-hidden="true" /> starts in {countdownLabel(event.startsAt, now)}
  </span>;
  if (event.status === 'Lobby') return <span className="contest-when"><Swords size={13} aria-hidden="true" /> waiting for host</span>;
  if (event.endsAt) return <span className="contest-when"><CalendarDays size={13} aria-hidden="true" /> ended {dateLabel(event.endsAt)}</span>;
  return null;
});

function CreateEvent({ cancelled }: { cancelled(): void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<'CONTEST' | 'BATTLE'>('CONTEST');
  const [search, setSearch] = useState('');
  const catalogue = useResource<{ problems: Array<{ slug: string; title: string; contestOnly: boolean; mine?: boolean }> }>('/practice/competitions/problem-options?kind=' + kind);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const { user } = useSession();
  const battle = kind === 'BATTLE';
  const student = user?.role === 'STUDENT';
  const problemLimit = battle ? student ? 8 : 250 : 10;
  const query = search.trim().toLowerCase();
  const problems = catalogue.data?.problems.filter((item) =>
    (!battle || !item.contestOnly) && (selected.includes(item.slug) || item.title.toLowerCase().includes(query) || item.slug.includes(query)),
  );
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setNotice(''); setBusy(true);
    try {
      const { data } = await api.post<{ id: string }>('/practice/competitions', {
        title: form.get('title'), description: form.get('description'), kind, problemSlugs: selected,
        ...(battle ? {
          durationMinutes: Number(form.get('duration')), maxTeamSize: Number(form.get('teamSize')),
        } : {
          isPrivate: form.get('visibility') !== 'public',
          startsAt: new Date(String(form.get('start'))).toISOString(),
          endsAt: new Date(String(form.get('end'))).toISOString(),
          submitGraceSeconds: Number(form.get('grace')),
        }),
      });
      navigate(eventUrl(data.id));
    } catch (reason) { setNotice(errorMessage(reason, 'Could not create the competition.')); }
    finally { setBusy(false); }
  }
  return <form className="contest-create" onSubmit={create} data-testid="create-event-form">
    <div className="contest-create__head">
      <div><span className="eyebrow">Host a room</span><h2>Create competition</h2>
        <p className="muted">A contest runs in a window. A battle room starts when the host starts it.</p></div>
      <Button variant="ghost" onClick={cancelled}>Cancel</Button>
    </div>
    <div className="contest-create__grid">
      <div className="contest-create__col">
        <label className="contest-field">Title<input name="title" minLength={battle ? 1 : 3} maxLength={100} required placeholder={battle ? 'Friday night battle' : 'Arrays sprint'} /></label>
        <label className="contest-field">Description<textarea name="description" maxLength={battle ? 300 : 1000} rows={3} placeholder="What participants should know." /></label>
        <label className="contest-field">Format<select name="kind" value={kind} onChange={(event) => { setSelected([]); setKind(event.target.value === 'BATTLE' ? 'BATTLE' : 'CONTEST'); }}><option value="CONTEST">Contest</option><option value="BATTLE">Battle room</option></select></label>
        {battle ? <Fragment key="battle">
          <div className="contest-form-grid">
            <label className="contest-field">Match duration (minutes)<input type="number" name="duration" min={student ? 30 : 1} max={student ? 240 : 10080} defaultValue={30} required /></label>
            <label className="contest-field">Players per team<input type="number" name="teamSize" min={2} max={6} defaultValue={4} required /></label>
          </div>
          <p className="contest-note">Players join by invite code. The timer starts when the host starts the battle.</p>
        </Fragment> : <Fragment key="contest">
          <label className="contest-field">Visibility<select name="visibility"><option value="private">Invite only</option>{user && !student && <option value="public">Public</option>}</select></label>
          <div className="contest-form-grid">
            <label className="contest-field">Starts<input type="datetime-local" required name="start" defaultValue={localInput(Date.now())} /></label>
            <label className="contest-field">Ends<input type="datetime-local" required name="end" defaultValue={localInput(Date.now() + 3_600_000)} /></label>
          </div>
          <label className="contest-field">Submit grace (seconds)<input type="number" name="grace" min={0} max={300} defaultValue={5} required /></label>
          <p className="contest-note">Submissions that arrive after the end time are refused, except for one already in flight within the grace.</p>
        </Fragment>}
      </div>
      <div className="contest-create__col contest-create__problems">
        <div className="contest-create__problem-head">
          <div><span className="eyebrow">Problem set</span><h3>Problems <span className="contest-count">{selected.length} / {problemLimit}</span></h3></div>
          <label className="contest-search"><Search size={15} aria-hidden="true" /><span className="sr-only">Search problems</span>
            <input type="search" placeholder="Search by title or slug" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search problems" />
          </label>
        </div>
        {catalogue.error && <p role="alert" className="error">{catalogue.error}</p>}
        <fieldset className="problem-picker contest-problem-picker"><legend className="sr-only">Problems</legend>
          {problems?.length === 0 && <p className="muted">No matching problems.</p>}
          {problems?.map((item) => <label className="check-label" key={item.slug}>
            <input type="checkbox" checked={selected.includes(item.slug)} disabled={!selected.includes(item.slug) && selected.length >= problemLimit}
              onChange={(event) => setSelected((slugs) => event.target.checked ? [...slugs, item.slug] : slugs.filter((slug) => slug !== item.slug))} />
            <span>{item.title}{item.contestOnly && <span className="muted"> {item.mine ? '(Mine)' : '(Contest only)'}</span>}</span>
          </label>)}
        </fieldset>
      </div>
    </div>
    {notice && <p className="error" role="alert">{notice}</p>}
    <div className="contest-create__foot">
      <span className="contest-note">{selected.length === 0 ? 'Choose at least one problem.' : selected.length + ' selected.'}</span>
      <Button type="submit" variant="primary" disabled={busy || !selected.length || selected.length > problemLimit} loading={busy}>
        {battle ? 'Create battle room' : 'Create competition'}
      </Button>
    </div>
  </form>;
}

export default function Competitions() {
  const list = useResource<{ events: Event[] }>('/practice/competitions');
  const { user } = useSession();
  const canHost = user?.role === 'TEACHER' || user?.role === 'ADMIN';
  const participant = user?.role === 'STUDENT';
  const [notice, setNotice] = useState('');
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const type = params.get('type') ?? 'all';
  const stateParam = params.get('state');
  const tab: StatusTab = stateParam === 'live' || stateParam === 'past' || stateParam === 'upcoming' ? stateParam : 'all';
  const navigate = useNavigate();
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setNotice('');
    const form = new FormData(event.currentTarget);
    try {
      const { data } = await api.post<{ id: string }>('/practice/competitions/join-private', { invite: form.get('invite') });
      navigate(eventUrl(data.id));
    } catch (reason) { setNotice(errorMessage(reason, 'Could not join with that code.')); }
  }
  function update(next: { type?: string; state?: StatusTab }) {
    const query = new URLSearchParams(params);
    if (next.type !== undefined) { if (next.type === 'all') query.delete('type'); else query.set('type', next.type); }
    if (next.state !== undefined) { if (next.state === 'all') query.delete('state'); else query.set('state', next.state); }
    setParams(query);
  }
  const byType = list.data?.events.filter((item) => type === 'all' || (type === 'private' ? item.isPrivate && item.kind === 'CONTEST' : type === 'public' ? !item.isPrivate && item.kind === 'CONTEST' : item.kind === 'BATTLE'));
  const visible = byType?.filter((item) => inStatus(item, tab));
  const live = visible?.filter((item) => item.status === 'Active') ?? [];
  const upcoming = visible?.filter((item) => item.status === 'Upcoming' || item.status === 'Lobby') ?? [];
  const past = visible?.filter((item) => item.status === 'Ended') ?? [];
  const groups: Array<{ id: string; label: string; events: Event[]; hint: string }> = [
    { id: 'live', label: 'Live now', events: live, hint: 'Running now. Points update as submissions are judged.' },
    { id: 'upcoming', label: 'Upcoming', events: upcoming, hint: 'Scheduled contests and battle lobbies waiting for players.' },
    { id: 'past', label: 'Past', events: past, hint: 'Finished rooms with final standings.' },
  ].filter((group) => group.events.length > 0);
  const liveCount = byType?.filter((item) => item.status === 'Active').length ?? 0;
  const upcomingCount = byType?.filter((item) => item.status === 'Upcoming' || item.status === 'Lobby').length ?? 0;
  const shouldPoll = Boolean(visible?.some((item) => item.status === 'Active' || item.status === 'Upcoming' || item.status === 'Lobby'));
  useEffect(() => {
    if (!shouldPoll) return;
    // Status changes happen on the server; refetch so the Live/Past groups and countdowns agree.
    const timer = window.setInterval(list.reload, 15_000);
    return () => window.clearInterval(timer);
  }, [shouldPoll, list.reload]);

  return <main className="contest-page">
    <PageHeader
      title="Contests"
      subtitle="Solve against the clock in contests or meet another team in a battle room."
      meta={<>
        <span className={`contest-pulse ${liveCount ? 'is-live' : ''}`}><i aria-hidden="true" />{liveCount ? liveCount + ' live now' : 'No live rooms'}</span>
        <span className="contest-pulse">{upcomingCount} upcoming</span>
      </>}
      actions={<>
        {canOpenProblemBank(user?.role) && <Link className="cc-btn cc-btn--secondary" to={problemBankPage}>Problem bank</Link>}
        {participant && <Link className="cc-btn cc-btn--secondary" to="/practice/leaderboard">Leaderboard</Link>}
        {canHost && <Button variant="primary" onClick={() => setCreating((value) => !value)}>{creating ? 'Close form' : 'Create competition'}</Button>}
      </>}
      data-testid="contests-header"
    />
    {creating && canHost ? <CreateEvent cancelled={() => setCreating(false)} /> : <>
      {participant && <form className="contest-join" onSubmit={join}>
        <span className="contest-join__icon" aria-hidden="true"><LockKeyhole size={17} /></span>
        <label className="contest-field contest-join__field">Join with an invite code
          <input name="invite" required maxLength={12} autoComplete="off" placeholder="e.g. 03FF30F60CC8" />
        </label>
        <Button type="submit">Join</Button>
        {notice && <p role="alert" className="error contest-join__error">{notice}</p>}
      </form>}

      <div className="contest-filterbar">
        <nav className="learn-tabs contest-tabs" aria-label="Competition status">
          {([['all', 'All'], ['upcoming', 'Upcoming'], ['live', 'Live'], ['past', 'Past']] as Array<[StatusTab, string]>).map(([id, label]) =>
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => update({ state: id })}>{label}</button>)}
        </nav>
        <label className="contest-type-filter">Show
          <select value={type} onChange={(event) => update({ type: event.target.value })}>
            <option value="all">Everything</option>
            <option value="public">Public contests</option>
            <option value="private">Invite-only contests</option>
            <option value="battle">Battle rooms</option>
          </select>
        </label>
      </div>

      {list.error ? <p className="error" role="alert">{list.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={list.reload}>Retry</button></p>
        : !visible ? <p role="status">Loading competitions…</p>
        : visible.length === 0 ? <EmptyState icon={<Trophy size={22} />}
          title={creating ? 'Nothing to show' : tab === 'all' ? 'No competitions in this view' : 'Nothing here yet'}
          description={tab === 'all' ? 'Change the show filter, join with a code, or create the first room.' : 'Try another status or show filter.'}
          action={<Button variant="secondary" onClick={() => { update({ type: 'all', state: 'all' }); }}>Reset filters</Button>} />
        : <div className="contest-groups">
          {groups.map((group) => <section className="contest-group" key={group.id} aria-labelledby={'contest-group-' + group.id}>
            <div className="contest-group__head">
              <div><h2 id={'contest-group-' + group.id}>{group.label}</h2><p>{group.hint}</p></div>
              <span className="contest-group__count">{group.events.length}</span>
            </div>
            <div className="contest-list">
              {group.events.map((item) => <Link to={eventUrl(item.id)} className="contest-row" key={item.id} data-testid={`contest-row-${item.id}`}>
                <span className="contest-row__when">
                  <strong>{item.startsAt ? eventDay(item.startsAt) : '—'}</strong>
                  <span>{item.startsAt ? eventTime(item.startsAt) : 'Lobby'}</span>
                </span>
                <span className="contest-row__main">
                  <span className="contest-row__badges">
                    <Badge tone={item.kind === 'BATTLE' ? 'violet' : 'info'} size="sm" icon={item.kind === 'BATTLE' ? <Swords size={11} aria-hidden="true" /> : <Trophy size={11} aria-hidden="true" />}>{item.kind === 'BATTLE' ? 'Battle room' : 'Contest'}</Badge>
                    {item.isPrivate && <Badge tone="neutral" size="sm" icon={<LockKeyhole size={11} aria-hidden="true" />}>Invite only</Badge>}
                  </span>
                  <span className="contest-row__title">{item.title}</span>
                  {item.description && <span className="contest-row__desc">{item.description}</span>}
                  <span className="contest-row__meta">
                    <span><Users size={13} aria-hidden="true" /> {item.players} {item.players === 1 ? 'player' : 'players'}</span>
                    {item.kind === 'BATTLE'
                      ? <span><Clock size={13} aria-hidden="true" /> {item.battleDurationMinutes ?? '—'} min match · teams of {item.battleMaxTeamSize ?? '—'}</span>
                      : <span><Clock size={13} aria-hidden="true" /> {item.startsAt && item.endsAt ? Math.max(0, Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60_000)) : '—'} min window</span>}
                  </span>
                </span>
                <span className="contest-row__side">
                  <Badge tone={statusTone[item.status]} dot={item.status === 'Active'}>{statusLabel[item.status]}</Badge>
                  <EventWhen event={item} />
                  <ChevronRight size={17} className="contest-row__arrow" aria-hidden="true" />
                </span>
              </Link>)}
            </div>
          </section>)}
        </div>}
    </>}
  </main>;
}

function BattleLobby({ item, working, act }: {
  item: Competition;
  working: boolean;
  act(path: string, payload?: unknown): Promise<boolean>;
}) {
  const [changes, setChanges] = useState<Record<string, number | null>>({});
  const assignments = item.roster.flatMap(({ userId, team }) =>
    userId !== undefined && userId in changes && changes[userId] !== team ? [{ userId, team: changes[userId]! }] : []);
  const maxPlayers = item.battleMaxTeamSize ?? 0;
  const ready = [0, 1].every((team) => item.roster.some((player) => player.team === team));

  async function assign(mode: 'random' | 'manual') {
    if (await act('/assign-teams', { mode, assignments })) setChanges({});
  }

  return <section className="contest-card contest-lobby">
    <div className="contest-card__head">
      <div><span className="eyebrow">Lobby</span><h2>Team roster</h2>
        <p>{item.roster.length} of {maxPlayers * 2} players · up to {maxPlayers} per team</p></div>
      <Badge tone={ready ? 'success' : 'warning'} dot>{ready ? 'Ready to start' : 'Teams not ready'}</Badge>
    </div>
    {item.roster.length === 0 && <EmptyState icon={<Users size={20} />} title="Waiting for players" description="Share the invite code. Players who join appear here." />}
    <div className="contest-roster">
      {item.roster.map(({ userId, displayName, team, own }, index) => {
        const shown = userId !== undefined && userId in changes ? changes[userId] : team;
        return <div className="contest-roster__row" key={userId ?? index}>
          <span className={`contest-roster__team contest-roster__team--${shown ?? 'none'}`} aria-hidden="true">{shown === 0 ? 'A' : shown === 1 ? 'B' : '·'}</span>
          <span className="contest-roster__name">{displayName}{own ? ' (you)' : ''}</span>
          {item.host && userId ? <label className="contest-roster__select">Team
            <select aria-label={'Team for ' + displayName} disabled={working} value={shown ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                setChanges((prior) => ({ ...prior, [userId]: value === '' ? null : Number(value) }));
              }}>
              <option value="">Unassigned</option><option value="0">Team Alpha</option><option value="1">Team Beta</option>
            </select>
          </label> : <span className="muted contest-roster__team-label">{teamLabel(team)}</span>}
        </div>;
      })}
    </div>
    {item.host ? <>
      <p className="contest-note">Assign at least one player to each team to start. Unassigned players can spectate.</p>
      <div className="contest-lobby__actions">
        <Button disabled={working || !assignments.length} onClick={() => void assign('manual')}>Save teams</Button>
        <Button disabled={working || item.roster.length < 2} onClick={() => void assign('random')}>Randomize teams</Button>
        <Button variant="primary" disabled={working || !ready || !!assignments.length} onClick={() => void act('/start')}>Start battle</Button>
        <Button variant="danger" disabled={working} onClick={() => void act('cancel')}>Cancel battle</Button>
      </div>
    </> : <Button disabled={working} onClick={() => void act('/leave')}>Leave lobby</Button>}
  </section>;
}

function BattleClock({ endsAt, onEnd }: { endsAt: string; onEnd(): void }) {
  const getRemaining = () => Math.max(0, Math.ceil((+new Date(endsAt) - Date.now()) / 1000));
  const [remaining, setRemaining] = useState(getRemaining);
  useEffect(() => {
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((+new Date(endsAt) - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) { clearInterval(timer); onEnd(); }
    }, 1000);
    return () => clearInterval(timer);
  }, [endsAt, onEnd]);
  const parts = [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60];
  return <span className="contest-clock"><Clock size={15} aria-hidden="true" /> <time>{parts.map((part) => String(part).padStart(2, '0')).join(':')}</time> remaining</span>;
}

export function CompetitionDetail() {
  const { id } = useParams();
  const { user } = useSession();
  const participant = user?.role === 'STUDENT';
  const event = useResource<Competition>('/practice/competitions/' + id);
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const reload = event.reload;
  const navigate = useNavigate();
  const ended = event.data?.status === 'Ended';
  useEffect(() => {
    if (ended) return;
    const timer = setInterval(reload, 15_000);
    return () => clearInterval(timer);
  }, [reload, ended]);

  async function act(path: string, payload?: unknown) {
    if (path === 'cancel' && !window.confirm('Cancel this battle lobby?')) return false;
    setWorking(true); setNotice('');
    const endpoint = '/practice/competitions/' + id;
    try {
      if (path === 'cancel') await api.delete(endpoint);
      else await api.post(endpoint + path, payload);
      if (path === 'cancel' || path === '/leave') navigate('/practice/competitions');
      else reload();
      return true;
    } catch (reason) {
      setNotice(errorMessage(reason, 'Could not update the competition.'));
      reload();
      return false;
    } finally { setWorking(false); }
  }
  const item = event.data?.id !== id ? undefined : event.data;
  const battle = item?.kind === 'BATTLE';
  const managedBattle = item?.battleDurationMinutes !== null && item?.battleDurationMinutes !== undefined;
  const canJoin = item && !item.joined && (managedBattle ? item.status === 'Lobby' && item.host : item.status !== 'Ended');
  // The status flips to Ended exactly at endsAt, but a contest allows a short submit grace.
  const graceOpen = Boolean(item && item.kind === 'CONTEST' && item.endsAt && item.submitGraceSeconds > 0 &&
    Date.now() <= Date.parse(item.endsAt) + item.submitGraceSeconds * 1000);
  const canPlay = item?.joined && (item.status === 'Active' || graceOpen) && (!battle || item.myTeam !== null);
  const [alpha, beta] = item?.teams ?? [];
  const result = battle && item?.status === 'Ended' && alpha && beta
    ? alpha.points === beta.points ? 'Tie game' : (alpha.points > beta.points ? alpha.name : beta.name) + ' wins'
    : null;
  const [alphaTeam, betaTeam] = item?.teams ?? [];
  const maxPoints = Math.max(1, alphaTeam?.points ?? 0, betaTeam?.points ?? 0);
  const showProblems = Boolean(item && (item.status !== 'Lobby' || item.host));
  const showBoard = Boolean(item && item.status !== 'Lobby');
  return <main className="contest-page contest-detail">
    <Link className="back-link" to="/practice/competitions"><ArrowLeft size={18} aria-hidden="true" /> Contests</Link>
    {item && event.error && <p className="error" role="alert">{event.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={reload}>Retry update</button></p>}
    {!item ? <p className={event.error ? 'error' : 'muted'} role="status">{event.error || 'Loading competition…'}</p> : <>
      <PageHeader
        title={item.title}
        subtitle={item.description || undefined}
        meta={<>
          <Badge tone={item.kind === 'BATTLE' ? 'violet' : 'info'} icon={item.kind === 'BATTLE' ? <Swords size={12} aria-hidden="true" /> : <Trophy size={12} aria-hidden="true" />}>{item.kind === 'BATTLE' ? 'Battle room' : 'Contest'}</Badge>
          <Badge tone={statusTone[item.status]} dot={item.status === 'Active'}>{statusLabel[item.status]}</Badge>
          {item.isPrivate && <Badge tone="neutral" icon={<LockKeyhole size={12} aria-hidden="true" />}>Invite only</Badge>}
          <span className="contest-header-fact"><Users size={14} aria-hidden="true" /> {Math.max(item.roster.length, item.rows.length)} joined</span>
        </>}
        actions={canJoin && participant ? <Button variant="primary" disabled={working} onClick={() => void act('/join')}>{battle ? 'Join as a player' : 'Join competition'}</Button> : undefined}
      />
      {notice && <p className="error" role="alert">{notice}</p>}
      <section className="contest-summary">
        <div className="contest-summary__lead">
          <span className="contest-summary__label">{item.kind === 'BATTLE' ? 'Battle' : 'Contest window'}</span>
          {item.startsAt && item.endsAt
            ? <><p className="contest-summary__dates">{dateLabel(item.startsAt)} <span aria-hidden="true">→</span> {dateLabel(item.endsAt)}</p>
              <p className="muted">{item.kind === 'CONTEST' ? (item.submitGraceSeconds > 0
                ? 'Submissions accepted for ' + item.submitGraceSeconds + 's after the end time'
                : 'Submissions close at the end time') : ''}</p></>
            : <p className="contest-summary__dates">{item.battleDurationMinutes ?? '—'} minute match · teams of {item.battleMaxTeamSize ?? '—'}</p>}
        </div>
        {battle && item.status === 'Active' && item.endsAt && <BattleClock endsAt={item.endsAt} onEnd={reload} />}
        {!battle && item.status === 'Upcoming' && item.startsAt && <ContestCountdown startsAt={item.startsAt} />}
        {!battle && item.status === 'Active' && item.endsAt && <ContestCountdown endsAt={item.endsAt} />}
        {item.joinCode && <div className="contest-invite" role="group" aria-label="Invite code">
          <span className="contest-invite__label">Invite code</span><code>{item.joinCode}</code>
          <span className="muted">Share this with participants.</span>
        </div>}
      </section>
      {result && <div className="contest-result" role="status"><Crown size={20} aria-hidden="true" /><div><span className="eyebrow">Result</span><strong>{result}</strong></div></div>}
      {item.status === 'Lobby' && <BattleLobby key={item.id} item={item} working={working} act={act} />}
      {battle && item.status === 'Active' && item.myTeam === null && <p className="contest-note">You’re spectating this battle.</p>}
      {item.status !== 'Lobby' && item.teams.length > 0 && <div className="contest-teams">
        {item.teams.map((team) => <div className="contest-team" key={team.name} data-team={team.name === 'Team Alpha' ? 'alpha' : 'beta'}>
          <div className="contest-team__head"><h2><Shield size={17} aria-hidden="true" />{team.name}</h2><Badge tone={team.points === maxPoints ? 'accent' : 'neutral'}>{team.points} pts</Badge></div>
          <p className="muted">{team.solved} {team.solved === 1 ? 'problem' : 'problems'} solved</p>
          <div className="contest-team__bar" aria-hidden="true"><span style={{ width: `${Math.round(100 * team.points / maxPoints)}%` }} /></div>
        </div>)}
      </div>}
      {(showProblems || showBoard) && <div className={item.status === 'Lobby' ? 'contest-columns contest-columns--single' : 'contest-columns'}>
        {showProblems && <section className="contest-card contest-problems">
          <div className="contest-card__head"><div><span className="eyebrow">Problem set</span><h2>Problems</h2><p>{item.problems.length ? item.problems.length + (item.problems.length === 1 ? ' problem' : ' problems') + ' in this room' : 'Problems open to participants at the start.'}</p></div></div>
          {!item.problems.length && <p className="muted">The problem list is hidden until the room starts.</p>}
          {item.problems.map((problem, index) => <div className="contest-problem" key={problem.slug}>
            <span className="contest-problem__index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <span className="contest-problem__main">
              {canPlay ? <Link className="contest-problem__link" to={slugUrl(problem.slug) + '?competition=' + item.id}>{problem.title}<ArrowRight size={15} aria-hidden="true" /></Link>
                : problem.contestOnly && (item.host || item.status === 'Ended')
                  ? <Link className="contest-problem__link" to={slugUrl(problem.slug)}>{problem.title}<ArrowRight size={15} aria-hidden="true" /></Link>
                  : <span className="contest-problem__title">{problem.title}</span>}
              <span className="contest-problem__meta"><DifficultyBadge difficulty={problem.difficulty} />{problem.contestOnly && <span className="muted">Contest only</span>}</span>
            </span>
            <span className="contest-problem__state">
              {problem.solved ? <Badge tone="success" size="sm">Solved</Badge>
                : problem.teamSolved ? <Badge tone="accent" size="sm">Team solved</Badge>
                : item.status === 'Active' ? <span className="muted">Open</span>
                : item.status === 'Upcoming' ? <span className="muted">Locked</span> : null}
            </span>
          </div>)}
        </section>}
        {showBoard && <section className="contest-card contest-board">
          <div className="contest-card__head"><div><span className="eyebrow">Standings</span><h2><Trophy size={17} aria-hidden="true" /> Leaderboard</h2><p>Live points for this room.</p></div></div>
          {item.rows.length === 0 && <p className="muted">No participants yet.</p>}
          {item.rows.length > 0 && <ol className="contest-board__list">
            {item.rows.map((row, i) => <li className={`contest-board__row ${i < 3 ? 'is-top' : ''}`} key={i + ':' + row.displayName}>
              <span className="contest-board__rank">{String(i + 1).padStart(2, '0')}</span>
              <span className="contest-board__player">
                <strong>{row.displayName}{row.own ? ' (you)' : ''}</strong>
                <span className="muted">{battle ? (row.team === null ? 'Spectator' : teamLabel(row.team)) + ' · ' + row.solved + ' solved' : row.solved + ' solved'}</span>
              </span>
              <span className="contest-board__points">{row.points}</span>
            </li>)}
          </ol>}
        </section>}
      </div>}
    </>}
  </main>;
}

function ContestCountdown({ startsAt, endsAt }: { startsAt?: string; endsAt?: string }) {
  const target = startsAt ?? endsAt;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!target) return null;
  return <div className="contest-summary__clock" data-testid="contest-countdown">
    <Clock size={16} aria-hidden="true" />
    <span>{startsAt ? 'Starts in' : 'Ends in'}</span>
    <strong>{countdownLabel(target, now)}</strong>
  </div>;
}
