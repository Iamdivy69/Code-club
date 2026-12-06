import { ArrowRight, BookOpen, Check, Layers, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState } from '../../ui/States';
import { Skeleton } from '../../ui/Skeleton';
import { slugUrl, useResource } from './resource';

type Mission = { id: string; objective: string; title: string; slug: string | null; status: 'available' | 'locked' | 'completed' | 'unavailable' };
type Chapter = { id: string; title: string; description: string; status: 'available' | 'locked' | 'completed' | 'upcoming'; completed: number; total: number; missions: Mission[] };

export default function Editions() {
  const { data, error, reload } = useResource<{ chapters: Chapter[] }>('/practice/study/editions');
  return <main className="catalogue feature-page">
    <header className="catalogue-header"><div><h1>CodeClub Editions</h1><p className="muted">Short guided chapters. Each Accepted solution opens the next mission.</p></div>
      <button className="button" onClick={reload}>Refresh progress</button></header>
    <p className="muted">Missions use your existing Practice submissions. Complete each chapter to open the next one.</p>
    {error ? <ErrorState title="Editions are unavailable" message={error} onRetry={reload} />
      : !data ? <div className="feature-card" role="status">
        <span className="sr-only">Loading Editions…</span>
        <Skeleton width="42%" height={20} />
        <Skeleton width="68%" height={13} />
        <Skeleton width="100%" height={48} />
        <Skeleton width="100%" height={48} />
      </div>
      : data.chapters.length === 0 ? <EmptyState icon={<Layers size={22} />} title="No editions yet"
        description="Guided chapters appear here once an administrator publishes them." />
      : data.chapters.map((chapter, index) =>
      <section className="feature-card" key={chapter.id} aria-label={chapter.title}>
        <div className="feature-row"><h2><BookOpen size={18} /> {index + 1}. {chapter.title}</h2>
          <span className={chapter.status === 'completed' ? 'accepted' : 'muted'}>{chapter.status === 'upcoming' ? 'Upcoming' : chapter.status === 'locked' ? 'Locked' : chapter.completed + ' of ' + chapter.total + ' complete'}</span></div>
        <p className="muted">{chapter.description}</p>
        {chapter.missions.map((mission, missionIndex) => <div className="feature-row" key={mission.id}>
          <div><strong>{missionIndex + 1}. {mission.title}</strong><p className="muted">{mission.objective}</p>
            {mission.status === 'unavailable' && <p role="status" className="muted">This exercise is currently unavailable. Your completed missions are retained.</p>}</div>
          {mission.status === 'completed' ? <span className="accepted"><Check size={16} /> Completed</span>
            : mission.slug && mission.status === 'available' ? <Link className="button" to={slugUrl(mission.slug)}>Open mission <ArrowRight size={16} /></Link>
            : mission.status === 'locked' ? <span className="muted"><Lock size={15} /> Complete the previous mission</span> : null}
        </div>)}
      </section>)}
  </main>;
}
