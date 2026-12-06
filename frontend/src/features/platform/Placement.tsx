import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActionForm } from './ActionForm';
import { PlacementTeam } from './PlacementTeam';
import { AssignmentCompletion } from './AssignmentCompletion';
import { RecruiterDirectory } from './RecruiterDirectory';
import { ReadinessReport } from './ReadinessReport';
import { OfficerReviews, OfficerVerification } from './OfficerVerification';
import { InstitutionOnboarding, InstitutionReviews } from './InstitutionOnboarding';
import {
  ArrowRight, BookOpen, BriefcaseBusiness, Building2, CalendarClock, CheckCircle2, ChevronRight,
  Circle, ClipboardCheck, GraduationCap, Mail, Send, ShieldCheck, Upload, UserPlus, Users,
} from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { CohortImportResult, CohortImportStatus } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Avatar } from '../../ui/Avatar';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressBar } from '../../ui/Progress';
import { EmptyState } from '../../ui/States';
import { slugUrl, useResource } from './resource';
import './placement.css';

const base = '/practice/placement';
type Access = { college: boolean; admin: boolean; reports: boolean; recruiter: { company: string; status: string } | null };
type Task = { slug: string; title: string; solved?: boolean };
type Cohort = { id: string; name: string; code: string; degree: string; batch: string; archivedAt: string | null;
  _count: { enrollments: number; practiceCohortInvites: number } };
type Assessment = { id: string; title: string; author: boolean; status: string; deadline: string | null; minutes: number; tasks: Task[]; solved: number; total: number };
type Assignment = { id: string; title: string; cohort: string; dueAt: string; problems: Task[] };
const moment = (date: string) => new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const statusTones: Record<string, 'accent' | 'info' | 'success' | 'warning' | 'neutral'> = {
  'In progress': 'accent', Invited: 'info', Submitted: 'success', Expired: 'warning',
};
const statusTone = (status: string) => statusTones[status] ?? 'neutral';

function ProblemPicker({ assignment = false }: { assignment?: boolean }) {
  const catalogue = useResource<{ problems: Task[] }>(base + '/problem-options' + (assignment ? '?purpose=assignment' : ''));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const form = fieldsetRef.current?.closest('form');
    if (!form) return;
    const reset = () => setSelected(new Set());
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, []);
  const query = search.trim().toLowerCase();
  const matches = (item: Task) => item.title.toLowerCase().includes(query) || item.slug.includes(query);
  const shown = catalogue.data?.problems.filter((item) => matches(item) || selected.has(item.slug)) ?? [];
  const hasMatch = shown.some(matches);
  function toggle(slug: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(slug); else next.delete(slug);
      return next;
    });
  }
  return <>
    <label className="place-field">Search problems
      <input type="search" placeholder="Search by title or slug" value={search} onChange={(event) => setSearch(event.target.value)} />
    </label>
    <fieldset className="place-problem-picker" ref={fieldsetRef}>
      <legend>Problems</legend>
      {catalogue.error && <p role="alert" className="error">{catalogue.error}</p>}
      {catalogue.data && !hasMatch && <p className="muted">No matching problems.</p>}
      {shown.map((item) => <div key={item.slug}>
        <label className="check-label"><input type="checkbox" name="problem" value={item.slug}
          checked={selected.has(item.slug)} onChange={(event) => toggle(item.slug, event.target.checked)} />{item.title}</label>
      </div>)}
    </fieldset>
  </>;
}

function AssignmentCard({ item }: { item: Assignment }) {
  const solved = item.problems.filter((problem) => problem.solved).length;
  const done = item.problems.length > 0 && solved === item.problems.length;
  return <article className="place-assignment">
    <div className="place-assignment__head">
      <div>
        <h3>{item.title}</h3>
        <p className="muted">{item.cohort} · due {moment(item.dueAt)}</p>
      </div>
      <Badge tone={done ? 'success' : 'neutral'}>{done ? 'Complete' : `${solved} / ${item.problems.length}`}</Badge>
    </div>
    <ProgressBar value={solved} max={Math.max(item.problems.length, 1)} label={item.title + ' progress'} tone={done ? 'success' : 'accent'} />
    <div className="place-assignment__problems">
      {item.problems.map((task) => <Link className="place-problem-row" key={task.slug} to={slugUrl(task.slug) + '?assignment=' + item.id}>
        {task.solved ? <CheckCircle2 size={15} className="is-done" aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
        <span>{task.title}</span>
        <span className="place-problem-row__state">{task.solved ? 'Solved' : 'Open'}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </Link>)}
    </div>
  </article>;
}

function StudentWork() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const assessment = params.get('assessment');
  const message = params.get('message');
  const assignments = useResource<{ assignments: Assignment[] }>(base + '/assignments');
  const tests = useResource<{ tests: Assessment[] }>(base + '/tests' + (assessment ? '?assessment=' + encodeURIComponent(assessment) : ''));
  const inbox = useResource<{ messages: Array<{ id: string; message: string; createdAt: string; recruiter: { practiceRecruiter: { company: string } } }> }>(
    base + '/interest' + (message ? '?message=' + encodeURIComponent(message) : ''),
  );
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const counting = tests.data?.tests.some(item => !item.author && item.status === 'In progress') ?? false;
  useEffect(() => {
    if (!counting) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [counting]);
  useEffect(() => {
    if (hash === '#skills-tests' || hash === '#recruiter-messages') document.getElementById(hash.slice(1))?.focus();
  }, [hash]);
  const receivedTests = tests.data?.tests.filter((item) => !item.author);
  const assignmentCount = assignments.data?.assignments.length ?? 0;
  const activeTestCount = receivedTests?.filter((item) => item.status === 'Invited'
    || (item.status === 'In progress' && item.deadline !== null && Date.parse(item.deadline) > now)).length ?? 0;

  async function status(id: string, action: 'start' | 'finish') {
    setError('');
    try { await api.post(base + '/tests/' + id + '/' + action); tests.reload(); }
    catch (reason) { setError(errorMessage(reason, 'Could not update the skills test.')); }
  }
  return <div className="place-student">
    <div className="place-student__main">
      <section className="place-card" aria-labelledby="place-assignments-title">
        <div className="place-card__head">
          <div><h2 id="place-assignments-title"><BookOpen size={18} aria-hidden="true" /> Class assignments</h2>
            <p>Problems your class needs to finish, with completion.</p></div>
          <Badge tone="neutral">{assignmentCount} {assignmentCount === 1 ? 'assignment' : 'assignments'}</Badge>
        </div>
        {assignments.error && <p className="error" role="alert">{assignments.error}</p>}
        {!assignments.data && !assignments.error && <p role="status">Loading assignments…</p>}
        {assignments.data?.assignments.length === 0 && <EmptyState icon={<BookOpen size={20} />} title="No class assignments"
          description="Assignments set for your cohort will appear here with their due date." />}
        <div className="place-assignments">{assignments.data?.assignments.map((item) => <AssignmentCard key={item.id} item={item} />)}</div>
      </section>

      <section className="place-card" id="recruiter-messages" tabIndex={-1} aria-labelledby="place-messages-title">
        <div className="place-card__head">
          <div><h2 id="place-messages-title"><Mail size={18} aria-hidden="true" /> Recruiter messages</h2>
            <p>Direct messages from approved recruiters.</p></div>
          {message && <Link className="place-link" to="/practice/placement?view=student#recruiter-messages">View all messages <ArrowRight size={14} aria-hidden="true" /></Link>}
        </div>
        {inbox.error && <p className="error" role="alert">{inbox.error}</p>}
        {inbox.data?.messages.length === 0 && <p className="muted">{message ? 'This recruiter message is unavailable.' : 'No messages yet.'}</p>}
        <div className="place-messages">{inbox.data?.messages.map((item) => <article className="place-message" key={item.id}>
          <Avatar name={item.recruiter.practiceRecruiter?.company ?? 'Recruiter'} size="sm" tone="violet" />
          <div><strong>{item.recruiter.practiceRecruiter?.company}</strong>
            <p>{item.message}</p>
            <time className="muted" dateTime={item.createdAt}>{moment(item.createdAt)}</time></div>
        </article>)}</div>
      </section>
    </div>

    <aside className="place-student__side">
      <section className="place-card place-tests" id="skills-tests" tabIndex={-1} aria-labelledby="place-tests-title">
        <div className="place-card__head">
          <div><h2 id="place-tests-title"><BriefcaseBusiness size={18} aria-hidden="true" /> Skills tests</h2>
            <p>Timed tasks sent by recruiters.</p></div>
          <Badge tone={activeTestCount ? 'accent' : 'neutral'}>{activeTestCount} active</Badge>
        </div>
        {(error || tests.error) && <p className="error" role="alert">{error || tests.error}</p>}
        {!tests.data && !tests.error && <p role="status">Loading skills tests…</p>}
        {assessment && <Link className="place-link" to="/practice/placement?view=student#skills-tests">View all skills tests <ArrowRight size={14} aria-hidden="true" /></Link>}
        {receivedTests?.length === 0 && <EmptyState icon={<BriefcaseBusiness size={20} />} title="No skills tests"
          description={assessment ? 'This skills test is unavailable.' : 'Skills tests from approved recruiters will appear here.'} />}
        {receivedTests?.map((item) => {
          const left = item.deadline ? Math.max(0, Math.ceil((new Date(item.deadline).getTime() - now) / 1_000)) : 0;
          const active = item.status === 'In progress' && left > 0;
          const expired = item.status === 'In progress' && !left;
          return <article className="place-test" key={item.id}>
            <div className="place-test__head">
              <div><strong>{item.title}</strong><p className="muted">{item.minutes} minutes · {item.solved}/{item.total} solved</p></div>
              <Badge tone={expired ? 'warning' : statusTone(item.status)} dot={active}>{expired ? 'Expired' : item.status}</Badge>
            </div>
            {item.status === 'Invited' && <Button variant="primary" size="sm" aria-label={'Start ' + item.title} onClick={() => {
              if (confirm('Start your ' + item.minutes + '-minute skills test now?')) void status(item.id, 'start');
            }}>Start {item.minutes}-minute test</Button>}
            {active && <>
              <div className="place-test__timer" data-low={left < 300} role="timer" aria-label="Skills test time remaining">
                <CalendarClock size={15} aria-hidden="true" /><span>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span><small>remaining</small>
              </div>
              <ProgressBar value={item.solved} max={Math.max(item.total, 1)} label={item.title + ' progress'} />
              <div className="place-test__tasks">{item.tasks.map((task) => <Link key={task.slug} className="place-problem-row" to={slugUrl(task.slug) + '?assessment=' + item.id}>
                {task.solved ? <CheckCircle2 size={14} className="is-done" aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                <span>{task.title}</span><ChevronRight size={13} aria-hidden="true" />
              </Link>)}</div>
              <Button size="sm" aria-label={'Finish ' + item.title} onClick={() => { if (confirm('Submit your completed skills test?')) void status(item.id, 'finish'); }}>Finish test</Button>
            </>}
          </article>;
        })}
      </section>
      <div className="place-tip"><ShieldCheck size={16} aria-hidden="true" /><p>Placement data is separate from practice progress. Recruiters only see what you choose to share.</p></div>
    </aside>
  </div>;
}

function College() {
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState('');
  const [creating, setCreating] = useState(false);
  const cohorts = useResource<{ cohorts: Cohort[] }>(base + '/cohorts?status=' + status + '&q=' + encodeURIComponent(search));
  return <div className="place-college">
    <section className="place-card place-cohort-list" aria-labelledby="place-cohorts-title">
      <div className="place-card__head">
        <div><h2 id="place-cohorts-title"><GraduationCap size={18} aria-hidden="true" /> Your cohorts</h2>
          <p>Classes your placement team manages.</p></div>
        <Button size="sm" onClick={() => { setStatus('active'); setCreating((value) => !value); }}>{creating ? 'Close' : 'New cohort'}</Button>
      </div>
      <nav className="place-segment" aria-label="Cohort status">
        <button type="button" aria-pressed={status === 'active'} onClick={() => { setStatus('active'); setSelection(''); }}>Active</button>
        <button type="button" aria-pressed={status === 'archived'} onClick={() => { setStatus('archived'); setSelection(''); }}>Archived</button>
      </nav>
      <label className="place-search"><Users size={15} aria-hidden="true" /><span className="sr-only">Find a cohort</span>
        <input aria-label="Find a cohort" placeholder="Search by name" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      {cohorts.error && <p className="error" role="alert">{cohorts.error}</p>}
      {!cohorts.data && !cohorts.error && <p role="status">Loading cohorts…</p>}
      {cohorts.data?.cohorts.length === 0 && <p className="muted">No {status} cohorts found.</p>}
      <div className="place-cohort-list__rows">{cohorts.data?.cohorts.map((item) => <button className="place-cohort-row" aria-pressed={selection === item.id} key={item.id} onClick={() => setSelection(item.id)}>
        <span className="place-cohort-row__copy"><strong>{item.name}</strong>
          <span className="muted">{item._count.enrollments} {item._count.enrollments === 1 ? 'student' : 'students'}{item._count.practiceCohortInvites ? ' · ' + item._count.practiceCohortInvites + ' pending' : ''}</span></span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>)}</div>
    </section>
    <div className="place-college__main">
      {creating && <ActionForm action={async (form) => {
        const { data } = await api.post<{ id: string }>(base + '/cohorts', Object.fromEntries(form));
        setSelection(data.id);
      }} onDone={() => { cohorts.reload(); setCreating(false); }} submit="Create cohort">
        <h2>Create cohort</h2><CohortFields />
      </ActionForm>}
      {selection ? <CohortDetail id={selection} key={selection} onChange={cohorts.reload} /> : <EmptyState icon={<Building2 size={22} />}
        title="Choose a cohort" description="Select a cohort to see its roster, pending invitations and assignment completion. Or create a new cohort." />}
    </div>
  </div>;
}

function CohortFields({ cohort }: { cohort?: Pick<Cohort, 'name' | 'code' | 'batch' | 'degree'> }) {
  return <>
    <label className="place-field">Name<input name="name" required minLength={3} maxLength={100} defaultValue={cohort?.name} /></label>
    <div className="place-form-grid">
      <label className="place-field">Cohort code<input name="code" required minLength={2} maxLength={50} defaultValue={cohort?.code} /></label>
      <label className="place-field">Batch<input name="batch" required minLength={2} maxLength={20} defaultValue={cohort?.batch} /></label>
    </div>
    <label className="place-field">Degree<input name="degree" required minLength={2} maxLength={100} defaultValue={cohort?.degree} /></label>
  </>;
}

const rosterLabels: Record<CohortImportStatus, string> = {
  enrolled: 'Enrolled', invited: 'Invited', 'already-member': 'Already enrolled', 'already-invited': 'Already invited',
  duplicate: 'Duplicate row', 'invalid-email': 'Invalid email', unavailable: 'Unavailable for this university', capacity: 'Cohort full',
};
const rosterTone: Record<CohortImportStatus, 'success' | 'info' | 'neutral' | 'danger' | 'warning'> = {
  enrolled: 'success', invited: 'info', 'already-member': 'neutral', 'already-invited': 'neutral',
  duplicate: 'warning', 'invalid-email': 'danger', unavailable: 'warning', capacity: 'danger',
};

function RosterReport({ result }: { result: CohortImportResult }) {
  const [page, setPage] = useState(0);
  const size = 25;
  const visible = result.rows.slice(page * size, (page + 1) * size);
  return <div className="place-report">
    <div className="place-report__summary">
      <span><strong>{result.summary.enrolled}</strong> enrolled</span>
      <span><strong>{result.summary.invited}</strong> invited</span>
      <span><strong>{result.rows.length}</strong> rows checked</span>
    </div>
    <ul aria-label="Roster import results" className="place-report__rows">
      {visible.map((row) => <li key={row.row}>
        <span className="place-report__row">Row {row.row}</span><span className="place-report__email">{row.email || 'Missing address'}</span>
        <Badge tone={rosterTone[row.status]} size="sm">{rosterLabels[row.status]}</Badge>
      </li>)}
    </ul>
    {result.rows.length > size && <div className="place-pager">
      <Button size="sm" onClick={() => setPage(page - 1)} disabled={page === 0}>Previous rows</Button>
      <span className="muted">Rows {page * size + 1}–{Math.min((page + 1) * size, result.rows.length)} of {result.rows.length}</span>
      <Button size="sm" onClick={() => setPage(page + 1)} disabled={(page + 1) * size >= result.rows.length}>Next rows</Button>
    </div>}
  </div>;
}

function CohortDetail({ id, onChange }: { id: string; onChange(): void }) {
  const path = base + '/cohorts/' + id;
  const cohort = useResource<{ cohort: Omit<Cohort, '_count'>; roster: Array<{ id: string; name: string; email: string; solved: number }>;
    canViewRoadmap: boolean;
    invites: Array<{ email: string; createdAt: string }>;
    assignments: Array<{ id: string; title: string; dueAt: string; total: number; completed: number; totalStudents: number; archived: boolean }> }>(path);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [reminderStatus, setReminderStatus] = useState('');
  const [assignmentHistory, setAssignmentHistory] = useState(false);
  const [assignmentDetail, setAssignmentDetail] = useState('');
  const [report, setReport] = useState<CohortImportResult>();
  const [reportVersion, setReportVersion] = useState(0);

  function reload() { cohort.reload(); onChange(); }
  function showReport(data: CohortImportResult) {
    setReport(data);
    setReportVersion((version) => version + 1);
  }
  async function mutate(action: () => Promise<unknown>) {
    setBusy(true);
    setFailure('');
    try { await action(); reload(); }
    catch (error) { setFailure(errorMessage(error, 'Could not update the cohort.')); }
    finally { setBusy(false); }
  }

  if (cohort.error) return <p className="error" role="alert">{cohort.error}</p>;
  if (!cohort.data) return <p role="status">Loading cohort…</p>;
  const { cohort: details, canViewRoadmap, invites, roster, assignments } = cohort.data;
  const archived = Boolean(details.archivedAt);
  const shownAssignments = assignments.filter((item) => item.archived === assignmentHistory);
  const activeAssignments = assignments.filter((item) => !item.archived).length;
  return <div className="place-cohort-detail">
    <section className="place-card">
      <div className="place-cohort-detail__head">
        <div><span className="eyebrow">Cohort</span><h2>{details.name}</h2>
          <p className="muted">{details.code} · {details.degree} · {details.batch}</p></div>
        <div className="place-inline">
          {archived ? <Badge tone="neutral">Archived</Badge> : <>
            <Button size="sm" onClick={() => setEditing((value) => !value)}>{editing ? 'Cancel edit' : 'Edit cohort'}</Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => {
              if (window.confirm('Archive this Practice cohort? The roster and reports will be read-only.')) void mutate(() => api.post(path + '/archive'));
            }}>Archive</Button>
          </>}
        </div>
      </div>
      {failure && <p className="error" role="alert">{failure}</p>}
      <div className="place-stat-strip" role="status">
        <div><span>Students</span><strong>{roster.length}</strong></div>
        <div><span>Pending invites</span><strong>{invites.length}</strong></div>
        <div><span>Active assignments</span><strong>{activeAssignments}</strong></div>
        <div><span>Roadmap</span>{canViewRoadmap ? <Link className="place-link" to={'/practice/roadmap/classes/' + id}>View progress <ArrowRight size={13} aria-hidden="true" /></Link> : <span className="muted">Teacher only</span>}</div>
      </div>
    </section>

    {editing && <ActionForm submit="Save cohort" onDone={reload} action={async (form) => {
      await api.patch(path, Object.fromEntries(form)); setEditing(false);
    }}><h2>Edit cohort</h2><CohortFields cohort={details} /></ActionForm>}

    <div className="place-grid-2">
      <section className="place-card">
        <div className="place-card__head"><div><span className="eyebrow">Roster</span><h2><Users size={18} aria-hidden="true" /> Enrolled students</h2><p>Verified students enrolled in this cohort.</p></div>
          <Badge tone="neutral">{roster.length} enrolled</Badge></div>
        {!roster.length && <p className="muted">No students are enrolled.</p>}
        {roster.length > 0 && <div className="cc-table-wrap place-roster"><table className="cc-table">
          <caption className="sr-only">Cohort roster</caption>
          <thead><tr><th scope="col">Student</th><th scope="col">Solved</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{roster.map((student) => <tr key={student.id}>
            <th scope="row"><span className="place-person"><Avatar name={student.name} size="sm" tone="accent" /><span><strong>{student.name}</strong><small className="muted">{student.email}</small></span></span></th>
            <td><span className="place-mono">{student.solved}</span></td>
            <td className="place-cell-right">{!archived && <Button size="sm" variant="ghost" disabled={busy} aria-label={'Remove ' + student.name + ' from the cohort'} onClick={() => {
              if (window.confirm('Remove ' + student.name + ' from this cohort?')) void mutate(() => api.delete(path + '/students/' + student.id));
            }}>Remove</Button>}</td>
          </tr>)}</tbody>
        </table></div>}
        {invites.length > 0 && <div className="place-invites">
          <h3>Pending invitations</h3>
          <p className="muted">Reserved seats activate when verified students from this university open Class assignments.</p>
          {invites.map((invite) => <div className="place-invite-row" key={invite.email}>
            <span>{invite.email}</span>
            {!archived && <Button size="sm" variant="ghost" disabled={busy} aria-label={'Revoke invitation for ' + invite.email} onClick={() => {
              void mutate(() => api.post(path + '/invites/revoke', { email: invite.email }));
            }}>Revoke</Button>}
          </div>)}
        </div>}
      </section>

      <section className="place-card">
        <div className="place-card__head"><div><h2><ClipboardCheck size={18} aria-hidden="true" /> Assignment completion</h2><p>Track who has finished each set.</p></div></div>
        <nav className="place-segment print-hide" aria-label="Assignment status">
          <button type="button" aria-pressed={!assignmentHistory} onClick={() => { setAssignmentHistory(false); setAssignmentDetail(''); }}>Active</button>
          <button type="button" aria-pressed={assignmentHistory} onClick={() => { setAssignmentHistory(true); setAssignmentDetail(''); }}>Archived</button>
        </nav>
        {!shownAssignments.length && <p className="muted">No {assignmentHistory ? 'archived' : 'active'} assignments.</p>}
        {shownAssignments.map((item) => {
          const detailPath = path + '/assignments/' + item.id;
          const percent = item.totalStudents ? Math.round(100 * item.completed / item.totalStudents) : 0;
          return <article className="place-assignment place-assignment--compact" key={item.id}>
            <div className="place-assignment__head">
              <div><strong>{item.title}</strong><p className="muted">{item.total} {item.total === 1 ? 'problem' : 'problems'} · due {moment(item.dueAt)}</p></div>
              <span className="place-mono">{item.completed}/{item.totalStudents}</span>
            </div>
            <div className="place-assignment__bar"><span style={{ width: percent + '%' }} /></div>
            <div className="place-inline">
              <Button size="sm" className="print-hide" aria-expanded={assignmentDetail === item.id} aria-label={'View completion for ' + item.title}
                onClick={() => setAssignmentDetail((active) => active === item.id ? '' : item.id)}>View completion</Button>
              {!archived && !item.archived && Date.parse(item.dueAt) > Date.now() && <Button size="sm" variant="ghost" className="print-hide" disabled={busy} aria-label={'Send reminder for ' + item.title} onClick={() => {
                if (!window.confirm('Remind students who have yet to finish this assignment?')) return;
                setReminderStatus('');
                void mutate(async () => {
                  const { data } = await api.post<{ remindedCount: number }>(detailPath + '/remind');
                  setReminderStatus(data.remindedCount === 0 ? 'No students need a reminder.' :
                    'Reminder sent to ' + data.remindedCount + (data.remindedCount === 1 ? ' student.' : ' students.'));
                });
              }}>Send reminder</Button>}
              {!archived && !item.archived && <Button size="sm" variant="ghost" className="print-hide" disabled={busy} aria-label={'Archive ' + item.title} onClick={() => {
                if (!window.confirm('Archive this assignment and close its scoring window?')) return;
                setReminderStatus('');
                void mutate(async () => {
                  await api.post(detailPath + '/archive');
                  setAssignmentHistory(true);
                  setAssignmentDetail(item.id);
                });
              }}>Archive</Button>}
            </div>
            {assignmentDetail === item.id && <AssignmentCompletion key={item.id + ':' + item.archived} path={detailPath} />}
          </article>;
        })}
        {reminderStatus && <p role="status" className="place-status">{reminderStatus}</p>}
        <Button size="sm" variant="ghost" className="print-hide" onClick={() => window.print()}>Print cohort report</Button>
      </section>
    </div>

    {!archived && <div className="place-forms">
      <ActionForm submit="Add student" onDone={reload} action={async (form) => {
        const { data } = await api.post<CohortImportResult>(path + '/students', { email: form.get('email') });
        showReport(data);
      }}>
        <h2><UserPlus size={18} aria-hidden="true" /> Add a student</h2>
        <label className="place-field">Student email<input name="email" required type="email" maxLength={254} /></label>
      </ActionForm>
      <ActionForm submit="Import roster" onDone={reload} action={async (form) => {
        const file = form.get('roster');
        const addresses = String(form.get('emails') ?? '').split(/[\n,;]+/)
          .map((value) => value.trim().replace(/^"|"$/g, '')).filter((value) => value && value.toLowerCase() !== 'email');
        const pasted = 'email\n' + addresses.map((value) => '"' + value.replace(/"/g, '""') + '"').join('\n');
        const csv = file instanceof File && file.size ? await file.text() : pasted;
        const { data } = await api.post<CohortImportResult>(path + '/import', csv, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        showReport(data);
      }}>
        <h2><Upload size={18} aria-hidden="true" /> Import students</h2>
        <label className="place-field">Roster CSV<input name="roster" type="file" accept=".csv,text/csv" /></label>
        <p className="muted">Include an email column. Up to 2 MB and 10,000 rows.</p>
        <label className="place-field">Or paste email addresses<textarea name="emails" rows={3} placeholder="One email per line" /></label>
      </ActionForm>
      <ActionForm submit="Assign problems" onDone={cohort.reload} action={async (form) => {
        await api.post(path + '/assignments', { title: form.get('title'), dueAt: new Date(String(form.get('due'))).toISOString(), problemSlugs: form.getAll('problem') });
      }}>
        <h2><CalendarClock size={18} aria-hidden="true" /> New assignment</h2>
        <label className="place-field">Title<input name="title" required minLength={3} maxLength={100} /></label>
        <label className="place-field">Due date<input name="due" type="datetime-local" required /></label>
        <ProblemPicker assignment />
      </ActionForm>
    </div>}
    {report && <section className="place-card"><H2WithIcon icon={<Upload size={18} aria-hidden="true" />} title="Roster results" /><RosterReport key={reportVersion} result={report} /></section>}
  </div>;
}

function H2WithIcon({ icon, title }: { icon: ReactNode; title: string }) {
  return <div className="place-card__head"><h2>{icon}{title}</h2></div>;
}

function RecruiterDesk({ account, reload }: { account: Access['recruiter']; reload(): void }) {
  if (!account) return <ActionForm submit="Request recruiter access" onDone={reload} action={async (form) => { await api.post(base + '/recruiters', { company: form.get('company') }); }}>
    <h2>Recruiter application</h2>
    <label className="place-field">Company<input name="company" required minLength={3} maxLength={100} /></label>
  </ActionForm>;
  if (account.status !== 'APPROVED') return <section className="place-card place-empty-recruiter"><h2>{account.company}</h2><p className="muted">Application {account.status.toLowerCase()}.</p></section>;
  return <RecruiterSearch />;
}

function RecruiterSearch() {
  const assessments = useResource<{ tests: Assessment[] }>(base + '/tests');
  const sent = useResource<{ messages: Array<{ id: string; candidateHandle: string | null; message: string; createdAt: string }> }>(base + '/interests/sent');
  const [candidate, setCandidate] = useState('');
  const pendingInvite = useRef<{ details: string; key: string }>(null);
  return <div className="place-recruiter">
    <div className="place-grid-2">
      <RecruiterDirectory select={setCandidate} />
      <section className="place-card">
        <div className="place-card__head"><div><h2><ClipboardCheck size={18} aria-hidden="true" /> Assigned tests</h2><p>Skills tests you sent to candidates.</p></div></div>
        {assessments.error && <p className="error" role="alert">{assessments.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={assessments.reload}>Retry tests</button></p>}
        {!assessments.data && !assessments.error && <p role="status">Loading assigned tests...</p>}
        {assessments.data && !assessments.data.tests.some(item => item.author) && <p className="muted">No tests assigned yet.</p>}
        <div className="place-test-list">{assessments.data?.tests.filter((item) => item.author).map((item) => <div className="place-test-row" key={item.id}>
          <div><strong>{item.title}</strong><p className="muted">{item.solved}/{item.total} solved</p></div>
          <Badge tone={statusTone(item.status)}>{item.status}</Badge>
        </div>)}</div>
      </section>
    </div>
    {candidate && <div className="place-grid-2">
      <ActionForm submit="Send in-app message" onDone={sent.reload} action={async (form) => { await api.post(base + '/interest', { handle: candidate, message: form.get('message') }); }}>
        <h2><Mail size={18} aria-hidden="true" /> Contact {candidate}</h2>
        <label className="place-field">Message<textarea name="message" required maxLength={1500} /></label>
      </ActionForm>
      <ActionForm key={'test:' + candidate} submit="Invite to skills test" onDone={assessments.reload} action={async (form) => {
        const invite = { handle: candidate, title: form.get('title'), minutes: Number(form.get('minutes')), problemSlugs: form.getAll('problem') };
        const details = JSON.stringify(invite);
        if (pendingInvite.current?.details !== details) pendingInvite.current = { details, key: crypto.randomUUID() };
        await api.post(base + '/tests', { ...invite, requestKey: pendingInvite.current.key });
        pendingInvite.current = null;
      }}>
        <h2><ClipboardCheck size={18} aria-hidden="true" /> Assess {candidate}</h2>
        <label className="place-field">Title<input name="title" required minLength={3} maxLength={100} /></label>
        <label className="place-field">Minutes<input name="minutes" type="number" min={5} max={180} required defaultValue={45} /></label>
        <ProblemPicker />
      </ActionForm>
    </div>}
    <section className="place-card">
      <div className="place-card__head"><div><h2><Send size={18} aria-hidden="true" /> Sent messages</h2><p>Your outbound recruiter messages.</p></div></div>
      {sent.error && <p className="error" role="alert">{sent.error}</p>}
      {sent.data?.messages.length === 0 && <p className="muted">You haven’t sent any messages yet.</p>}
      <div className="place-messages">{sent.data?.messages.map((item) => <article className="place-message" key={item.id}>
        <Avatar name={item.candidateHandle ?? 'Candidate'} size="sm" tone="accent" />
        <div><strong>{item.candidateHandle ? '@' + item.candidateHandle : 'Candidate'}</strong>
          <p>{item.message}</p><time className="muted" dateTime={item.createdAt}>{moment(item.createdAt)}</time></div>
      </article>)}</div>
    </section>
  </div>;
}

function Reviews() {
  const data = useResource<{ applications: Array<{ userId: string; company: string; workEmail: string }> }>(base + '/admin/recruiters');
  const [error, setError] = useState('');
  async function review(id: string, status: 'APPROVED' | 'REJECTED') {
    try { await api.patch(base + '/admin/recruiters/' + id, { status }); data.reload(); }
    catch (reason) { setError(errorMessage(reason, 'Could not review this application.')); }
  }
  return <section className="place-card">
    <div className="place-card__head"><div><h2><ShieldCheck size={18} aria-hidden="true" /> Recruiter applications</h2><p>Approve or reject recruiter access requests.</p></div></div>
    {(error || data.error) && <p role="alert">{error || data.error}</p>}
    {data.data?.applications.length === 0 && <p className="muted">Nothing awaiting review.</p>}
    <div className="place-review-list">{data.data?.applications.map((item) => <div className="place-review" key={item.userId}>
      <div><strong>{item.company}</strong><p className="muted">{item.workEmail}</p></div>
      <div className="place-inline"><Button size="sm" variant="primary" aria-label={'Approve ' + item.company} onClick={() => void review(item.userId, 'APPROVED')}>Approve</Button>
        <Button size="sm" variant="danger" aria-label={'Reject ' + item.company} onClick={() => void review(item.userId, 'REJECTED')}>Reject</Button></div>
    </div>)}</div>
  </section>;
}

export default function Placement() {
  const access = useResource<Access>(base + '/me');
  const [params, setParams] = useSearchParams();
  const tab = params.get('view') ?? 'student';
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    tabs.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab, access.data]);
  const views: Array<[string, string, typeof BookOpen]> = [['student', 'My assignments and tests', BookOpen], ['recruiter', 'Recruiter', BriefcaseBusiness],
    ...(access.data && !access.data.admin ? [['institution', 'Institution', Building2] as [string, string, typeof BookOpen]] : []),
    ...(access.data?.college ? [['college', 'College', GraduationCap] as [string, string, typeof BookOpen], ['team', 'Placement team', Users] as [string, string, typeof BookOpen], ['verification', 'Officer verification', ShieldCheck] as [string, string, typeof BookOpen]] : []),
    ...(access.data?.admin ? [['review', 'Review applications', ShieldCheck] as [string, string, typeof BookOpen], ['team', 'Placement teams', Users] as [string, string, typeof BookOpen], ['officer-reviews', 'Officer reviews', ShieldCheck] as [string, string, typeof BookOpen], ['institution-reviews', 'Institution reviews', Building2] as [string, string, typeof BookOpen]] : []),
    ...(access.data?.reports ? [['reports', 'Readiness reports', ClipboardCheck] as [string, string, typeof BookOpen]] : [])];
  const uniqueViews = views.filter((view, index) => views.findIndex((candidate) => candidate[0] === view[0]) === index);
  return <main className="place-page">
    <PageHeader
      title="Placement"
      subtitle="Class assignments, recruiter skills tests and cohort readiness in one workspace."
      meta={<>
        {access.data?.college && <Badge tone="accent">Placement team</Badge>}
        {access.data?.admin && <Badge tone="warning">Administrator</Badge>}
        {access.data?.recruiter && <Badge tone="violet">Recruiter · {access.data.recruiter.company}</Badge>}
      </>}
      data-testid="placement-header"
    />
    <nav className="place-tabs" aria-label="Placement views" ref={tabs}>
      {uniqueViews.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setParams({ view: id })}>
        <Icon size={15} aria-hidden="true" /><span>{label}</span>
      </button>)}
    </nav>
    {access.error && <p role="alert" className="error">{access.error}</p>}
    {tab === 'student' ? <StudentWork /> : !access.data ? (access.error ? null : <p role="status">Loading access…</p>) : (
      tab === 'college' && access.data.college ? <College /> : tab === 'review' && access.data.admin ? <Reviews /> :
      tab === 'institution' && !access.data.admin ? <InstitutionOnboarding /> :
      tab === 'institution-reviews' && access.data.admin ? <InstitutionReviews /> :
      tab === 'verification' && !access.data.admin ? <OfficerVerification /> :
      tab === 'officer-reviews' && access.data.admin ? <OfficerReviews /> :
      tab === 'reports' && access.data.reports ? <ReadinessReport admin={access.data.admin} /> :
      tab === 'team' && (access.data.college || access.data.admin) ? <PlacementTeam admin={access.data.admin} /> :
      tab === 'recruiter' ? <RecruiterDesk account={access.data.recruiter} reload={access.reload} /> : <p className="muted">This view is unavailable to your account.</p>)}
  </main>;
}
