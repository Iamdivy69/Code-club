import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, ClipboardCheck, GraduationCap, Map as MapIcon, Plus, UsersRound } from 'lucide-react';
import type { ExamSummary } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { useResource } from '../platform/resource';
import { dateLabel, ExamStatus } from '../exams/common';
import { Badge, RoleBadge } from '../../ui/Badge';
import { PageHeader } from '../../ui/PageHeader';
import { Stat } from '../../ui/Stat';
import { EmptyState, ErrorState } from '../../ui/States';
import './teacher-classes.css';

type Cohort = {
  id: string;
  name: string;
  code: string;
  degree: string;
  batch: string;
  archivedAt: string | null;
  _count?: { enrollments: number; practiceCohortInvites: number };
};

type StaffExam = ExamSummary & { canManage?: boolean };

const classReport = (id: string) => '/practice/roadmap/classes/' + encodeURIComponent(id);
const examPage = (exam: StaffExam) => {
  const root = '/practice/exams/staff/' + exam.id;
  return exam.status === 'ENDED' || exam.status === 'RESULTS_RELEASED' ? root + '/results' : root;
};

/** Teacher home: the classes they teach, their roadmap reports and their exams. */
export default function TeacherClasses() {
  const { user } = useSession();
  const cohorts = useResource<{ cohorts: Cohort[] }>('/practice/placement/cohorts?status=active');
  const exams = useResource<{ exams: StaffExam[] }>('/practice/exams/staff');
  const classes = cohorts.data?.cohorts ?? [];
  const students = classes.reduce((total, cohort) => total + (cohort._count?.enrollments ?? 0), 0);
  const examRows = exams.data?.exams ?? [];
  const live = examRows.filter((exam) => exam.status === 'LIVE').length;

  return <main className="learn-page teacher-classes" data-testid="teacher-classes">
    <PageHeader
      title="My classes"
      subtitle="The classes you teach, their roadmap reports and the exams you run."
      meta={<><RoleBadge role="TEACHER" /><span className="muted">{user?.name}</span></>}
      actions={<>
        <Link className="cc-btn cc-btn--secondary" to="/practice/exams"><ClipboardCheck size={16} aria-hidden="true" /><span className="cc-btn__label">Exams</span></Link>
        <Link className="cc-btn cc-btn--primary" to="/practice/exams/staff/new"><Plus size={16} aria-hidden="true" /><span className="cc-btn__label">New exam</span></Link>
      </>}
      data-testid="teacher-classes-header"
    />

    <div className="learn-stats" role="group" aria-label="Teaching totals">
      <Stat label="Classes" value={classes.length} hint="Assigned to you" icon={<GraduationCap size={15} />} tone="accent" />
      <Stat label="Students" value={students} hint="Across your classes" icon={<UsersRound size={15} />} />
      <Stat label="Exams" value={examRows.length} hint="Owned or class exams" icon={<ClipboardCheck size={15} />} tone="success" />
      <Stat label="Live now" value={live} hint="Running exams" icon={<CalendarDays size={15} />} tone={live ? 'accent' : 'neutral'} />
    </div>

    <div className="learn-dash">
      <section className="learn-card" aria-labelledby="teacher-classes-title">
        <div className="learn-section-head">
          <div>
            <h2 id="teacher-classes-title"><GraduationCap size={18} aria-hidden="true" /> Your classes</h2>
            <p>Open a class to see solved-by-chapter progress for every student.</p>
          </div>
          <Badge tone="neutral">{classes.length} {classes.length === 1 ? 'class' : 'classes'}</Badge>
        </div>
        {cohorts.error && <ErrorState title="Classes could not load" message={cohorts.error} onRetry={cohorts.reload} />}
        {!cohorts.data && !cohorts.error && <div className="teacher-classes__skeleton" role="status">
          {[0, 1, 2].map((row) => <span key={row} className="cc-skeleton" />)}
          <span className="sr-only">Loading your classes…</span>
        </div>}
        {cohorts.data && classes.length === 0 && <EmptyState
          icon={<GraduationCap size={22} />}
          title="No classes assigned yet"
          description="Your university admin assigns you as the class teacher. When that happens, the class and its roadmap report appear here."
          action={<Link className="cc-btn cc-btn--secondary" to="/practice/exams">Open exams</Link>}
          data-testid="teacher-classes-empty"
        />}
        {classes.length > 0 && <ul className="teacher-classes__list">
          {classes.map((cohort) => <li className="teacher-class" key={cohort.id}>
            <span className="teacher-class__mark" aria-hidden="true"><GraduationCap size={17} /></span>
            <span className="teacher-class__main">
              <strong>{cohort.name}</strong>
              <span className="muted">{cohort.code} · {cohort.degree} · {cohort.batch}</span>
            </span>
            <span className="teacher-class__count">{cohort._count?.enrollments ?? 0} students</span>
            <Link className="learn-link" to={classReport(cohort.id)}>
              <MapIcon size={14} aria-hidden="true" /> Roadmap report <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </li>)}
        </ul>}
      </section>

      <section className="learn-card" aria-labelledby="teacher-exams-title">
        <div className="learn-section-head">
          <div>
            <h2 id="teacher-exams-title"><ClipboardCheck size={18} aria-hidden="true" /> Your exams</h2>
            <p>Build drafts, watch live attempts and review released results.</p>
          </div>
          <Link className="learn-link" to="/practice/exams">All exams <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        {exams.error && <ErrorState title="Exams could not load" message={exams.error} onRetry={exams.reload} />}
        {!exams.data && !exams.error && <div className="teacher-classes__skeleton" role="status">
          {[0, 1, 2].map((row) => <span key={row} className="cc-skeleton" />)}
          <span className="sr-only">Loading your exams…</span>
        </div>}
        {exams.data && examRows.length === 0 && <EmptyState
          icon={<ClipboardCheck size={22} />}
          title="No exams yet"
          description="Create a draft for one of your classes. It stays a draft until you schedule it."
          action={<Link className="cc-btn cc-btn--primary" to="/practice/exams/staff/new">Create your first exam</Link>}
          data-testid="teacher-exams-empty"
        />}
        {examRows.length > 0 && <ul className="teacher-exams__list">
          {examRows.slice(0, 8).map((exam) => <li key={exam.id}>
            <Link className="teacher-exam" to={examPage(exam)}>
              <span className="teacher-exam__main">
                <strong>{exam.title}</strong>
                <span className="muted">{dateLabel(exam.startsAt)} · {exam.durationMinutes} min</span>
              </span>
              <ExamStatus status={exam.status} />
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </li>)}
        </ul>}
      </section>
    </div>
  </main>;
}
