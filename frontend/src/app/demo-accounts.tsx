import type { RefObject } from 'react';

interface DemoAccount { label: string; email: string; password: string }

// Local testing aid. The account list lives in the git-ignored demo-accounts.local.json and is only
// bundled by the Vite development server: production builds tree-shake this to an empty list.
const files = import.meta.env.DEV
  ? import.meta.glob<{ default: DemoAccount[] }>('./demo-accounts.local.json', { eager: true })
  : {};
const accounts: DemoAccount[] = Object.values(files)[0]?.default ?? [];

export function DemoAccounts({ formRef }: { formRef: RefObject<HTMLFormElement | null> }) {
  if (!import.meta.env.DEV || accounts.length === 0) return null;
  const fill = (account: DemoAccount) => {
    const form = formRef.current;
    if (!form) return;
    const email = form.elements.namedItem('email') as HTMLInputElement | null;
    const password = form.elements.namedItem('password') as HTMLInputElement | null;
    if (email) email.value = account.email;
    if (password) password.value = account.password;
    form.querySelector<HTMLButtonElement>('button[type=submit]')?.focus();
  };
  return (
    <section className="demo-accounts" aria-label="Demo accounts (local testing only)">
      <p className="demo-accounts__title">Demo accounts <span>local testing only</span></p>
      <div className="demo-accounts__grid">
        {accounts.map((account) => (
          <button key={account.email} type="button" className="demo-accounts__button" data-testid={`demo-login-${account.label}`} onClick={() => fill(account)}>
            {account.label}
          </button>
        ))}
      </div>
    </section>
  );
}
