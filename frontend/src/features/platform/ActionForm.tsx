import { Fragment, useState } from 'react';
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
  const [generation, setGeneration] = useState(0);
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFailed(false);
    setMessage('');
    setBusy(true);
    try {
      await action(form);
      // Remount fields instead of calling form.reset(): controlled selects keep their React value,
      // while uncontrolled inputs still clear.
      setGeneration((value) => value + 1);
      onDone?.();
      setMessage('Saved.');
    }
    catch (reason) { setFailed(true); setMessage(errorMessage(reason, reason instanceof SyntaxError ? 'Enter valid JSON.' : 'The change could not be saved.')); }
    finally { setBusy(false); }
  }
  return <form className="feature-card feature-form" onSubmit={handle}>
    <Fragment key={generation}>{children}</Fragment>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : submit}</button>
    {message && <p className={failed ? "error" : "muted"} role={failed ? "alert" : "status"}>{message}</p>}
  </form>;
}
