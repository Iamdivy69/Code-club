import { ChevronDown, Route as RouteIcon } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import type { Roadmap, RoadmapChapter, RoadmapStats, RoadmapStatus } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { slugUrl, useResource } from '../platform/resource';
import { DifficultyBadge } from '../practice/Catalogue';
import './roadmap.css';

const statusLabel: Record<RoadmapStatus, string> = {
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', ATTEMPTED: 'Attempted', SOLVED: 'Solved',
};

export function RoadmapMeter({ solved, total, label }: { solved: number; total: number; label: string }) {
  return <span className="roadmap-meter">
    <progress value={solved} max={total || 1} aria-label={label} />
    <span>{solved}/{total} solved</span>
  </span>;
}

export function RoadmapChapters({ chapters, openChapter, linkProblems = true, showProgress = true }: {
  chapters: RoadmapChapter[]; openChapter?: string; linkProblems?: boolean; showProgress?: boolean;
}) {
  return <div className="roadmap-chapters">
    {chapters.map((chapter, index) => <details key={chapter.id} open={openChapter ? chapter.id === openChapter : index === 0}>
      <summary>
        <ChevronDown className="roadmap-chevron" size={17} aria-hidden="true" />
        <span className="roadmap-title">{chapter.title}</span>
        {showProgress ? <RoadmapMeter solved={chapter.solvedCount} total={chapter.totalProblems} label={chapter.title + ' completion'} />
          : <span className="muted">{chapter.totalProblems} problems</span>}
      </summary>
      <ol className="roadmap-items">
        {chapter.problems.map((item) => <li key={item.id}>
          {linkProblems ? <Link className="inline-link" to={slugUrl(item.problem.slug)}>{item.title}</Link> : <span>{item.title}</span>}
          <DifficultyBadge difficulty={item.difficulty} />
          {showProgress && <span className="roadmap-status" data-status={item.myStatus}>{statusLabel[item.myStatus]}</span>}
        </li>)}
      </ol>
    </details>)}
  </div>;
}

function ContinueRoadmap({ next }: { next: NonNullable<Roadmap['next']> }) {
  return <Link className="button primary" to={slugUrl(next.slug)}>Continue with {next.title}</Link>;
}

function LearnerRoadmap({ learner, teacher }: { learner: boolean; teacher: boolean }) {
  const { data, error, reload } = useResource<Roadmap>('/practice/roadmap');
  const totals = data?.chapters.reduce((value, chapter) => ({
    solved: value.solved + chapter.solvedCount, total: value.total + chapter.totalProblems,
  }), { solved: 0, total: 0 });
  return <main className="catalogue feature-page roadmap-page">
    <header className="catalogue-header"><h1>Roadmap</h1>
      {teacher && <Link className="inline-link" to="/practice/placement">Find your classes</Link>}
    </header>
    {error ? <p className="error" role="alert">{error} <button className="button" onClick={reload}>Retry</button></p>
      : !data ? <p role="status">Loading the roadmap...</p>
      : !data.chapters.length ? <p className="muted">No judged problems are available on your roadmap yet.</p>
      : <>
        {learner && totals && <section className="feature-card roadmap-overview" aria-label="Roadmap progress">
          <div><h2>Your progress</h2><RoadmapMeter {...totals} label="Overall roadmap completion" /></div>
          {data.next ? <ContinueRoadmap next={data.next} /> : <span className="roadmap-status" data-status="SOLVED">Roadmap complete</span>}
        </section>}
        <RoadmapChapters chapters={data.chapters} openChapter={data.next?.chapterId} showProgress={learner} />
      </>}
  </main>;
}

export default function RoadmapPage() {
  const { user } = useSession();
  if (user?.role !== 'STUDENT' && user?.role !== 'TEACHER') return <Navigate replace to="/practice" />;
  return <LearnerRoadmap learner={user.role === 'STUDENT'} teacher={user.role === 'TEACHER'} />;
}

export function RoadmapWidget() {
  const { data, error, reload } = useResource<RoadmapStats>('/practice/roadmap/stats');
  return <section className="feature-card" aria-labelledby="dashboard-roadmap-title">
    <div className="feature-row">
      <h2 id="dashboard-roadmap-title"><RouteIcon size={19} aria-hidden="true" /> Roadmap</h2>
      <Link className="inline-link" to="/practice/roadmap">Open roadmap</Link>
    </div>
    {error ? <p className="error" role="alert">{error} <button className="button" onClick={reload}>Retry</button></p>
      : !data ? <p role="status">Loading roadmap progress...</p>
      : data.total === 0 ? <p className="muted">No judged problems are available on your roadmap yet.</p>
      : <><RoadmapMeter solved={data.solved} total={data.total} label="Overall roadmap completion" />
        <p className="muted">{data.percentage}% complete. Current streak {data.streak.current} {data.streak.current === 1 ? 'day' : 'days'}.</p>
        {data.next && <div><ContinueRoadmap next={data.next} /></div>}</>}
  </section>;
}
