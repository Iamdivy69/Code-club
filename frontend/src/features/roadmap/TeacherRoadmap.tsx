import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import type { RoadmapClassProgress, RoadmapStudentProgress } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { ExamProgressSection } from '../exams/ExamProgress';
import { useResource } from '../platform/resource';
import { RoadmapChapters, RoadmapMeter } from './Roadmap';

const classPath = (id: string) => '/practice/roadmap/classes/' + encodeURIComponent(id);

export default function TeacherRoadmap() {
  const { user } = useSession();
  const { id, studentId } = useParams();
  if (user?.role !== 'TEACHER' || !id) return <Navigate replace to="/practice/roadmap" />;
  if (studentId) return <StudentProgress classId={id} studentId={studentId} />;
  return <ClassProgress key={id} id={id} />;
}

function ClassProgress({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const path = classPath(id);
  const { data, error, reload } = useResource<RoadmapClassProgress>(path + '?page=' + page);
  return <main className="catalogue feature-page roadmap-page">
    <header className="catalogue-header"><h1>{data ? data.cohort.name + ' roadmap progress' : 'Class roadmap progress'}</h1>
      <Link className="inline-link" to="/practice/placement">Back to classes</Link>
    </header>
    {error ? <p className="error" role="alert">{error} <button className="button" onClick={reload}>Retry</button></p>
      : !data ? <p role="status">Loading class progress...</p>
      : <section className="feature-card">
        {!data.students.length ? <p className="muted">No students on this page.</p> :
          <div className="roadmap-table-scroll" tabIndex={0} role="region" aria-label="Class completion by chapter">
            <table className="roadmap-matrix">
              <caption>Problems solved in each chapter. Scroll sideways to see every chapter.</caption>
              <thead><tr><th scope="col">Student</th>{data.chapters.map(chapter => <th key={chapter.id} scope="col">{chapter.title}</th>)}</tr></thead>
              <tbody>{data.students.map(student => <tr key={student.id}>
                <th scope="row"><Link className="inline-link" to={path + '/students/' + student.id}>{student.name}</Link>
                  <span className="muted">{student.registerNumber}</span></th>
                {student.chapters.map(chapter => <td key={chapter.id} data-complete={chapter.solved === chapter.total}>
                  {chapter.solved}/{chapter.total}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>}
        {!data.chapters.length && <p className="muted">No judged roadmap problems are available for this class yet.</p>}
        {(page > 1 || data.pagination.totalPages > 1) && <div className="inline-controls">
          <button className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous students</button>
          <span className="muted">Page {page}</span>
          <button className="button" disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)}>Next students</button>
        </div>}
      </section>}
  </main>;
}

function StudentProgress({ classId, studentId }: { classId: string; studentId: string }) {
  const path = classPath(classId);
  const { data, error, reload } = useResource<RoadmapStudentProgress>(path + '/students/' + encodeURIComponent(studentId));
  return <main className="catalogue feature-page roadmap-page">
    <header className="catalogue-header"><div><h1>{data ? data.student.name + ' roadmap progress' : 'Student roadmap progress'}</h1>
      {data && <p className="muted">{data.student.registerNumber}</p>}</div>
      <Link className="inline-link" to={path}>Back to class progress</Link>
    </header>
    {error ? <p className="error" role="alert">{error} <button className="button" onClick={reload}>Retry</button></p>
      : !data ? <p role="status">Loading student progress...</p>
      : <><section className="feature-card"><h2>Overall completion</h2>
        <RoadmapMeter solved={data.stats.solved} total={data.stats.total} label="Student roadmap completion" /></section>
        <ExamProgressSection exams={data.exams} resultPath={(id) => '/practice/exams/staff/' + id + '/results'} />
        <RoadmapChapters chapters={data.roadmap.chapters} linkProblems={false} /></>}
  </main>;
}
