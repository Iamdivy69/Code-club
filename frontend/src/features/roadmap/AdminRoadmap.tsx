import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { RoadmapAdminView, RoadmapProblemOption } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useResource } from '../platform/resource';
import './roadmap.css';

const base = '/practice/admin/roadmap';
type Move = { swapWith: string; direction: 'up' | 'down' };

function OrderButtons({ title, previous, next, busy, onMove }: {
  title: string; previous?: string; next?: string; busy: boolean; onMove(move: Move): void;
}) {
  return <span className="roadmap-order">
    <button className="button" disabled={busy || !previous} aria-label={'Move ' + title + ' up'}
      onClick={() => previous && onMove({ swapWith: previous, direction: 'up' })}><ArrowUp size={15} aria-hidden="true" /></button>
    <button className="button" disabled={busy || !next} aria-label={'Move ' + title + ' down'}
      onClick={() => next && onMove({ swapWith: next, direction: 'down' })}><ArrowDown size={15} aria-hidden="true" /></button>
  </span>;
}

export default function AdminRoadmap() {
  const view = useResource<RoadmapAdminView>(base);
  const [query, setQuery] = useState('');
  const options = useResource<{ problems: RoadmapProblemOption[] }>(base + '/problem-options?q=' + encodeURIComponent(query));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');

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
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const chapterId = form.get('chapter');
    const slug = form.get('problem');
    if (chapterId && slug) void change(() => api.post(base + '/chapters/' + chapterId + '/problems', { slug }), 'Problem added to the roadmap.');
  }

  if (view.error) return <p className="error" role="alert">{view.error} <button className="button" onClick={view.reload}>Retry</button></p>;
  if (!view.data) return <p role="status">Loading the roadmap editor...</p>;
  const { chapters, canReorderChapters } = view.data;
  return <div className="feature-page roadmap-page">
    <section className="feature-card">
      <h2>Add a roadmap problem</h2>
      {chapters.length === 0 ? <p className="muted">Set up the default roadmap before adding problems.</p> : <form className="feature-page" onSubmit={add}>
        <label>Find a judged problem<input type="search" maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {options.error && <p className="error" role="alert">{options.error} <button type="button" className="button" onClick={options.reload}>Retry</button></p>}
        <div className="field-grid">
          <label>Problem<select name="problem" required key={query} disabled={!options.data?.problems.length} defaultValue="">
            <option value="">{options.data ? 'Choose a problem' : 'Loading problems...'}</option>
            {options.data?.problems.map((problem) => <option key={problem.id} value={problem.slug}>{problem.title} ({problem.topic})</option>)}
          </select></label>
          <label>Chapter<select name="chapter" required defaultValue=""><option value="">Choose a chapter</option>
            {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
          </select></label>
        </div>
        {options.data?.problems.length === 0 && <p className="muted">No eligible problems match this search.</p>}
        <div><button className="button primary" disabled={busy || !options.data?.problems.length}>Add problem</button></div>
      </form>}
    </section>
    {failure && <p className="error" role="alert">{failure}</p>}
    {notice && <p role="status">{notice}</p>}
    {chapters.map((chapter, index) => <section className="feature-card" key={chapter.id}>
      <div className="feature-row"><h2>{chapter.title}</h2>
        {canReorderChapters && <OrderButtons title={chapter.title} previous={chapters[index - 1]?.id} next={chapters[index + 1]?.id} busy={busy}
          onMove={(move) => void change(() => api.patch(base + '/chapters/' + chapter.id + '/order', move), 'Chapter order saved.')} />}
      </div>
      {!chapter.problems.length && <p className="muted">No editable problems in this chapter.</p>}
      {chapter.problems.map((item, index) => <div className="feature-row" key={item.id}>
        <strong>{item.problem.title}</strong>
        <div className="inline-controls">
          <OrderButtons title={item.problem.title} previous={chapter.problems[index - 1]?.id} next={chapter.problems[index + 1]?.id} busy={busy}
            onMove={(move) => void change(() => api.patch(base + '/problems/' + item.id + '/order', move), 'Problem order saved.')} />
          <button className="button" disabled={busy} aria-label={'Remove ' + item.problem.title} onClick={() => {
            if (window.confirm('Remove ' + item.problem.title + ' from this chapter?')) {
              void change(() => api.delete(base + '/problems/' + item.id), 'Problem removed from the roadmap.');
            }
          }}>Remove</button>
        </div>
      </div>)}
    </section>)}
  </div>;
}
