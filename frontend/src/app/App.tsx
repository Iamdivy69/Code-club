import { useAuthOptions } from './auth-options';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Code2 } from 'lucide-react';
import { useSession } from './session';
import { api, errorMessage } from './api';
import { AccountLinkForm } from './account-links';
import { FirstLoginPassword } from './first-login-password';
import { Brand, LegalLinks, Shell, ThemeButton } from './Shell';
import type { FirstLoginChallenge } from '../../../shared/src/types/practice';
import { GoogleResult, SignInMethods } from './google-account';
import { guardTarget, labelForRole, roleHome } from './nav';
import { WorkspaceRoutes } from '../features/practice/WorkspaceRoutes';
import { AccountProfile } from '../features/account/AccountProfile';
import { VerifyCertificate } from '../features/platform/Certifications';
import { PublicAnnouncement } from '../features/platform/OperationalSettings';
import { Privacy } from '../features/legal/Privacy';
import { Terms } from '../features/legal/Terms';
import { useToast } from '../ui/Toast';
import { DemoAccounts } from './demo-accounts';

const AdminConsole = lazy(() => import('../features/admin/AdminConsole'));
const Solver = lazy(() => import('../features/practice/Solver'));

function SignedIn({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const location = useLocation();
  const toast = useToast();
  const announced = useRef('');
  const target = guardTarget(user?.role, location.pathname, location.search);
  // Google sign-in can only return to an allow-listed path, so the login page
  // marks its default destination with home=1 and the role home takes over here.
  const wantsHome = location.pathname === '/practice' && new URLSearchParams(location.search).get('home') === '1';
  useEffect(() => {
    if (!target || wantsHome) {
      announced.current = '';
      return;
    }
    if (!user) return;
    const key = `${location.pathname}${location.search}|${user.role}`;
    if (announced.current === key) return;
    announced.current = key;
    toast.info(`That page isn't part of the ${labelForRole(user.role)} workspace`);
  }, [target, wantsHome, user, toast, location.pathname, location.search]);
  if (loading) return <div className="screen-status" role="status">Loading your workspace…</div>;
  if (!user) return <Navigate replace to="/login" state={{ next: location.pathname + location.search }} />;
  if (wantsHome) return <Navigate replace to={roleHome(user.role)} />;
  if (target) return <Navigate replace to={target} />;
  return children;
}

/** `/` and the brand mark both land on the role's own home page. */
function HomeRedirect() {
  const { user, loading } = useSession();
  if (loading) return <div className="screen-status" role="status">Loading your workspace…</div>;
  return <Navigate replace to={roleHome(user?.role)} />;
}

function AccountLayout({ children }: { children: ReactNode }) {
  return <div className="login-page">
    <PublicAnnouncement />
    <header className="login-header"><Brand /><ThemeButton /></header>
    <main className="login-main"><div className="login-card">{children}</div></main>
    <LegalLinks />
  </div>;
}

function Login({ signup = false }: { signup?: boolean }) {
  const { user, loading, login } = useSession();
  const location = useLocation();
  const [params] = useSearchParams();
  const state = location.state as { next?: string } | null;
  const requested = state?.next && /^\/(practice(?:\/|\?|$)|solve\/|account(?:\?|$))/.test(state.next) ? state.next : '';
  // Bare /practice is the signed-out default, not an explicit deep link: after
  // a successful sign-in each role still lands on its own home page.
  const explicitNext = requested && !/^\/practice\/?$/.test(requested) ? requested : '';
  const next = explicitNext || roleHome(user?.role);
  const googleNext = explicitNext || '/practice?home=1';
  const [busy, setBusy] = useState(false);
  const loginFormRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState('');
  const { options: authOptions, error: optionsError, retry: retryOptions } = useAuthOptions();
  const [verificationSent, setVerificationSent] = useState(false);
  const [challenge, setChallenge] = useState<FirstLoginChallenge>();
  if (signup && authOptions?.signupEnabled === false) return <Navigate replace to="/login" />;
  if (user) return <Navigate to={next} replace />;
  if (challenge) return <AccountLayout><FirstLoginPassword token={challenge.resetToken} cancel={() => setChallenge(undefined)} /></AccountLayout>;
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      const email = String(form.get('email')), password = String(form.get('password'));
      if (signup) {
        const { data } = await api.post<{ verificationRequired: boolean }>('/auth/signup', { name: form.get('name'), email, password, referral: params.get('ref') || undefined });
        if (data.verificationRequired) {
          setVerificationSent(true);
          return;
        }
      }
      setChallenge(await login(email, password));
    }
    catch (problem) { setError(errorMessage(problem, 'Sign in failed. Try again.')); }
    finally { setBusy(false); }
  }
  return (
    <AccountLayout>
      <Code2 className="accent" size={24} aria-hidden="true" />
      <h1>{signup ? 'Create a practice account' : 'Sign in to practice'}</h1>
      <p className="muted">Write solutions, run examples, and track your submissions.</p>
      <a className="inline-link" href="/practice-reading/">Read public problems</a>
      <GoogleResult />
      {optionsError && <p className="error" role="alert">{optionsError} <button className="button" type="button" onClick={retryOptions}>Retry account options</button></p>}
      {verificationSent ? <p role="status">Check your inbox for a verification link.</p> : <form ref={loginFormRef} className="login-form" onSubmit={onSubmit}>
        {signup && <label>Name<input name="name" required minLength={2} maxLength={100} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="username" placeholder="student@practice.test" /></label>
        <label>Password<input name="password" type="password" required minLength={signup ? 12 : undefined} autoComplete={signup ? "new-password" : "current-password"} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy || loading || (signup && authOptions?.signupEnabled !== true)} type="submit">{busy ? (signup ? 'Creating account…' : 'Signing in…') : signup ? 'Create account' : 'Sign in'}<ArrowRight size={16} /></button>
      </form>}
      {!signup && !verificationSent && <DemoAccounts formRef={loginFormRef} />}
      {authOptions?.googleEnabled && !verificationSent && <a className="button login-option"
        href={api.getUri({ url: '/auth/google/start', params: { next: googleNext, referral: params.get('ref') || undefined } })}>
        Continue with Google
      </a>}
      {(signup || authOptions?.signupEnabled) && <Link className="inline-link login-option" state={location.state} to={signup ? '/login' : '/signup'}>{signup ? 'Back to sign in' : 'Create a practice account'}</Link>}
      {authOptions?.accountEmailEnabled && (!signup || verificationSent) && <div className="inline-controls login-option">
        {!signup && <Link className="inline-link" to="/forgot-password">Forgot password?</Link>}
        <Link className="inline-link" to="/resend-verification">Resend verification email</Link>
      </div>}
    </AccountLayout>
  );
}

export function App() {
  return <Routes>
    <Route path="/" element={<HomeRedirect />} />
    <Route path="/login" element={<Login key="login" />} />
    <Route path="/signup" element={<Login key="signup" signup />} />
    <Route path="/account" element={<SignedIn><Shell><SignInMethods /></Shell></SignedIn>} />
    <Route path="/account/profile" element={<SignedIn><Shell><AccountProfile /></Shell></SignedIn>} />
    <Route path="/verify-email" element={<AccountLayout><AccountLinkForm key="verify" mode="verify-email" /></AccountLayout>} />
    <Route path="/resend-verification" element={<AccountLayout><AccountLinkForm key="resend" mode="resend-verification" /></AccountLayout>} />
    <Route path="/forgot-password" element={<AccountLayout><AccountLinkForm key="forgot" mode="forgot-password" /></AccountLayout>} />
    <Route path="/reset-password" element={<AccountLayout><AccountLinkForm key="reset" mode="reset-password" /></AccountLayout>} />
    <Route path="/privacy" element={<AccountLayout><Privacy /></AccountLayout>} />
    <Route path="/terms" element={<AccountLayout><Terms /></AccountLayout>} />
    <Route path="/practice/admin/*" element={<SignedIn><Shell><Suspense fallback={<div className="screen-status" role="status">Loading administration...</div>}><AdminConsole /></Suspense></Shell></SignedIn>} />
    <Route path="/practice/*" element={<WorkspaceRoutes privatePage={(page) => <SignedIn><Shell>{page}</Shell></SignedIn>} />} />
    <Route path="/dashboard" element={<Navigate replace to="/practice/dashboard" />} />
    <Route path="/certifications" element={<Navigate replace to="/practice/certifications" />} />
    <Route path="/verify/:id" element={<VerifyCertificate />} />
    <Route path="/club" element={<Navigate replace to="/practice/competitions" />} />
    <Route path="/club/leaderboard" element={<Navigate replace to="/practice/leaderboard" />} />
    <Route path="/leaderboard" element={<Navigate replace to="/practice/leaderboard" />} />
    <Route path="/solve/:slug" element={<SignedIn><Shell><Suspense fallback={<div className="screen-status">Loading the editor…</div>}><Solver /></Suspense></Shell></SignedIn>} />
    <Route path="/student/practice" element={<Navigate replace to="/practice" />} />
    <Route path="/student/problems" element={<Navigate replace to="/practice" />} />
    <Route path="*" element={<main className="screen-status"><p>Page not found.</p><Link className="accent" to="/practice">Back to Practice Problems</Link></main>} />
  </Routes>;
}
