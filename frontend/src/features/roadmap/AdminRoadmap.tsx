import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Map as MapIcon, Search, Trash2 } from 'lucide-react';
import type { RoadmapAdminView, RoadmapProblemOption } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { DifficultyBadge } from '../../ui/Badge';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { IconButton } from '../../ui/IconButton';
import { EmptyState } from '../../ui/States';
import { useResource } from '../platform/resource';
import { AdminForm, SectionHeader } from '../admin/controls';

const base = '/practice/admin/roadmap';
type Move = { swapWith: string; direction: 'up' | 'down' };

function OrderButtons({ title, previous, next, busy, onMove }: {
  title: string;
  previous?: string;
  next?: string;
  busy: boolean;
  onMove(move: Move): void;
}) {
  return <span className="admin-order">
    <IconButton label={'Move ' + title + ' up'} size="sm" disabled={busy || !previous} onClick={() => previous && onMove({ swapWith: previous, direction: 'up' })}>
      <ArrowUp size={15} aria-hidden="true" />
    </IconButton>
    <IconButton label={'Move ' + title + ' down'} size="sm" disabled={busy || !next} onClick={() => next && onMove({ swapWith: next, direction: 'down' })}>
      <ArrowDown size={15} aria-hidden="true" />
    </IconButton>
  </span>;
}

export default function AdminRoadmap() {
  const view = useResource<RoadmapAdminView>(base);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const options = useResource<{ problems: RoadmapProblemOption[] }>(base + '/problem-options?q=' + encodeURIComponent(debounced));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<{ id: string; title: string }>();
  const [removeBusy, setRemoveBusy] = useState(false);

  async function change(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      await action();
      view.reload();
      options.reload();
      setNotice(success);
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not update the roadmap.'));
      throw reason;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    try {
      await change(() => api.delete(base + '/problems/' + removing.id), 'Problem removed from the roadmap.');
      setRemoving(undefined);
    } catch {
      // change() already surfaces the failure next to the editor; keep the dialog open to retry.
    } finally {
      setRemoveBusy(false);
    }
  }

  if (view.error) return <section className="admin-section">
    <SectionHeader title="Roadmap editor" description="The roadmap is the ordered learning path shown to students." />
    <p className="error" role="alert">{view.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={view.reload}>Retry</button></p>
  </section>;
  if (!view.data) return <section className="admin-section">
    <SectionHeader title="Roadmap editor" description="The roadmap is the ordered learning path shown to students." />
    <div className="admin-loading" role="status"><div className="admin-loading__row"><span className="cc-skeleton" style={{ width: '34%', height: 14 }} /><span className="cc-skeleton" style={{ width: '62%', height: 10 }} /></div><span className="sr-only">Loading the roadmap editor…</span></div>
  </section>;

  const { chapters, canReorderChapters } = view.data;
  return <section className="admin-section admin-roadmap" data-testid="admin-roadmap">
    <SectionHeader
      title="Roadmap editor"
      description="Order chapters and problems in the learning path students follow after the catalogue."
      meta={<Badge tone="neutral">{chapters.length} chapters</Badge>}
      actions={<Badge tone="accent" size="sm">{chapters.reduce((sum, chapter) => sum + chapter.problems.length, 0)} problems</Badge>}
    />

    <div className="admin-roadmap__grid">
      <div className="admin-roadmap__main">
        {chapters.length === 0 && <EmptyState icon={<MapIcon size={20} />} title="The roadmap is empty" description="Add a problem to create the first chapter entry. The default chapters appear after the roadmap is seeded." />}
        {chapters.map((chapter, index) => <section className="cc-card admin-chapter" key={chapter.id}>
          <header className="admin-chapter__head">
            <span className="admin-chapter__index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <div className="admin-chapter__copy">
              <h3>{chapter.title}</h3>
              <p>{chapter.problems.length} {chapter.problems.length === 1 ? 'problem' : 'problems'}</p>
            </div>
            {canReorderChapters && <OrderButtons
              title={chapter.title}
              previous={chapters[index - 1]?.id}
              next={chapters[index + 1]?.id}
              busy={busy}
              onMove={(move) => void change(() => api.patch(base + '/chapters/' + chapter.id + '/order', move), 'Chapter order saved.').catch(() => undefined)}
            />}
          </header>
          <div className="admin-chapter__rows">
            {chapter.problems.length === 0 && <p className="admin-chapter__empty">No problems in this chapter yet.</p>}
            {chapter.problems.map((item, position) => <div className="admin-chapter__row" key={item.id}>
              <span className="admin-chapter__order" aria-hidden="true">{position + 1}</span>
              <div className="admin-chapter__problem">
                <strong>{item.problem.title}</strong>
                <span><Badge tone="neutral" size="sm">{item.problem.topic}</Badge><DifficultyBadge difficulty={item.problem.difficulty} /></span>
              </div>
              <div className="admin-chapter__row-actions">
                <OrderButtons
                  title={item.problem.title}
                  previous={chapter.problems[position - 1]?.id}
                  next={chapter.problems[position + 1]?.id}
                  busy={busy}
                  onMove={(move) => void change(() => api.patch(base + '/problems/' + item.id + '/order', move), 'Problem order saved.').catch(() => undefined)}
                />
                <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} disabled={busy} aria-label={'Remove ' + item.problem.title} onClick={() => setRemoving({ id: item.id, title: item.problem.title })}>Remove</Button>
              </div>
            </div>)}
          </div>
        </section>)}
      </div>

      <aside className="admin-roadmap__side">
        {chapters.length === 0
          ? <div className="cc-card admin-panel"><p className="muted">Set up the default roadmap before adding problems.</p></div>
          : <AdminForm
            title="Add a roadmap problem"
            description="Find a judged problem from the published catalogue, then place it in a chapter."
            submit="Add problem"
            testId="roadmap-add-form"
            action={async (fields) => {
              const chapterId = fields.get('chapter');
              const slug = fields.get('problem');
              if (!chapterId || !slug) throw new Error('Choose a problem and a chapter.');
              await change(() => api.post(base + '/chapters/' + chapterId + '/problems', { slug }), 'Problem added to the roadmap.');
            }}
          >
            <label>Find a judged problem
              <span className="admin-search-wrap">
                <Search size={15} aria-hidden="true" />
                <input type="search" maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the catalogue" />
              </span>
            </label>
            {options.error && <p className="error" role="alert">{options.error} <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={options.reload}>Retry</button></p>}
            <label>Problem
              <select name="problem" required key={debounced} disabled={!options.data?.problems.length} defaultValue="">
                <option value="">{options.data ? 'Choose a problem' : 'Loading problems…'}</option>
                {options.data?.problems.map((problem) => <option key={problem.id} value={problem.slug}>{problem.title} ({problem.topic})</option>)}
              </select>
            </label>
            <label>Chapter
              <select name="chapter" required defaultValue="">
                <option value="">Choose a chapter</option>
                {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
              </select>
            </label>
            {options.data?.problems.length === 0 && <p className="admin-field-help">No eligible problems match this search.</p>}
          </AdminForm>}

        {failure && <p className="admin-note admin-note--danger" role="alert">{failure}</p>}
        {notice && <p className="admin-note admin-note--success" role="status">{notice}</p>}
        <div className="cc-card admin-panel admin-roadmap__legend">
          <h3><MapIcon size={15} aria-hidden="true" /> Editor notes</h3>
          <p>Problems must already be published to appear in the picker. Reordering writes immediately; there is no draft state.</p>
        </div>
      </aside>
    </div>

    <Dialog
      open={Boolean(removing)}
      onClose={() => { if (!removeBusy) setRemoving(undefined); }}
      title="Remove this problem?"
      description="The problem stays in the catalogue; only its roadmap placement is removed."
      size="sm"
      dismissible={!removeBusy}
      footer={<>
        <Button variant="ghost" onClick={() => setRemoving(undefined)} disabled={removeBusy}>Cancel</Button>
        <Button variant="danger" loading={removeBusy} onClick={() => void remove()}>Remove problem</Button>
      </>}
    >
      {removing && <p className="admin-dialog-count"><strong>{removing.title}</strong></p>}
    </Dialog>
  </section>;
}
