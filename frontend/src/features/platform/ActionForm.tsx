import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { errorMessage } from '../../app/api';

export function ActionForm({ children, action, submit, onDone }: {
  children: ReactNode;
  action(form: FormData): Promise<void>;
  submit: string;
  onDone?(): void;
}) {
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setFailed(false);
    setMessage('');
    setBusy(true);
    try { await action(form); element.reset(); onDone?.(); setMessage('Saved.'); }
    catch (reason) { setFailed(true); setMessage(errorMessage(reason, reason instanceof SyntaxError ? 'Enter valid JSON.' : 'The change could not be saved.')); }
    finally { setBusy(false); }
  }
  return <form className="feature-card feature-form" onSubmit={handle}>
    {children}
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : submit}</button>
    {message && <p className={failed ? "error" : "muted"} role={failed ? "alert" : "status"}>{message}</p>}
  </form>;
}
