import { useState, type FormEvent } from 'react';
import { errorMessage } from './api';
import { useSession } from './session';

export function FirstLoginPassword({ token, cancel }: { token: string; cancel(): void }) {
  const { completeFirstLogin } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password'));
    if (password !== fields.get('confirmation')) {
      setError('The passwords must match.');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError('Use a password of at most 72 UTF-8 bytes.');
      return;
    }
    setError('');
    setBusy(true);
    try { await completeFirstLogin(token, password); }
    catch (reason) { setError(errorMessage(reason, 'Could not update your password.')); }
    finally { setBusy(false); }
  }

  return <>
    <h1>Set a new password</h1>
    <p className="muted">Choose a different password with at least 12 characters to finish signing in.</p>
    <form className="login-form" onSubmit={submit}>
      <label>New password<input name="password" required minLength={12} maxLength={72} type="password" autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" required minLength={12} maxLength={72} type="password" autoComplete="new-password" /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="button primary" disabled={busy}>{busy ? 'Updating password...' : 'Set password and sign in'}</button>
      <button type="button" className="button" disabled={busy} onClick={cancel}>Back to sign in</button>
    </form>
  </>;
}
