import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../app/api';

export const examRoot = '/practice/exams';
export const staffRoot = examRoot + '/staff';

const labels: Record<string, string> = {
  DRAFT: 'Draft', SCHEDULED: 'Scheduled', LIVE: 'Live', ENDED: 'Ended', RESULTS_RELEASED: 'Results released',
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', SUBMITTED: 'Submitted', AUTO_SUBMITTED: 'Auto-submitted',
  DISQUALIFIED: 'Disqualified', QUEUED: 'Grading', GRADED: 'Graded', FAILED: 'Grading failed',
};

export function ExamStatus({ status }: { status: string }) {
  return <span className="exam-status" data-status={status}>{labels[status] ?? status}</span>;
}

export function ExamBack({ to = examRoot, children = 'Exams' }: { to?: string; children?: string }) {
  return <Link className="back-link exam-back" to={to}>{children}</Link>;
}

export function ExamError({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

export function useExamResource<T>(path: string, interval = 0) {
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
        if (!controller.signal.aborted) setState((previous) => ({
          path, data: previous.path === path ? previous.data : undefined, error: errorMessage(error, 'Could not load the exam.'),
        }));
      } finally {
        if (interval && !controller.signal.aborted) timer = window.setTimeout(() => void read(), interval);
      }
    }
    void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [path, revision, interval]);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : '',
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
    const interval = window.setInterval(() => setTick(performance.now()), 250);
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

export const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const markLabel = (marks: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(marks);
