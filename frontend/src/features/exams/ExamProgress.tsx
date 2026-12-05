import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import type { ExamProgress } from '../../../../shared/src/types/practice';
import { Badge } from '../../ui/Badge';

const examRoot = '/practice/exams';
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const marks = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function ExamProgressSection({ exams, resultPath = (id: string) => examRoot + '/' + id + '/results' }: {
  exams?: ExamProgress; resultPath?: (id: string) => string;
}) {
  const data = exams ?? { taken: 0, released: [] };
  return <section className="learn-card feature-card exam-progress" aria-labelledby="exam-progress-title">
    <div className="learn-section-head">
      <div>
        <h2 id="exam-progress-title"><ClipboardCheck size={18} aria-hidden="true" /> Exams</h2>
        <p>Exam scores are kept separate from practice and roadmap progress. Only released results are shown.</p>
      </div>
      <Badge tone="neutral">{data.taken} {data.taken === 1 ? 'exam' : 'exams'} taken</Badge>
    </div>
    {data.released.length === 0
      ? <p className="muted">Released exam results will appear here.</p>
      : <div className="exam-table-wrap" tabIndex={0}><table className="exam-table">
        <thead><tr><th scope="col">Exam</th><th scope="col">Released</th><th scope="col">Score</th><th scope="col">Decision</th><th scope="col">Result</th></tr></thead>
        <tbody>{data.released.map((exam) => <tr key={exam.id}>
          <th scope="row">{exam.title}</th>
          <td>{exam.releasedAt ? date.format(new Date(exam.releasedAt)) : '—'}</td>
          <td>{marks.format(exam.score)} / {exam.maxScore} <span className="muted">({exam.percentage}%)</span></td>
          <td>{exam.decision === 'PASS' ? <Badge tone="success" size="sm">PASS</Badge> : exam.decision === 'FAIL' ? <Badge tone="danger" size="sm">FAIL</Badge> : '—'}</td>
          <td><Link className="learn-link" to={resultPath(exam.id)}>Results</Link></td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
