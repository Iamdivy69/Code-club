import { ArrowRight, ChevronDown, Flame, Route as RouteIcon } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import type { Roadmap, RoadmapChapter, RoadmapStats, RoadmapStatus } from '../../../../shared/src/types/practice';
import { useSession } from '../../app/session';
import { ProgressBar, ProgressRing } from '../../ui/Progress';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState, ErrorState } from '../../ui/States';
import { slugUrl, useResource } from '../platform/resource';
import { DifficultyBadge } from '../practice/Catalogue';
import './roadmap.css';

const statusLabel: Record<RoadmapStatus, string> = {
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', ATTEMPTED: 'Attempted', SOLVED: 'Solved',
};

export function RoadmapMeter({ solved, total, label }: { solved: number; total: number; label: string }) {
  const percentage = total > 0 ? Math.min(100, Math.round(solved / total * 100)) : 0;
  return <span className="roadmap-meter">
    <span
      className="roadmap-meter__track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total || 1}
      aria-valuenow={Math.min(solved, total || 1)}
      aria-valuetext={`${percentage}%`}
    >
      <span className="roadmap-meter__fill" style={{ width: `${percentage}%` }} />
    </span>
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
        <span className="roadmap-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
        <span className="roadmap-title">
          {chapter.title}
          {openChapter === chapter.id && <span className="roadmap-current">Current chapter</span>}
        </span>
        {showProgress
          ? <RoadmapMeter solved={chapter.solvedCount} total={chapter.totalProblems} label={chapter.title + ' completion'} />
          : <span className="muted">{chapter.totalProblems} problems</span>}
      </summary>
      <ol className="roadmap-items">
        {chapter.problems.map((item) => <li key={item.id}>
          <span className="roadmap-item-mark" data-status={item.myStatus} aria-hidden="true" />
          {linkProblems ? <Link className="roadmap-item-link" to={slugUrl(item.problem.slug)}>{item.title}</Link> : <span>{item.title}</span>}
          <DifficultyBadge difficulty={item.difficulty} />
          {showProgress && <span className="roadmap-status" data-status={item.myStatus}>{statusLabel[item.myStatus]}</span>}
        </li>)}
      </ol>
    </details>)}
  </div>;
}

function ContinueRoadmap({ next, className = 'roadmap-continue' }: { next: NonNullable<Roadmap['next']>; className?: string }) {
  return <Link className={className} to={slugUrl(next.slug)}>Continue with {next.title}<ArrowRight size={16} aria-hidden="true" /></Link>;
}

function chapterTotals(chapters: RoadmapChapter[]) {
  return chapters.reduce((value, chapter) => ({
    solved: value.solved + chapter.solvedCount,
    total: value.total + chapter.totalProblems,
  }), { solved: 0, total: 0 });
}

function difficultyBreakdown(chapters: RoadmapChapter[]) {
  const rows = chapters.flatMap((chapter) => chapter.problems);
  const bucket = (difficulty: RoadmapChapter['problems'][number]['difficulty']) => {
    const matching = rows.filter((item) => item.difficulty === difficulty);
    return { solved: matching.filter((item) => item.myStatus === 'SOLVED').length, total: matching.length };
  };
  return { EASY: bucket('EASY'), MEDIUM: bucket('MEDIUM'), HARD: bucket('HARD') };
}

function RoadmapOverview({ chapterList }: { chapterList: Roadmap }) {
  const statsResource = useResource<RoadmapStats>('/practice/roadmap/stats');
  const stats = statsResource.data;
  const totals = chapterTotals(chapterList.chapters);
  const percentage = totals.total ? Math.round(totals.solved / totals.total * 100) : 0;
  const finished = chapterList.chapters.filter((chapter) => chapter.totalProblems > 0 && chapter.solvedCount >= chapter.totalProblems).length;
  const nextChapter = chapterList.next ? chapterList.chapters.find((chapter) => chapter.id === chapterList.next?.chapterId) : undefined;
  const streak = stats?.streak;
  const breakdown = stats?.solvedByDifficulty
    ? {
      EASY: { solved: stats.solvedByDifficulty.EASY ?? 0, total: 0 },
      MEDIUM: { solved: stats.solvedByDifficulty.MEDIUM ?? 0, total: 0 },
      HARD: { solved: stats.solvedByDifficulty.HARD ?? 0, total: 0 },
    }
    : difficultyBreakdown(chapterList.chapters);
  const derived = difficultyBreakdown(chapterList.chapters);
  const levels = (['EASY', 'MEDIUM', 'HARD'] as const).map((key) => ({
    key,
    solved: breakdown[key].solved,
    total: breakdown[key].total || derived[key].total,
  }));
  const tone = { EASY: 'success', MEDIUM: 'warning', HARD: 'danger' } as const;

  return <section className="roadmap-overview" aria-label="Roadmap summary">
    <div className="roadmap-overview__identity">
      <ProgressRing
        value={totals.solved}
        max={Math.max(totals.total, 1)}
        size={124}
        stroke={9}
        label="Overall roadmap completion"
      >
        <span className="roadmap-overview__ring-value">{percentage}%</span>
        <span className="roadmap-overview__ring-label">complete</span>
      </ProgressRing>
      <div className="roadmap-overview__copy">
        <strong>{totals.solved} of {totals.total} judged problems solved</strong>
        <p>{finished} of {chapterList.chapters.length} chapters finished{nextChapter ? ' · next: ' + nextChapter.title : ''}</p>
        {streak && <span className="roadmap-streak"><Flame size={14} aria-hidden="true" /> {streak.current} day streak <span className="muted">· best {streak.best}</span></span>}
      </div>
    </div>
    <div className="roadmap-overview__levels" role="group" aria-label="Solved by difficulty">
      {levels.map((level) => <div className="roadmap-level" key={level.key}>
        <div className="roadmap-level__head">
          <span>{level.key.charAt(0) + level.key.slice(1).toLowerCase()}</span>
          <span className="roadmap-level__count">{level.solved}<span aria-hidden="true"> / </span><span className="sr-only"> of </span>{level.total}</span>
        </div>
        <ProgressBar value={level.solved} max={Math.max(level.total, 1)} label={level.key + ' roadmap problems solved'} tone={tone[level.key]} />
      </div>)}
    </div>
    {chapterList.next
      ? <ContinueRoadmap next={chapterList.next} className="cc-btn cc-btn--primary roadmap-continue" />
      : <span className="roadmap-complete">Roadmap complete</span>}
    {statsResource.error && <p className="learn-note">Progress details are unavailable right now. Chapter counts are still shown.</p>}
  </section>;
}

function RoadmapSkeleton() {
  return <>
    <section className="learn-skeleton-hero" aria-hidden="true">
      <Skeleton width={124} height={124} radius="full" />
      <div className="learn-skeleton-lines">
        <Skeleton width="46%" height={16} />
        <Skeleton width="70%" height={11} />
        <Skeleton width="32%" height={11} />
      </div>
      <Skeleton width={120} height={44} radius="md" />
    </section>
    <div className="learn-stack">
      {[0, 1, 2, 3].map((row) => <div className="roadmap-chapter-skeleton" key={row}>
        <Skeleton width="38%" height={15} /><Skeleton width={120} height={9} />
      </div>)}
    </div>
  </>;
}

function LearnerRoadmap({ learner, teacher }: { learner: boolean; teacher: boolean }) {
  const { data, error, reload } = useResource<Roadmap>('/practice/roadmap');
  return <main className="learn-page roadmap-page">
    <PageHeader
      title="Roadmap"
      subtitle="A single path through judged problems, ordered chapter by chapter. Finish a chapter, then keep the streak moving."
      breadcrumbs={[{ label: 'Practice', to: '/practice' }, { label: 'Roadmap' }]}
      actions={teacher
        ? <Link className="cc-btn cc-btn--secondary" to="/practice/placement">Find your classes</Link>
        : undefined}
    />
    {error
      ? <ErrorState title="The roadmap could not load" message={error} onRetry={reload} />
      : !data
        ? <><RoadmapSkeleton /><p className="sr-only" role="status">Loading the roadmap…</p></>
        : !data.chapters.length
          ? <EmptyState
            title="No judged problems on your roadmap yet"
            description="Chapters appear here as soon as a teacher or administrator publishes judged problems to the roadmap."
            action={<Link className="cc-btn cc-btn--secondary" to="/practice">Browse the problem catalogue</Link>}
          />
          : <>
            {learner && <RoadmapOverview chapterList={data} />}
            <RoadmapChapters chapters={data.chapters} openChapter={data.next?.chapterId} showProgress={learner} />
          </>}
  </main>;
}

export default function RoadmapPage() {
  const { user } = useSession();
  if (user?.role !== 'STUDENT' && user?.role !== 'TEACHER') return <Navigate replace to="/practice" />;
  return <LearnerRoadmap learner={user.role === 'STUDENT'} teacher={user.role === 'TEACHER'} />;
}

export function RoadmapWidget({ streak: streakOverride }: { streak?: { current: number; best: number } }) {
  const { data, error, reload } = useResource<RoadmapStats>('/practice/roadmap/stats');
  const nextChapter = data?.chapters?.find((chapter) => chapter.id === data.next?.chapterId);
  const streak = streakOverride ?? data?.streak;
  return <section className="learn-card roadmap-widget" aria-labelledby="dashboard-roadmap-title">
    <div className="learn-section-head">
      <div>
        <h2 id="dashboard-roadmap-title"><RouteIcon size={18} aria-hidden="true" /> Roadmap</h2>
        <p>Your ordered path through judged problems.</p>
      </div>
      <Link className="learn-link" to="/practice/roadmap">Open roadmap<ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {error
      ? <ErrorState title="Roadmap progress is unavailable" message={error} onRetry={reload} />
      : !data
        ? <div className="roadmap-widget__loading" role="status"><Skeleton width="100%" height={10} /><span className="sr-only">Loading roadmap progress…</span></div>
        : data.total === 0
          ? <EmptyState title="No roadmap problems yet" description="Your roadmap will appear when judged problems are published." />
          : <>
            <div className="roadmap-widget__body">
              <ProgressRing value={data.solved} max={Math.max(data.total, 1)} size={86} stroke={7} label="Overall roadmap completion">
                <span className="roadmap-widget__pct">{data.percentage}%</span>
              </ProgressRing>
              <div className="roadmap-widget__copy">
                <strong>{data.solved} of {data.total} roadmap problems solved</strong>
                <p>{data.percentage}% complete{streak ? `. Current streak ${streak.current} ${streak.current === 1 ? 'day' : 'days'}.` : '.'}</p>
                {nextChapter && <span className="roadmap-widget__chapter">{nextChapter.title} · {nextChapter.solved}/{nextChapter.total} in this chapter</span>}
              </div>
            </div>
            {data.next && <div className="roadmap-widget__next">
              <span>Next up</span>
              <ContinueRoadmap next={data.next} className="cc-btn cc-btn--primary cc-btn--sm" />
            </div>}
          </>}
  </section>;
}
