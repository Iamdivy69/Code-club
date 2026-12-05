import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity, ArrowRight, ArrowUpRight, Award, BookOpen, CalendarCheck, Check, CheckCircle2, Flame,
  ListPlus, Pencil, Search, Target, Trash2,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { Avatar } from '../../ui/Avatar';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressBar, ProgressRing } from '../../ui/Progress';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { Stat } from '../../ui/Stat';
import { RoadmapWidget } from '../roadmap/Roadmap';
import { ExamProgressSection } from '../exams/ExamProgress';
import { slugUrl, useResource } from './resource';
import { Leaderboard } from './Leaderboard';
import { LearnerAnalytics } from './LearnerAnalytics';
import { ProfileProofActions } from './ProfileProof';
import { ProfileReport } from './ProfileReport';
import { WeeklyReviewSettings } from './WeeklyReviewSettings';
import { LeetCodeSettings, LeetCodeSummary } from './LeetCodeStats';
import { recruiterRoles, type CertificateSummary, type ExamProgress, type HiringPreferences, type LeetCodeStats, type ProblemSummary } from '../../../../shared/src/types/practice';
import './learner.css';

type Overview = {
  solved: number; attempted: number; attempts: number; xp: number; streak: { current: number; best: number };
  byTopic: Array<{ topic: string; total: number; solved: number; next: string | null }>;
  activity: Array<{ day: string; solved: number }>; next: string | null;
  profile: ({ handle: string; bio: string; isPublic: boolean; hiringOpen: boolean; sharePlacement: boolean } & HiringPreferences) | null;
  exams: ExamProgress;
};
type Challenge = { title: string; slug: string; done: boolean };
type Daily = { day: string; challenge: Challenge | null; weekly: Challenge | null; quiz: {
  prompt: string; topic: string; choices: string[]; correct: number | null; explanation: string | null; result: { score: number; total: number; skipped: boolean; choice: number | null } | null;
} | null };
type Playlist = { id: string; name: string; problems: Array<{ slug: string; title: string }> };

const levelFor = (solved: number) => solved <= 0 ? 0 : solved === 1 ? 1 : solved <= 3 ? 2 : solved <= 6 ? 3 : 4;
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const quizKeys = ['A', 'B', 'C', 'D', 'E', 'F'];

function ProblemLink({ item, children }: { item: string; children: string }) {
  return <Link to={slugUrl(item)} className="learn-link">{children}<ArrowRight size={14} aria-hidden="true" /></Link>;
}

function WeeklyPulse({ overview }: { overview: Overview }) {
  const activity = overview.activity ?? [];
  const activeDays = activity.filter((cell) => cell.solved > 0).length;
  const solves = activity.reduce((total, cell) => total + cell.solved, 0);
  const peak = Math.max(1, ...activity.map((cell) => cell.solved));
  return <section className="learn-hero" aria-label="Practice pulse" data-testid="study-hero">
    <div className="learn-hero__streak">
      <span className="learn-hero__label"><Flame size={15} aria-hidden="true" /> Current streak</span>
      <span className="learn-hero__value"><strong>{overview.streak.current}</strong><span>{overview.streak.current === 1 ? 'day' : 'days'}</span></span>
      <span className="learn-hero__best">Best streak · {overview.streak.best} {overview.streak.best === 1 ? 'day' : 'days'}</span>
    </div>
    <div className="learn-hero__activity">
      <p className="learn-hero__activity-copy">
        <strong>{solves}</strong> {solves === 1 ? 'solve' : 'solves'} on <strong>{activeDays}</strong> {activeDays === 1 ? 'day' : 'days'} in the last {activity.length || 28} days
      </p>
      <div className="learn-heatmap" role="img" aria-label={`Activity over the last ${activity.length || 28} days: ${solves} first solves on ${activeDays} days.`}>
        {activity.map((cell) => <span key={cell.day} data-level={levelFor(cell.solved)} title={`${longDay.format(new Date(cell.day + 'T12:00:00Z'))} · ${cell.solved} solved`} />)}
      </div>
      <div className="learn-heatmap-legend" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((level) => <i key={level} className={level ? `is-${level}` : undefined} />)}
        <span>More</span>
        <span className="learn-heatmap-legend__peak">Peak {peak} in a day</span>
      </div>
    </div>
    <div className="learn-hero__active">
      <ProgressRing value={activeDays} max={Math.max(activity.length, 1)} size={88} stroke={7} label={`${activeDays} active days in the last ${activity.length || 28} days`}>
        <span className="learn-hero__active-value">{activeDays}</span>
        <span className="learn-hero__active-max">/ {activity.length || 28}</span>
      </ProgressRing>
      <span className="learn-hero__active-caption">active days</span>
    </div>
  </section>;
}

function PulseSkeleton() {
  return <section className="learn-skeleton-hero" aria-hidden="true">
    <div className="learn-skeleton-lines"><Skeleton width={80} height={12} /><Skeleton width={116} height={40} /><Skeleton width={92} height={10} /></div>
    <div className="learn-skeleton-lines"><Skeleton width="55%" height={12} /><Skeleton width={230} height={74} /><Skeleton width="42%" height={10} /></div>
    <Skeleton width={88} height={88} radius="full" />
  </section>;
}

function ChallengeCard({ data, error, reload }: { data: Daily | undefined; error: string; reload(): void }) {
  const rows = data ? ([['Today', data.challenge], ['This week', data.weekly]] as const).filter(([, item]) => Boolean(item)) : [];
  return <section className="learn-card" aria-labelledby="challenges-title" data-testid="daily-challenges">
    <div className="learn-section-head">
      <div>
        <h2 id="challenges-title"><Target size={18} aria-hidden="true" /> Set problems</h2>
        <p>One problem for today, one longer pick for the week.</p>
      </div>
      <Link className="learn-link" to="/practice">All problems<ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {error && !data
      ? <ErrorState title="Set problems could not load" message={error} onRetry={reload} />
      : !data
        ? <div className="learn-skeleton-lines" role="status"><Skeleton width="70%" height={14} /><Skeleton width="55%" height={14} /><span className="sr-only">Loading set problems…</span></div>
        : rows.length === 0
          ? <EmptyState title="No set problems yet" description="Pick any problem from the catalogue while the daily set is being prepared." action={<Link className="cc-btn cc-btn--secondary" to="/practice">Browse problems</Link>} />
          : <div className="challenge-list">
            {rows.map(([label, item]) => item && <div className="challenge-row" key={label}>
              <span className="challenge-row__when">{label}</span>
              <div className="challenge-row__main">
                <ProblemLink item={item.slug}>{item.title}</ProblemLink>
                <span className="challenge-row__meta">{item.done ? 'Completed' : 'Ready to solve'}</span>
              </div>
              {item.done
                ? <Badge tone="success" icon={<Check size={12} aria-hidden="true" />}>Complete</Badge>
                : <Link className="cc-btn cc-btn--secondary cc-btn--sm" to={slugUrl(item.slug)}>Solve<ArrowRight size={14} aria-hidden="true" /></Link>}
            </div>)}
          </div>}
  </section>;
}

function DailyQuiz({ data, error, reload, saving, failure, onAnswer }: {
  data: Daily | undefined; error: string; reload(): void; saving: boolean; failure: string; onAnswer(choice: number | null): void;
}) {
  const quiz = data?.quiz;
  const result = quiz?.result ?? null;
  const answered = Boolean(result);
  return <section className="learn-card quiz-card" aria-labelledby="daily-quiz-title" data-testid="daily-quiz">
    <div className="learn-section-head">
      <div>
        <h2 id="daily-quiz-title"><BookOpen size={18} aria-hidden="true" /> Daily quiz</h2>
        <p>A quick concept check, one question a day.</p>
      </div>
      {quiz && <Badge tone="accent" size="sm">{quiz.topic}</Badge>}
    </div>
    {error && !data
      ? <ErrorState title="The daily quiz could not load" message={error} onRetry={reload} />
      : !data
        ? <div className="learn-skeleton-lines" role="status"><Skeleton width="90%" height={14} /><Skeleton width="100%" height={44} /><Skeleton width="100%" height={44} /><span className="sr-only">Loading the daily quiz…</span></div>
        : !quiz
          ? <EmptyState title="No quiz today" description="A new concept question appears each day. Try the set problems meanwhile." icon={<BookOpen size={20} />} />
          : <>
          <div className="quiz-meta">
            <span className="quiz-day">{data?.day} · IST</span>
          </div>
          <p className="quiz-prompt">{quiz.prompt}</p>
          <div className="quiz-options" role="group" aria-label="Quiz choices">
            {quiz.choices.map((label, index) => {
              const selected = result?.choice === index;
              const correct = answered && quiz.correct === index;
              const wrong = answered && selected && quiz.correct !== index;
              return <button
                key={label}
                type="button"
                className={'quiz-option' + (correct ? ' is-correct' : '') + (wrong ? ' is-wrong' : '')}
                aria-pressed={selected}
                disabled={saving || answered}
                onClick={() => onAnswer(index)}
              >
                <span className="quiz-option__key" aria-hidden="true">{quizKeys[index] ?? index + 1}</span>
                <span>{label}</span>
                {correct && <CheckCircle2 size={16} aria-hidden="true" className="quiz-option__mark" />}
              </button>;
            })}
          </div>
          {!answered && <Button variant="ghost" size="sm" disabled={saving} onClick={() => onAnswer(null)}>Skip today</Button>}
          {failure && <p className="error" role="alert">{failure}</p>}
          {result && <div className={'quiz-result' + (result.skipped ? ' quiz-result--skip' : result.score ? '' : ' quiz-result--miss')} role="status">
            <strong>{result.skipped ? 'Skipped today.' : result.score ? 'Correct.' : 'Incorrect.'}</strong>
            {quiz.explanation && <p>{quiz.explanation}</p>}
            {!result.skipped && quiz.correct !== null && quiz.correct !== undefined && <p className="quiz-result__answer">Answer: {quiz.choices[quiz.correct]}</p>}
          </div>}
        </>}
  </section>;
}

function TrackCards({ overview }: { overview: Overview }) {
  const certs = useResource<{ certificates: CertificateSummary[] }>('/practice/study/certificates');
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  async function claim(track: string) {
    setSaving(true); setNotice(''); setFailure('');
    try { await api.post('/practice/study/certificates', { track }); certs.reload(); setNotice('Certificate issued.'); }
    catch (reason) { setFailure(errorMessage(reason, 'Could not issue a certificate.')); }
    finally { setSaving(false); }
  }
  const earned = certs.data?.certificates.length ?? 0;
  return <section className="learn-card" aria-labelledby="tracks-title" data-testid="study-tracks">
    <div className="learn-section-head">
      <div>
        <h2 id="tracks-title"><Award size={18} aria-hidden="true" /> Learning paths</h2>
        <p>Topic tracks that lead to a verifiable certificate. {earned > 0 ? `${earned} earned so far.` : 'Reach the solve target to claim one.'}</p>
      </div>
      <Link className="learn-link" to="/practice/certifications">Certifications<ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {!certs.data && !certs.error
      ? <div className="learn-skeleton-lines" role="status"><Skeleton width="60%" height={14} /><Skeleton width="80%" height={10} /><Skeleton width="64%" height={14} /><span className="sr-only">Loading learning paths…</span></div>
      : overview.byTopic.length === 0
        ? <EmptyState title="No topic tracks yet" description="Paths appear as problems are published." icon={<Award size={20} />} />
        : <div className="learn-tracks">
          {overview.byTopic.map((path) => {
            const cert = certs.data?.certificates.find((item) => item.track === path.topic);
            const percentage = path.total ? Math.round(path.solved / path.total * 100) : 0;
            return <div className="learn-track" key={path.topic}>
              <div className="learn-track__main">
                <strong>{path.topic}</strong>
                <span>{path.solved} of {path.total} solved{path.next ? '' : ' · path cleared'}</span>
              </div>
              <div className="learn-track__progress">
                <div className="cc-progress__head"><span>{percentage}%</span><span className="cc-progress__value">{path.solved}/{path.total}</span></div>
                <ProgressBar value={path.solved} max={Math.max(path.total, 1)} label={path.topic + ' progress'} tone={percentage >= 100 ? 'success' : 'accent'} />
              </div>
              <div className="learn-track__action">
                {cert
                  ? <Link className="learn-link learn-track__earned" to={'/practice/verify/' + cert.id}>Certificate<ArrowUpRight size={14} aria-hidden="true" /></Link>
                  : path.next ? <ProblemLink item={path.next}>Continue</ProblemLink>
                    : path.total > 1 ? <Button size="sm" variant="secondary" disabled={saving} onClick={() => void claim(path.topic)}>Claim certificate</Button>
                      : null}
              </div>
            </div>;
          })}
        </div>}
    {(notice || failure || certs.error) && <p className={failure || certs.error ? 'error' : 'learn-muted'} role={failure || certs.error ? 'alert' : 'status'}>{failure || certs.error || notice}</p>}
  </section>;
}

function Playlists() {
  const lists = useResource<{ playlists: Playlist[] }>('/practice/study/playlists');
  const catalogue = useResource<{ problems: ProblemSummary[] }>('/practice/problems');
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [slugs, setSlugs] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  const problems = useMemo(() => {
    const rows = catalogue.data?.problems ?? [];
    const query = filter.trim().toLowerCase();
    return query ? rows.filter((item) => (item.title + ' ' + item.topic).toLowerCase().includes(query)) : rows;
  }, [catalogue.data, filter]);

  async function mutate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setFailure('');
    try {
      if (edit) await api.put('/practice/study/playlists/' + edit, { name, slugs });
      else await api.post('/practice/study/playlists', { name, slugs });
      setName(''); setSlugs([]); setEdit(null); setFilter(''); lists.reload();
    } catch (reason) { setFailure(errorMessage(reason, 'Could not save the playlist.')); }
    finally { setBusy(false); }
  }
  async function remove(item: Playlist) {
    if (!confirm('Delete “' + item.name + '”?')) return;
    setFailure('');
    try { await api.delete('/practice/study/playlists/' + item.id); lists.reload(); }
    catch (reason) { setFailure(errorMessage(reason, 'Could not remove the playlist.')); }
  }
  function resetForm() {
    setEdit(null); setName(''); setSlugs([]); setFilter('');
  }

  return <div className="learn-dash" data-testid="study-playlists">
    <section className="learn-card" aria-labelledby="playlists-title">
      <div className="learn-section-head">
        <div>
          <h2 id="playlists-title">Your playlists</h2>
          <p>Curated sets of problems for revision or a focused session.</p>
        </div>
        {lists.data && lists.data.playlists.length > 0 && <Badge tone="neutral">{lists.data.playlists.length}</Badge>}
      </div>
      {lists.error && <ErrorState title="Playlists could not load" message={lists.error} onRetry={lists.reload} />}
      {!lists.data && !lists.error && <div className="learn-skeleton-lines" role="status"><Skeleton width="50%" height={15} /><Skeleton width="72%" height={10} /><Skeleton width="44%" height={15} /><span className="sr-only">Loading playlists…</span></div>}
      {lists.data?.playlists.length === 0 && <EmptyState
        title="No playlists yet"
        description="Group the problems you want to revisit. Playlists are private to you."
        icon={<ListPlus size={20} />}
        action={<Button variant="secondary" onClick={() => nameRef.current?.focus()}>Create your first playlist</Button>}
      />}
      {lists.data && lists.data.playlists.length > 0 && <div className="playlist-list">
        {lists.data.playlists.map((item) => <article className="playlist-card" key={item.id}>
          <div className="playlist-card__head">
            <div className="playlist-card__copy">
              <strong>{item.name}</strong>
              <span>{item.problems.length} {item.problems.length === 1 ? 'problem' : 'problems'}</span>
            </div>
            <div className="learn-inline">
              <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => {
                setEdit(item.id); setName(item.name); setSlugs(item.problems.map((problem) => problem.slug)); setFilter('');
                nameRef.current?.focus();
              }}>Edit</Button>
              <Button size="sm" variant="ghost" aria-label={'Delete ' + item.name} onClick={() => void remove(item)} icon={<Trash2 size={15} />} />
            </div>
          </div>
          <div className="playlist-card__problems">
            {item.problems.map((problem, index) => <div className="playlist-problem" key={problem.slug}>
              <span className="playlist-problem__index" aria-hidden="true">{index + 1}</span>
              <ProblemLink item={problem.slug}>{problem.title}</ProblemLink>
            </div>)}
          </div>
        </article>)}
      </div>}
      {failure && <p className="error" role="alert">{failure}</p>}
    </section>

    <form className="learn-card pf-form" onSubmit={mutate} aria-labelledby="playlist-form-title">
      <div className="learn-section-head">
        <div>
          <h2 id="playlist-form-title">{edit ? 'Edit playlist' : 'Create playlist'}</h2>
          <p>Name it, then pick up to 30 problems.</p>
        </div>
        {edit && <Button size="sm" variant="ghost" onClick={resetForm}>Cancel</Button>}
      </div>
      <Input ref={nameRef} label="Name" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} placeholder="e.g. Binary search warm-ups" />
      <Input label="Filter problems" hideLabel icon={<Search size={15} />} placeholder="Filter by title or topic" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} inputSize="sm" />
      <fieldset className="problem-picker">
        <legend>Problems ({slugs.length}/30)</legend>
        {!catalogue.data && !catalogue.error && <p className="muted" role="status">Loading problems…</p>}
        {catalogue.error && <p className="error" role="alert">{catalogue.error}</p>}
        {problems.map((item) => <label className="check-label" key={item.slug}>
          <input
            type="checkbox"
            disabled={!slugs.includes(item.slug) && slugs.length >= 30}
            checked={slugs.includes(item.slug)}
            onChange={(event) => setSlugs((items) => event.target.checked ? [...items, item.slug] : items.filter((slug) => slug !== item.slug))}
          />
          <span>{item.title}<span className="picker-topic">{item.topic}</span></span>
        </label>)}
        {catalogue.data && problems.length === 0 && <p className="muted">No problems match this filter.</p>}
      </fieldset>
      <div className="learn-inline">
        <Button type="submit" variant="primary" loading={busy}>{edit ? 'Save playlist' : 'Create playlist'}</Button>
        <span className="pf-note">{slugs.length === 0 ? 'No problems selected yet.' : `${slugs.length} selected`}</span>
      </div>
      {failure && <p className="error" role="alert">{failure}</p>}
    </form>
  </div>;
}

function ProfileSettings({ initial, overview, onSaved }: { initial: Overview['profile']; overview: Overview; onSaved(): void }) {
  const certs = useResource<{ certificates: CertificateSummary[] }>('/practice/study/certificates');
  const [profile, setProfile] = useState(initial ?? { handle: '', bio: '', isPublic: false, hiringOpen: false, sharePlacement: false,
    availableForWork: false, preferredRole: null, expectedGraduation: null });
  const [failure, setFailure] = useState('');
  const [published, setPublished] = useState(initial?.isPublic ? initial.handle : null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setNotice(''); setFailure(''); setBusy(true);
    try {
      const { data } = await api.put<NonNullable<Overview['profile']>>('/practice/study/profile', profile);
      setProfile(data); setPublished(data.isPublic ? data.handle : null); setNotice('Profile saved.'); onSaved();
    } catch (reason) { setFailure(errorMessage(reason, 'Could not save the profile.')); }
    finally { setBusy(false); }
  }
  const displayHandle = profile.handle || 'your-handle';
  return <div className="pf-shell" data-testid="profile-settings">
    <form className="learn-card pf-form" onSubmit={save} aria-labelledby="profile-title">
      <div className="learn-section-head">
        <div>
          <h2 id="profile-title">Public profile</h2>
          <p>Choose what appears on your public practice page and on leaderboards.</p>
        </div>
        {profile.isPublic ? <Badge tone="success" dot>Public</Badge> : <Badge tone="neutral" dot>Private</Badge>}
      </div>
      <Input label="Public handle" required pattern={'[a-z][a-z0-9\\-]{2,31}'} value={profile.handle} placeholder="your-handle" onChange={(event) => setProfile({ ...profile, handle: event.target.value })} hint="Lowercase letters, numbers and hyphens." />
      <label className="learn-field"><span>Bio</span><textarea maxLength={500} rows={4} value={profile.bio} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} /></label>
      <div className="pf-toggles">
        <label className="pf-toggle">
          <input type="checkbox" checked={profile.isPublic} onChange={(event) => setProfile({ ...profile, isPublic: event.target.checked, hiringOpen: event.target.checked && profile.hiringOpen })} />
          <span className="pf-toggle__copy"><strong>Make my practice profile public</strong><span>Public profiles appear on leaderboards with practice stats and verified college.</span></span>
        </label>
        <label className="pf-toggle">
          <input type="checkbox" checked={profile.hiringOpen} disabled={!profile.isPublic} onChange={(event) => setProfile({ ...profile, hiringOpen: event.target.checked })} />
          <span className="pf-toggle__copy"><strong>Appear in recruiter search</strong><span>Approved recruiters can find you by college, role and solved counts.</span></span>
        </label>
      </div>
      <fieldset className="pf-fieldset">
        <legend>Hiring details</legend>
        <label className="pf-toggle">
          <input type="checkbox" checked={profile.availableForWork} onChange={(event) => setProfile({ ...profile, availableForWork: event.target.checked })} />
          <span className="pf-toggle__copy"><strong>Available for work</strong></span>
        </label>
        <div className="pf-form__grid">
          <label className="learn-field"><span>Preferred role</span><select value={profile.preferredRole ?? ''} onChange={(event) => setProfile({
            ...profile, preferredRole: recruiterRoles.find((role) => role === event.target.value) ?? null,
          })}><option value="">Select a role</option>{recruiterRoles.map((role) => <option key={role}>{role}</option>)}</select></label>
          <label className="learn-field"><span>Expected graduation year</span><input type="number" min={1900} max={2200} value={profile.expectedGraduation ?? ''}
            onChange={(event) => setProfile({ ...profile, expectedGraduation: event.target.value ? Number(event.target.value) : null })} /></label>
        </div>
        <p className="pf-note">These details appear to approved recruiters when you opt into recruiter search.</p>
      </fieldset>
      <label className="pf-toggle">
        <input type="checkbox" checked={profile.sharePlacement} onChange={(event) => setProfile({ ...profile, sharePlacement: event.target.checked })} />
        <span className="pf-toggle__copy"><strong>Include my progress in university placement reports</strong><span>Your placement team can see your name, solves, streak, and assignment completion.</span></span>
      </label>
      {published && <Link className="learn-link" to={'/practice/p/' + published}>View public profile<ArrowUpRight size={14} aria-hidden="true" /></Link>}
      <div className="pf-actions">
        <Button type="submit" variant="primary" loading={busy}>Save profile</Button>
        {published && <span className="pf-note">Your handle is public at /practice/p/{published}</span>}
      </div>
      {failure && <p className="error" role="alert">{failure}</p>}
      {notice && <p role="status">{notice}</p>}
    </form>

    <aside className="pf-preview" aria-label="Public profile preview">
      <span className="pf-preview__label">Profile preview</span>
      <div className="pf-preview__head">
        <Avatar name={displayHandle} size="lg" tone="accent" />
        <div className="pf-preview__copy">
          <strong>{displayHandle}</strong>
          <span>{profile.availableForWork ? 'Available for work' : 'Practice member'}</span>
        </div>
      </div>
      <p className="pf-preview__bio">{profile.bio || 'Your bio will appear here. A short note about what you are practising helps recruiters and classmates.'}</p>
      <div className="pf-preview__stats">
        <div className="pf-preview__stat"><strong>{overview.solved}</strong><span>solved</span></div>
        <div className="pf-preview__stat"><strong>{overview.xp}</strong><span>XP</span></div>
      </div>
      <div className="pf-preview__block">
        <span className="pf-preview__label">Activity · last {overview.activity.length || 28} days</span>
        <div className="learn-heatmap learn-heatmap--compact" role="img" aria-label={`${overview.activity.filter((cell) => cell.solved > 0).length} active days in the last ${overview.activity.length || 28} days`}>
          {overview.activity.map((cell) => <span key={cell.day} data-level={levelFor(cell.solved)} title={`${cell.day} · ${cell.solved} solved`} />)}
        </div>
        <span className="pf-preview__hint">{overview.streak.current} day streak · best {overview.streak.best}</span>
      </div>
      <div className="pf-preview__block">
        <span className="pf-preview__label">Certificates</span>
        {!certs.data && !certs.error && <span className="pf-preview__hint">Loading certificates…</span>}
        {certs.error && <span className="pf-preview__hint">Certificates are unavailable right now.</span>}
        {certs.data && certs.data.certificates.length === 0 && <span className="pf-preview__hint">No certificates yet. Clear a topic track to earn one.</span>}
        {certs.data && certs.data.certificates.length > 0 && <div className="pf-preview__certs">
          {certs.data.certificates.slice(0, 2).map((cert) => <Link className="pf-preview__cert" key={cert.id} to={'/practice/verify/' + cert.id}>
            <Award size={13} aria-hidden="true" /> <span>{cert.title}</span><ArrowUpRight size={12} aria-hidden="true" />
          </Link>)}
          {certs.data.certificates.length > 2 && <Link className="pf-preview__cert" to="/practice/certifications">+{certs.data.certificates.length - 2} more</Link>}
        </div>}
      </div>
      {profile.preferredRole && <Badge tone="accent" size="sm">{profile.preferredRole}</Badge>}
      <span className="pf-preview__hint">{profile.isPublic ? 'This preview is visible to anyone with the link.' : 'Private until you publish the profile.'}</span>
      <ProfileReport />
      {published && <ProfileProofActions key={published} busy={busy || !profile.isPublic || profile.handle !== published} />}
    </aside>
  </div>;
}

function StudyOverviewSkeleton() {
  return <div className="learn-stack" aria-hidden="true">
    <PulseSkeleton />
    <div className="learn-stats">{[0, 1, 2, 3].map((item) => <div className="cc-stat" key={item}><Skeleton width={80} height={10} /><Skeleton width={52} height={22} /></div>)}</div>
    <div className="learn-dash">
      <div className="learn-stack"><Skeleton width="100%" height={190} radius="md" /><Skeleton width="100%" height={150} radius="md" /></div>
      <div className="learn-stack"><Skeleton width="100%" height={260} radius="md" /></div>
    </div>
  </div>;
}

function StudyOverview({ data }: { data: Overview }) {
  const { user } = useSession();
  const daily = useResource<Daily>('/practice/study/daily');
  const [quizSaving, setQuizSaving] = useState(false);
  const [quizFailure, setQuizFailure] = useState('');

  async function answerQuiz(choice: number | null) {
    if (!daily.data || quizSaving) return;
    setQuizSaving(true);
    setQuizFailure('');
    try { await api.post('/practice/study/daily/quiz', { day: daily.data.day, choice }); daily.reload(); }
    catch (reason) { setQuizFailure(errorMessage(reason, 'Could not save your answer.')); }
    finally { setQuizSaving(false); }
  }

  return <>
    <WeeklyPulse overview={data} />
    <div className="learn-stats" role="group" aria-label="Practice totals">
      <Stat label="Problems solved" value={data.solved} hint={`${data.attempted ?? 0} attempted`} icon={<Target size={15} />} tone="success" />
      <Stat label="Submissions" value={data.attempts} hint="Graded on this account" icon={<Activity size={15} />} tone="accent" />
      <Stat label="XP earned" value={data.xp} hint="Every accepted solve counts" icon={<Award size={15} />} tone="warning" />
      <Stat label="Best streak" value={data.streak.best} hint="Days in a row with a solve" icon={<Flame size={15} />} tone="danger" />
    </div>
    <div className="learn-dash">
      <div className="learn-stack">
        {user?.role === 'STUDENT' && <RoadmapWidget streak={data.streak} />}
        <ChallengeCard data={daily.data} error={daily.error} reload={daily.reload} />
      </div>
      <div className="learn-stack">
        <DailyQuiz data={daily.data} error={daily.error} reload={daily.reload} saving={quizSaving} failure={quizFailure} onAnswer={(choice) => void answerQuiz(choice)} />
      </div>
    </div>
    <TrackCards overview={data} />
    {user?.role === 'STUDENT' && <div className="learn-exams"><ExamProgressSection exams={data.exams} /></div>}
  </>;
}

export default function Study() {
  const { data, error, reload } = useResource<Overview>('/practice/study/overview');
  const [params, setParams] = useSearchParams();
  const active = params.get('tab') ?? 'overview';

  return <main className="learn-page" data-testid="study-page">
    <PageHeader
      title="Your practice"
      subtitle="Track progress, pick up a set problem, or organize what to practise next."
      actions={<>
        {data?.next && <Link className="cc-btn cc-btn--primary" to={slugUrl(data.next)}>Continue practice<ArrowRight size={15} aria-hidden="true" /></Link>}
        <Link className="cc-btn cc-btn--secondary" to="/practice/interviews">Mock interviews</Link>
        <Link className="cc-btn cc-btn--ghost" to="/practice/editions">Editions</Link>
      </>}
    />
    <nav className="learn-tabs" aria-label="Study views" data-testid="study-tabs">
      {[['overview', 'Overview'], ['analytics', 'Analytics'], ['playlists', 'Playlists'], ['leaderboard', 'Leaderboard'], ['profile', 'Profile']].map(([key, title]) =>
        <button key={key} type="button" aria-pressed={active === key} onClick={() => setParams(key === 'overview' ? {} : { tab: key })}>{title}</button>)}
    </nav>

    {active === 'playlists' ? <Playlists />
      : active === 'leaderboard' ? <Leaderboard />
        : active === 'analytics' ? <LearnerAnalytics />
          : error ? <ErrorState title="Your practice could not load" message={error} onRetry={reload} />
            : !data ? <><StudyOverviewSkeleton /><p className="sr-only" role="status">Loading your practice…</p></>
              : active === 'profile' ? <div className="learn-stack">
                <ProfileSettings initial={data.profile} overview={data} onSaved={reload} />
                <div className="learn-dash">
                  <LeetCodeSettings />
                  <WeeklyReviewSettings />
                </div>
              </div>
                : <StudyOverview data={data} />}
  </main>;
}

export function PublicProfile() {
  const { handle } = useParams();
  const profile = useResource<{ handle: string; bio: string; solved: number; xp: number; proofId: string | null;
    certificates: CertificateSummary[]; leetcode: LeetCodeStats | null }>('/practice/study/public-profile/' + handle);
  return <main className="learn-page public-content" data-testid="public-profile">
    <Link className="learn-link" to="/practice">Practice Problems<ArrowRight size={15} aria-hidden="true" /></Link>
    {profile.error
      ? <ErrorState title="This profile is unavailable" message={profile.error} />
      : !profile.data
        ? <><div className="pub-hero" aria-hidden="true"><Skeleton width={72} height={72} radius="full" /><div className="learn-skeleton-lines"><Skeleton width="35%" height={26} /><Skeleton width="60%" height={14} /><Skeleton width="45%" height={14} /></div></div><p className="sr-only" role="status">Loading profile…</p></>
        : <>
          <section className="pub-hero" aria-label="Practice profile">
            <Avatar name={profile.data.handle} size="xl" tone="accent" />
            <div className="pub-hero__copy">
              <h1 className="pub-hero__handle">{profile.data.handle}</h1>
              {profile.data.bio && <p className="pub-hero__bio">{profile.data.bio}</p>}
              <div className="pub-hero__meta">
                <Badge tone="accent">Public practice profile</Badge>
                {profile.data.proofId && <Link className="learn-link" to={'/practice/verify-profile/' + profile.data.proofId}>Check signed profile<ArrowUpRight size={14} aria-hidden="true" /></Link>}
              </div>
            </div>
          </section>
          <div className="pub-stats">
            <div className="pub-stat"><strong>{profile.data.solved}</strong><span>problems solved</span></div>
            <div className="pub-stat"><strong>{profile.data.xp}</strong><span>XP earned</span></div>
            <div className="pub-stat"><strong>{profile.data.certificates.length}</strong><span>certificates</span></div>
          </div>
          {profile.data.leetcode && <section className="learn-card" aria-label="LeetCode history">
            <div className="learn-section-head"><h2>LeetCode history</h2></div>
            <LeetCodeSummary stats={profile.data.leetcode} />
          </section>}
          <section className="learn-card" aria-labelledby="public-certs-title">
            <div className="learn-section-head">
              <div>
                <h2 id="public-certs-title"><Award size={18} aria-hidden="true" /> Certificates</h2>
                <p>Each certificate can be verified independently.</p>
              </div>
            </div>
            {profile.data.certificates.length === 0
              ? <EmptyState title="No certificates yet" description="Topic tracks award a certificate when the solve target is reached." icon={<Award size={20} />} />
              : <div className="pub-cert-list">
                {profile.data.certificates.map((item) => <div className="pub-cert" key={item.id}>
                  <strong>{item.title}</strong>
                  <Link className="learn-link" to={'/practice/verify/' + item.id}>Verify<ArrowUpRight size={14} aria-hidden="true" /></Link>
                </div>)}
              </div>}
          </section>
          <p className="learn-note"><CalendarCheck size={14} aria-hidden="true" /> Profiles show verified practice totals only.</p>
        </>}
  </main>;
}
