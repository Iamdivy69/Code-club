import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';
import { Badge } from '../../ui/Badge';
import type { BadgeTone } from '../../ui/Badge';
import { ErrorState } from '../../ui/States';

export const examRoot = '/practice/exams';
export const staffRoot = examRoot + '/staff';

const labels: Record<string, string> = {
  DRAFT: 'Draft', SCHEDULED: 'Scheduled', LIVE: 'Live', ENDED: 'Ended', RESULTS_RELEASED: 'Results released',
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', SUBMITTED: 'Submitted', AUTO_SUBMITTED: 'Auto-submitted',
  DISQUALIFIED: 'Disqualified', QUEUED: 'Grading', GRADED: 'Graded', FAILED: 'Grading failed',
};

const tones: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  SCHEDULED: 'info',
  LIVE: 'accent',
  ENDED: 'warning',
  RESULTS_RELEASED: 'success',
  NOT_STARTED: 'neutral',
  IN_PROGRESS: 'accent',
  SUBMITTED: 'success',
  AUTO_SUBMITTED: 'warning',
  DISQUALIFIED: 'danger',
  QUEUED: 'info',
  GRADED: 'success',
  FAILED: 'danger',
};

export function examStatusLabel(status: string) {
  return labels[status] ?? status;
}

export function ExamStatus({ status, className }: { status: string; className?: string }) {
  const live = status === 'LIVE' || status === 'IN_PROGRESS' || status === 'QUEUED';
  return <Badge tone={tones[status] ?? 'neutral'} dot={live} size="sm" className={className} title={examStatusLabel(status)}>
    {examStatusLabel(status)}
  </Badge>;
}

export function ExamBack({ to = examRoot, children = 'Exams' }: { to?: string; children?: string }) {
  return <Link className="back-link exam-back" to={to}>{children}</Link>;
}

export function ExamError({ message }: { message: string }) {
  return message ? <p className="error exam-error" role="alert">{message}</p> : null;
}

/** Error state with a retry action, used by the redesigned index and builders. */
export function ExamErrorState({ message, retry }: { message: string; retry?(): void }) {
  return message ? <ErrorState title="This page could not load" message={message} onRetry={retry} /> : null;
}

export function useExamResource<T>(path: string, interval = 0, keepPrevious = false) {
  const [state, setState] = useState<{ path: string; data?: T; error: string }>({ path, error: '' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function read() {
      try {
        const { data } = await api.get<T>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setState({ path, data, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setState((previous) => {
          const sameResource = previous.path.split('?', 1)[0] === path.split('?', 1)[0];
          return { path, data: (keepPrevious && sameResource) || previous.path === path ? previous.data : undefined,
            error: errorMessage(error, 'Could not load the exam.') };
        });
      } finally {
        if (interval && !controller.signal.aborted) timer = window.setTimeout(() => void read(), interval);
      }
    }
    void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [path, revision, interval, keepPrevious]);
  const sameResource = state.path.split('?', 1)[0] === path.split('?', 1)[0];
  return { data: state.path === path || (keepPrevious && sameResource) ? state.data : undefined, error: state.path === path ? state.error : '',
    refresh: () => setRevision((value) => value + 1) };
}

export function useServerClock(serverNow?: string) {
  const [sync, setSync] = useState(() => ({ server: Date.now(), local: performance.now() }));
  const [tick, setTick] = useState(() => performance.now());
  useEffect(() => {
    if (!serverNow) return;
    setSync({ server: Date.parse(serverNow), local: performance.now() });
  }, [serverNow]);
  useEffect(() => {
    const interval = window.setInterval(() => setTick(performance.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  return sync.server + Math.max(0, tick - sync.local);
}

export function clockLabel(deadline: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remaining = seconds % 60;
  return (hours ? hours + ':' : '') + String(minutes).padStart(2, '0') + ':' + String(remaining).padStart(2, '0');
}

/** Coarse countdown for lobbies: days and hours while the wait is long, then a clock. */
export function countdownLabel(deadline: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  if (seconds >= 86_400) return Math.floor(seconds / 86_400) + 'd ' + Math.floor((seconds % 86_400) / 3_600) + 'h';
  if (seconds >= 3_600) return Math.floor(seconds / 3_600) + 'h ' + String(Math.floor((seconds % 3_600) / 60)).padStart(2, '0') + 'm';
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const dayLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const timeLabel = (value: string) => new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
export const markLabel = (marks: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(marks);
