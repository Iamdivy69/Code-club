import { Link, Route, Routes } from 'react-router-dom';
import type { ExamCandidateStatus, ExamSummary } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { dateLabel, ExamError, examRoot, ExamStatus, staffRoot, useExamResource } from './common';
import { ExamBuilder } from './ExamBuilder';
import { LiveExam, StaffCandidate, StaffExamResults } from './StaffExam';
import { StudentExam, StudentExamResults } from './StudentExam';
import './exams.css';

function ExamIndex({ staff }: { staff: boolean }) {
  const { data, error } = useExamResource<{ exams: (ExamSummary & { candidateStatus?: ExamCandidateStatus; canManage?: boolean })[] }>(staff ? staffRoot : examRoot + '/mine');
  return <main className="exam-page">
    <div className="exam-heading"><h1>Exams</h1>{staff && <Link className="button primary" to={staffRoot + '/new'}>New exam</Link>}</div>
    <ExamError message={error} />
    {!data && !error && <p role="status">Loading exams...</p>}
    {data?.exams.length === 0 && <p className="empty-state">{staff ? 'Create an exam for one or more classes.' : 'Your assigned exams will appear here.'}</p>}
    <ul className="exam-index">
      {data?.exams.map((exam) => <li key={exam.id}>
        <Link to={(staff ? staffRoot : examRoot) + '/' + exam.id}>
          <div><strong>{exam.title}</strong><p className="muted">{dateLabel(exam.startsAt)} / {exam.durationMinutes} minutes</p></div>
          <ExamStatus status={exam.candidateStatus && exam.candidateStatus !== 'NOT_STARTED' && exam.status !== 'RESULTS_RELEASED'
            ? exam.candidateStatus : exam.status} />
        </Link>
      </li>)}
    </ul>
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
    <Route path="*" element={<main className="exam-page"><p>Exam page not found.</p><Link className="button" to={examRoot}>Exams</Link></main>} />
  </Routes>;
}
