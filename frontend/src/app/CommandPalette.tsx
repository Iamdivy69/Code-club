import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, FileCode2, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ProblemSummary } from '../../../shared/src/types/practice';
import { api, errorMessage } from './api';
import { useSession } from './session';
import { DifficultyBadge } from '../ui/Badge';
import { Kbd } from '../ui/Kbd';
import { Skeleton } from '../ui/Skeleton';
import { useNativeDialog } from '../ui/hooks';
import { cx } from '../ui/utils';
import { entryGroup, entryLabel, entryTo, searchablePages } from './nav';
import type { PageEntry, Role } from './nav';

interface PageResult {
  kind: 'page';
  id: string;
  label: string;
  to: string;
  group: string;
  icon: LucideIcon;
  description?: string;
}

interface ProblemResult {
  kind: 'problem';
  id: string;
  slug: string;
  title: string;
  topic: string;
  difficulty: ProblemSummary['difficulty'];
}

type Result = PageResult | ProblemResult;

export interface CommandPaletteProps {
  open: boolean;
  onOpen(): void;
  onClose(): void;
}

function asPageResult(entry: PageEntry, role?: Role): PageResult {
  return {
    kind: 'page',
    id: `page-${entry.id}`,
    label: entryLabel(entry, role),
    to: entryTo(entry, role),
    group: entryGroup(entry, role),
    icon: entry.icon,
    description: entry.keywords,
  };
}

/**
 * Ctrl/Cmd+K palette. Keyboard-initiated, so it opens instantly with no
 * animation. Problems load lazily; pages are always available even when the
 * problem endpoint is slow or unavailable.
 */
export function CommandPalette({ open, onOpen, onClose }: CommandPaletteProps) {
  const { user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useNativeDialog({ open, onClose, closeMs: 0, initialFocusRef: inputRef });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [problems, setProblems] = useState<ProblemSummary[] | null>(null);
  const [problemError, setProblemError] = useState('');

  const role = user?.role;
  const canBrowseProblems = role === 'STUDENT' || role === 'TEACHER';
  const pages = useMemo(
    () => searchablePages(role).map((entry) => asPageResult(entry, role)),
    [role],
  );

  useEffect(() => {
    function onGlobalKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Editors and form fields own Ctrl/Cmd+K while they have focus; only the already-open
      // palette may be dismissed from anywhere.
      if (!open) {
        const target = event.target instanceof Element ? event.target : null;
        if (event.defaultPrevented || target?.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], .monaco-editor')) return;
      }
      event.preventDefault();
      if (open) onClose();
      else onOpen();
    }
    document.addEventListener('keydown', onGlobalKey);
    return () => document.removeEventListener('keydown', onGlobalKey);
  }, [open, onOpen, onClose]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setProblemError('');
  }, [open]);

  useEffect(() => {
    if (!open || problems !== null || !canBrowseProblems) return;
    const controller = new AbortController();
    api.get<{ problems: ProblemSummary[] }>('/practice/problems', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setProblems(data.problems);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setProblemError(errorMessage(reason, 'Problems could not be loaded. Pages are still searchable.'));
      });
    return () => controller.abort();
  }, [open, problems, canBrowseProblems]);

  useEffect(() => {
    onClose();
    // Close the palette whenever the route changes (link selection included).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  const term = query.trim().toLowerCase();
  const pageResults = useMemo(() => {
    if (!term) return pages;
    return pages.filter((page) => `${page.label} ${page.group} ${page.description ?? ''}`.toLowerCase().includes(term));
  }, [pages, term]);
  const problemResults = useMemo<ProblemResult[]>(() => {
    if (!canBrowseProblems || !term || !problems) return [];
    return problems
      .filter((problem) => `${problem.title} ${problem.topic} ${problem.difficulty}`.toLowerCase().includes(term))
      .slice(0, 8)
      .map((problem) => ({
        kind: 'problem',
        id: `problem-${problem.id}`,
        slug: problem.slug,
        title: problem.title,
        topic: problem.topic,
        difficulty: problem.difficulty,
      }));
  }, [problems, term]);

  const flat = useMemo<Result[]>(() => [...pageResults, ...problemResults], [pageResults, problemResults]);
  const activeResult = flat[active];
  const activeId = activeResult ? `cc-command-option-${activeResult.id}` : undefined;

  useEffect(() => {
    if (active >= flat.length) setActive(Math.max(0, flat.length - 1));
  }, [active, flat.length]);

  useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function choose(result: Result) {
    onClose();
    if (result.kind === 'problem') navigate(`/practice/solve/${encodeURIComponent(result.slug)}`);
    else navigate(result.to);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((value) => (flat.length ? (value + 1) % flat.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((value) => (flat.length ? (value - 1 + flat.length) % flat.length : 0));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(Math.max(0, flat.length - 1));
    } else if (event.key === 'Enter' && activeResult) {
      event.preventDefault();
      choose(activeResult);
    }
  }

  if (typeof document === 'undefined') return null;

  const pagesByGroup = pageResults.reduce<Record<string, PageResult[]>>((groups, page) => {
    (groups[page.group] ??= []).push(page);
    return groups;
  }, {});

  return (
    <dialog
      ref={dialog.ref}
      className="cc-command"
      tabIndex={-1}
      aria-label="Search problems and pages"
      data-testid="command-palette"
      onCancel={dialog.onCancel}
      onClick={dialog.onBackdrop}
      onClose={dialog.onNativeClose}
    >
      <div className="cc-command__surface">
        <div className="cc-command__search">
          <Search size={18} aria-hidden="true" className="cc-command__search-icon" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="cc-command-results"
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label="Search problems and pages"
            autoComplete="off"
            spellCheck={false}
            placeholder={canBrowseProblems ? 'Search problems, topics and pages…' : 'Search pages…'}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
          />
          {query ? (
            <button type="button" className="cc-command__clear" aria-label="Clear search" onClick={() => { setQuery(''); setActive(0); inputRef.current?.focus(); }}>
              <X size={15} aria-hidden="true" />
            </button>
          ) : <Kbd className="cc-command__esc">Esc</Kbd>}
        </div>

        <div className="cc-command__results" id="cc-command-results" role="listbox" aria-label="Search results">
          {pageResults.length > 0 && Object.entries(pagesByGroup).map(([group, entries]) => (
            <div role="group" aria-labelledby={`cc-command-group-${group}`} key={group} className="cc-command__group">
              <div className="cc-command__group-title" id={`cc-command-group-${group}`}>{group}</div>
              {entries.map((page) => {
                const index = flat.findIndex((item) => item.id === page.id);
                const Icon = page.icon;
                return (
                  <button
                    key={page.id}
                    type="button"
                    id={`cc-command-option-${page.id}`}
                    role="option"
                    aria-selected={index === active}
                    tabIndex={-1}
                    className={cx('cc-command__option', index === active && 'cc-command__option--active')}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(page)}
                  >
                    <span className="cc-command__option-icon" aria-hidden="true"><Icon size={17} /></span>
                    <span className="cc-command__option-main">
                      <span className="cc-command__option-label">{page.label}</span>
                      <span className="cc-command__option-meta">{page.group}</span>
                    </span>
                    <ArrowRight size={14} aria-hidden="true" className="cc-command__option-arrow" />
                  </button>
                );
              })}
            </div>
          ))}

          {canBrowseProblems && term && (
            <div role="group" aria-labelledby="cc-command-group-problems" className="cc-command__group">
              <div className="cc-command__group-title" id="cc-command-group-problems">
                Problems
                {problems && <span className="cc-command__group-count">{problemResults.length} shown</span>}
              </div>
              {!problems && !problemError && Array.from({ length: 3 }, (_, index) => (
                <div className="cc-command__option cc-command__option--loading" key={`problem-skeleton-${index}`}>
                  <Skeleton width={30} height={30} radius="md" />
                  <Skeleton width={index === 2 ? '38%' : '55%'} height={12} />
                </div>
              ))}
              {problemError && <p className="cc-command__message" role="status">{problemError}</p>}
              {problemResults.map((problem) => {
                const index = flat.findIndex((item) => item.id === problem.id);
                return (
                  <button
                    key={problem.id}
                    type="button"
                    id={`cc-command-option-${problem.id}`}
                    role="option"
                    aria-selected={index === active}
                    tabIndex={-1}
                    className={cx('cc-command__option', index === active && 'cc-command__option--active')}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(problem)}
                  >
                    <span className="cc-command__option-icon" aria-hidden="true"><FileCode2 size={17} /></span>
                    <span className="cc-command__option-main">
                      <span className="cc-command__option-label">{problem.title}</span>
                      <span className="cc-command__option-meta">{problem.topic}</span>
                    </span>
                    <DifficultyBadge difficulty={problem.difficulty} />
                  </button>
                );
              })}
              {problems && !problemError && problemResults.length === 0 && (
                <p className="cc-command__message">No problems match “{query.trim()}”.</p>
              )}
            </div>
          )}

          {!term && <p className="cc-command__hint">{canBrowseProblems ? 'Type a problem title or topic. Pages are listed above.' : 'Type to filter the pages available to your role.'}</p>}
          {flat.length === 0 && canBrowseProblems && !problemError && !problems && (
            <p className="cc-command__message" role="status">Searching…</p>
          )}
          {flat.length === 0 && (!canBrowseProblems || problemError || problems) && (
            <p className="cc-command__message">No results for “{query.trim()}”. Try a different page name.</p>
          )}
        </div>

        <footer className="cc-command__footer">
          <span><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span><Kbd>↵</Kbd> open</span>
          <span><Kbd>esc</Kbd> close</span>
        </footer>
      </div>
    </dialog>
  );
}
