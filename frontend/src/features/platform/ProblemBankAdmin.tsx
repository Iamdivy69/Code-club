import { useState } from 'react';
import { Code2 } from 'lucide-react';
import { api, errorMessage } from '../../app/api';
import { ActionForm } from './ActionForm';
import { useResource } from './resource';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';

const path = '/practice/admin/problems';
type BankProblem = {
  title: string; slug: string; topic: string; isPublished: boolean; contestOnly: boolean;
  teacherPrivate: boolean; owner?: { name: string; email: string } | null;
};
const template = {
  slug: 'example-problem', title: 'Example problem', topic: 'Arrays', difficulty: 'EASY',
  description: 'Return the first element of a nonempty array.', contestOnly: false,
  functionName: 'first', parameterOrder: ['values'],
  starters: { javascript: 'function first(values) {\n  // Write your solution.\n}' },
  visible: [{ input: { values: [1, 4] }, expected: 1 }], hidden: [{ input: { values: [8] }, expected: 8 }],
};

export function ProblemBankAdmin() {
  const bank = useResource<{ problems: BankProblem[] }>(path);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string>();
  async function update(row: BankProblem) {
    if (pending) return;
    setPending(row.slug); setError(''); setMessage('');
    const target = path + '/' + encodeURIComponent(row.slug);
    try {
      if (row.teacherPrivate) await api.put(target + '/approve');
      else await api.put(target + '/publish', { published: !row.isPublished });
      bank.reload();
      setMessage(row.teacherPrivate ? 'Teacher problem approved.' : 'Catalogue updated.');
    }
    catch (failure) { setError(errorMessage(failure, row.teacherPrivate ? 'Could not approve this problem.' : 'Could not update publishing state.')); }
    finally { setPending(undefined); }
  }

  return <>
    <section className="cc-card admin-panel" data-testid="problem-bank-admin">
      <div className="admin-panel__head">
        <div>
          <h2><Code2 size={18} aria-hidden="true" /> Problem catalogue</h2>
          <p>Approve teacher submissions and publish or unpublish catalogue problems.</p>
        </div>
        <Badge tone="neutral" size="sm">{bank.data?.problems.length ?? '—'} problems</Badge>
      </div>
      {bank.data?.problems.map((row) => <div className="feature-row" key={row.slug}>
        <div>
          <strong>{row.title}</strong>
          <p className="muted">{row.topic}</p>
          <div className="admin-tags">
            <Badge tone={row.teacherPrivate ? 'warning' : row.isPublished ? 'success' : 'neutral'} size="sm">
              {row.teacherPrivate ? 'Pending approval' : row.isPublished ? 'Published' : 'Draft'}
            </Badge>
            {row.contestOnly && <Badge tone="violet" size="sm">Contest only</Badge>}
          </div>
          {row.owner && <p className="muted">{row.owner.name} ({row.owner.email})</p>}
        </div>
        <Button size="sm" variant={row.teacherPrivate || !row.isPublished ? 'primary' : 'secondary'} disabled={!!pending} onClick={() => void update(row)}>
          {row.teacherPrivate ? 'Approve' : row.isPublished ? 'Unpublish' : 'Publish'}
        </Button>
      </div>)}
      {!bank.data && !bank.error && <p role="status">Loading problem catalogue…</p>}
      {bank.data?.problems.length === 0 && <p className="muted">No problems in the catalogue yet.</p>}
      {(error || bank.error) && <p className="error" role="alert">{error || bank.error}</p>}
      {message && <p className="admin-note admin-note--success" role="status">{message}</p>}
    </section>
    <ActionForm submit="Save as draft" onDone={bank.reload} action={async (form) => {
      let spec: unknown;
      try { spec = JSON.parse(String(form.get('spec'))); }
      catch { throw new SyntaxError('Enter valid problem JSON.'); }
      await api.post(path, spec);
    }}>
      <h2>Import a problem</h2>
      <p className="muted">Set contestOnly to true for a problem reserved for scheduled contests.</p>
      <label>Problem JSON<textarea name="spec" className="font-mono" rows={18} maxLength={350000} required defaultValue={JSON.stringify(template, null, 2)} /></label>
    </ActionForm>
  </>;
}
