import { useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { ArrowRight, CalendarDays, ClipboardCheck, Clock3, Languages, Plus } from 'lucide-react';
import type { ExamCandidateStatus, ExamSummary } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState } from '../../ui/States';
import { cx } from '../../ui/utils';
import { dateLabel, dayLabel, ExamErrorState, examRoot, ExamStatus, staffRoot, timeLabel, useExamResource } from './common';
import { ExamBuilder } from './ExamBuilder';
import { LiveExam, StaffCandidate, StaffExamResults } from './StaffExam';
import { StudentExam, StudentExamResults } from './StudentExam';
import './exams.css';

type ExamRow = ExamSummary & { candidateStatus?: ExamCandidateStatus; canManage?: boolean };
type Filter = 'all' | 'upcoming' | 'live' | 'past';

const filters: Array<[Filter, string]> = [
  ['all', 'All'],
  ['upcoming', 'Upcoming'],
  ['live', 'Live'],
  ['past', 'Past'],
];

function bucket(exam: ExamRow): Exclude<Filter, 'all'> {
  if (exam.status === 'LIVE') return 'live';
  if (exam.status === 'DRAFT' || exam.status === 'SCHEDULED') return 'upcoming';
  return 'past';
}

function ExamIndex({ staff }: { staff: boolean }) {
  const { data, error, refresh } = useExamResource<{ exams: ExamRow[] }>(staff ? staffRoot : examRoot + '/mine');
  const [filter, setFilter] = useState<Filter>('all');
  const exams = data?.exams ?? [];
  const visible = exams.filter((exam) => filter === 'all' || bucket(exam) === filter);
  const counts = { all: exams.length, upcoming: 0, live: 0, past: 0 } as Record<Filter, number>;
  for (const exam of exams) counts[bucket(exam)] += 1;

  return <main className="exam-page exam-index-page">
    <PageHeader
      title="Exams"
      subtitle={staff
        ? 'Build an exam, run it for your classes and review the results. Candidate scores stay separate from practice progress.'
        : 'Your assigned exams and released results. Your timer starts when you begin.'}
      actions={staff && <Link className="cc-btn cc-btn--primary" to={staffRoot + '/new'}><Plus size={16} aria-hidden="true" /><span className="cc-btn__label">New exam</span></Link>}
      data-testid="exams-header"
    />

    <nav className="learn-tabs exam-filter-tabs" aria-label="Exam filters">
      {filters.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
        {label}<span className="exam-filter-count">{counts[id]}</span>
      </button>)}
    </nav>

    {error && !data && <ExamErrorState message={error} retry={refresh} />}
    {error && data && <p className="error" role="alert">{error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={refresh}>Retry</button></p>}
    {!data && !error && <div className="exam-list" role="status">
      {[0, 1, 2].map((row) => <div className="exam-row exam-row--skeleton" key={row}>
        <Skeleton width={58} height={58} radius="md" />
        <div className="exam-row__main"><Skeleton width="46%" height={16} /><Skeleton width="32%" height={12} /></div>
        <Skeleton width={96} height={24} radius="full" />
      </div>)}
      <span className="sr-only">Loading exams…</span>
    </div>}

    {data && visible.length === 0 && <EmptyState
      icon={<ClipboardCheck size={22} />}
      title={filter === 'all' ? (staff ? 'No exams yet' : 'No exams assigned yet') : 'Nothing in this view'}
      description={filter === 'all'
        ? (staff ? 'Create an exam for one or more classes. It stays a draft until you schedule it.' : 'When a teacher schedules an exam for your class, it appears here.')
        : 'Try another filter to see the rest of your exams.'}
      action={staff && filter === 'all' ? <Link className="cc-btn cc-btn--primary" to={staffRoot + '/new'}>Create your first exam</Link> : undefined}
      data-testid="exam-empty"
    />}

    {data && visible.length > 0 && <ul className="exam-list" data-testid="exam-list">
      {visible.map((exam) => {
        const shown = exam.candidateStatus && exam.candidateStatus !== 'NOT_STARTED' && exam.status !== 'RESULTS_RELEASED'
          ? exam.candidateStatus : exam.status;
        const to = (staff ? staffRoot : examRoot) + '/' + exam.id;
        return <li key={exam.id}>
          <Link className={cx('exam-row', exam.status === 'LIVE' && 'exam-row--live')} to={to} data-testid={`exam-row-${exam.id}`}>
            <span className="exam-date" aria-hidden="true">
              <strong>{dayLabel(exam.startsAt)}</strong>
              <span>{timeLabel(exam.startsAt)}</span>
            </span>
            <span className="exam-row__main">
              <span className="exam-row__title">{exam.title}</span>
              <span className="exam-row__meta">
                <span><CalendarDays size={14} aria-hidden="true" /> {dateLabel(exam.startsAt)}</span>
                <span><Clock3 size={14} aria-hidden="true" /> {exam.durationMinutes} min</span>
                {Boolean(exam.allowedLanguages?.length) && <span><Languages size={14} aria-hidden="true" /> {exam.allowedLanguages.length} {exam.allowedLanguages.length === 1 ? 'language' : 'languages'}</span>}
              </span>
            </span>
            <span className="exam-row__side">
              <ExamStatus status={shown} />
              {staff && exam.canManage === false && <span className="exam-row__note">Class teacher view</span>}
              <ArrowRight className="exam-row__arrow" size={17} aria-hidden="true" />
            </span>
          </Link>
        </li>;
      })}
    </ul>}
  </main>;
}

export default function Exams() {
  const { user } = useSession();
  const staff = user?.role === 'TEACHER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  return <Routes>
    <Route index element={<ExamIndex staff={staff} />} />
    {staff && <>
      <Route path="staff/new" element={<ExamBuilder />} />
      <Route path="staff/:examId" element={<LiveExam />} />
      <Route path="staff/:examId/edit" element={<ExamBuilder />} />
      <Route path="staff/:examId/results" element={<StaffExamResults />} />
      <Route path="staff/:examId/candidates/:candidateId" element={<StaffCandidate />} />
    </>}
    {!staff && <>
      <Route path=":examId" element={<StudentExam />} />
      <Route path=":examId/results" element={<StudentExamResults />} />
    </>}
    <Route path="*" element={<main className="exam-page"><EmptyState title="Exam page not found" description="This exam link may have expired or belongs to another page." action={<Link className="cc-btn cc-btn--secondary" to={examRoot}>Back to exams</Link>} /></main>} />
  </Routes>;
}
