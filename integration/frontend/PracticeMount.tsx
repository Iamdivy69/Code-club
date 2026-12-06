import { lazy, Suspense, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { isAxiosError } from 'axios';
import { Link, Navigate, NavLink, useLocation, useParams } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { Menu } from '@components/Menu';
import { useSession } from './session';
import { useTheme } from './theme';
import { api, errorMessage } from './api';
import { WorkspaceRoutes } from '../features/practice/WorkspaceRoutes';
import { NotificationLink } from '../features/platform/Notifications';
import type { ProblemDetail } from '../../../shared/src/types/practice';
import './practice-host.css';

const Solver = lazy(() => import('../features/practice/Solver'));
const links = [
  ['/practice', 'Practice Problems'],
  ['/practice/dashboard', 'Your practice'],
  ['/practice/certifications', 'Certifications'],
  ['/practice/competitions', 'Competitions'],
  ['/practice/placement', 'Placement'],
  ['/practice/community', 'Community'],
  ['/practice/compiler', 'Compiler'],
] as const;

let availability: Promise<boolean> | undefined;
function useAvailability() {
  const [enabled, setEnabled] = useState<boolean>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    availability ??= api.get<{ enabled: boolean }>('/practice/availability', { timeout: 10000 })
      .then(({ data }) => data.enabled === true)
      .catch(reason => { availability = undefined; throw reason; });
    availability.then(value => { if (active) setEnabled(value); })
      .catch(reason => { if (active) setError(errorMessage(reason, 'Could not check Practice availability.')); });
    return () => { active = false; };
  }, [revision]);
  return { enabled, error, retry: () => setRevision(value => value + 1) };
}
function AvailabilityError({ error, retry }: { error: string; retry(): void }) {
  return <div className="dsa-practice-content"><main className="screen-status"><p className="error" role="alert">{error}</p><button className="button" onClick={retry}>Retry Practice</button></main></div>;
}

function Loading() {
  return <p className="p-6 text-center text-[var(--text-muted)]" role="status">Loading Practice…</p>;
}

function Shell({ children, tools = true }: { children: ReactElement; tools?: boolean }) {
  const { user } = useSession();
  const { theme, toggleTheme } = useTheme();
  const legacyAvailable = user?.role === 'STUDENT' || user?.role === 'TEACHER';
  return <div className="dsa-practice-host">
    <Menu currentLevel="Problems" onSelectLevel={() => {}} />
    <div className="dsa-practice-content">
      {tools && <div className="dsa-practice-mobile-tools">
        <Link to="/">DSA V2</Link>
        <button className="icon-button" type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}>
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>}
      {tools && <nav className="dsa-practice-nav" aria-label="Practice tools">
        {links.map(([path, name]) => <NavLink key={path} to={path} end={path === '/practice'}>{name}</NavLink>)}
        <NotificationLink />
        {legacyAvailable && <Link to="/practice/legacy">Legacy problems</Link>}
        <Link to="/problems">3D Problem Arena</Link>
      </nav>}
      {children}
    </div>
  </div>;
}

type MountProps = {
  protect(page: ReactElement): ReactElement;
  legacy: ReactElement;
  notFound: ReactElement;
};

export function PracticeMount({ protect, legacy, notFound }: MountProps) {
  const { enabled, error, retry } = useAvailability();
  const location = useLocation();
  if (error) return <AvailabilityError error={error} retry={retry} />;
  if (enabled === undefined) return <Loading />;
  if (!enabled) return /^\/practice(?:\/legacy)?\/?$/.test(location.pathname) ? legacy : notFound;
  const tools = !location.pathname.startsWith('/practice/solve/');
  return <WorkspaceRoutes
    privatePage={(page) => protect(<Shell tools={tools}>{page}</Shell>)}
    publicPage={(page) => <div className="dsa-practice-content">{page}</div>}
    legacyPage={legacy}
    notFound={notFound}
  />;
}

export function PracticeCatalogueAlias({ legacy }: { legacy: ReactElement }) {
  const { enabled, error, retry } = useAvailability();
  const { search, hash } = useLocation();
  if (error) return <AvailabilityError error={error} retry={retry} />;
  if (enabled === undefined) return <Loading />;
  return enabled ? <Navigate replace to={{ pathname: '/practice', search, hash }} /> : legacy;
}

export function PracticeSolverAlias({ protect, legacy }: Omit<MountProps, 'notFound'>) {
  const { enabled, error, retry } = useAvailability();
  const { slug } = useParams();
  if (error) return <AvailabilityError error={error} retry={retry} />;
  if (enabled === undefined) return <Loading />;
  if (!enabled || !slug) return legacy;
  return protect(<ResolveSolver key={slug} slug={slug} legacy={legacy} />);
}

function ResolveSolver({ slug, legacy }: { slug: string; legacy: ReactElement }) {
  const [resolution, setResolution] = useState<ProblemDetail | 'legacy'>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api.get<{ problem: ProblemDetail }>('/practice/problems/' + encodeURIComponent(slug), { signal: controller.signal, timeout: 10000 })
      .then(({ data }) => { if (!controller.signal.aborted) setResolution(data.problem); })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (isAxiosError(reason) && reason.response?.status === 404) setResolution('legacy');
        else setError(errorMessage(reason, 'Could not load the practice problem.'));
      });
    return () => controller.abort();
  }, [slug, revision]);
  if (resolution === 'legacy') return legacy;
  if (error) return <Shell tools={false}><main className="screen-status">
    <p role="alert">{error}</p><button className="button" onClick={() => setRevision(value => value + 1)}>Try again</button><Link className="accent" to="/practice">Back to Practice Problems</Link>
  </main></Shell>;
  if (!resolution) return <Loading />;
  return <Shell tools={false}><Suspense fallback={<Loading />}><Solver initial={resolution} /></Suspense></Shell>;
}
