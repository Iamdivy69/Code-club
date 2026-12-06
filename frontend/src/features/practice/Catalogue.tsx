import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark, CheckCircle2, ChevronRight, Circle, CircleDot, Code2, FilterX, Play, Search, Shuffle,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Difficulty, PracticeLanguage, ProblemSummary } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useSession } from '../../app/session';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn, SortState } from '../../ui/DataTable';
import { Badge, DifficultyBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { Pagination } from '../../ui/Pagination';
import { PageHeader } from '../../ui/PageHeader';
import { ProgressBar, ProgressRing } from '../../ui/Progress';
import { EmptyState, ErrorState } from '../../ui/States';
import { Skeleton } from '../../ui/Skeleton';
import './practice.css';

export { DifficultyBadge };

export const practiceLanguageLabels = {
  javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java', cpp: 'C++', c: 'C',
} satisfies Record<PracticeLanguage, string>;

const difficultyRank: Record<Difficulty, number> = { EASY: 0, MEDIUM: 1, HARD: 2 };
const pageSize = 20;

const statusCopy = {
  SOLVED: { label: 'Solved', icon: CheckCircle2, className: 'is-solved' },
  ATTEMPTED: { label: 'Attempted', icon: CircleDot, className: 'is-attempted' },
  NOT_STARTED: { label: 'Not started', icon: Circle, className: 'is-idle' },
} as const;

type Progress = { solved: number; total: number; easy: [number, number]; medium: [number, number]; hard: [number, number] };

function summarise(problems: ProblemSummary[] | null): Progress | null {
  if (!problems) return null;
  const bucket = (difficulty: Difficulty): [number, number] => {
    const rows = problems.filter((item) => item.difficulty === difficulty);
    return [rows.filter((item) => item.status === 'SOLVED').length, rows.length];
  };
  return {
    solved: problems.filter((item) => item.status === 'SOLVED').length,
    total: problems.length,
    easy: bucket('EASY'),
    medium: bucket('MEDIUM'),
    hard: bucket('HARD'),
  };
}

function StatusMark({ status }: { status: ProblemSummary['status'] }) {
  const copy = statusCopy[status];
  const Icon = copy.icon;
  return (
    <span className={'problems-status ' + copy.className} title={copy.label}>
      <Icon size={17} aria-hidden="true" />
      <span className="sr-only">{copy.label}</span>
    </span>
  );
}

function ProgressSummary({ progress }: { progress: Progress }) {
  const metric = (label: string, value: [number, number], tone: 'success' | 'warning' | 'danger') => (
    <div className="problems-progress__metric">
      <div className="problems-progress__metric-head">
        <span>{label}</span>
        <span className="problems-progress__count">{value[0]}<span aria-hidden="true"> / </span><span className="sr-only"> of </span>{value[1]}</span>
      </div>
      <ProgressBar value={value[0]} max={Math.max(value[1], 1)} label={`${label} solved`} tone={tone} />
    </div>
  );
  return (
    <section className="problems-progress" aria-label="Solved progress" data-testid="catalogue-progress">
      <div className="problems-progress__ring">
        <ProgressRing
          value={progress.solved}
          max={Math.max(progress.total, 1)}
          size={116}
          stroke={9}
          label={`${progress.solved} of ${progress.total} problems solved`}
          tone="accent"
        >
          <span className="problems-progress__ring-value">{progress.solved}</span>
          <span className="problems-progress__ring-max">/ {progress.total}</span>
        </ProgressRing>
        <div className="problems-progress__ring-copy">
          <strong>Problems solved</strong>
          <span>{progress.solved === progress.total && progress.total > 0 ? 'Catalogue cleared' : progress.solved === 0 ? 'Your first solve starts here' : 'Keep the streak moving'}</span>
        </div>
      </div>
      <div className="problems-progress__metrics">
        {metric('Easy', progress.easy, 'success')}
        {metric('Medium', progress.medium, 'warning')}
        {metric('Hard', progress.hard, 'danger')}
      </div>
    </section>
  );
}

function ProgressSkeleton() {
  return (
    <section className="problems-progress" aria-hidden="true">
      <div className="problems-progress__ring">
        <Skeleton width={116} height={116} radius="full" />
        <div className="problems-progress__ring-copy">
          <Skeleton width={120} height={13} />
          <Skeleton width={160} height={11} />
        </div>
      </div>
      <div className="problems-progress__metrics">
        {[0, 1, 2].map((index) => <div className="problems-progress__metric" key={index}><Skeleton width="60%" height={12} /><Skeleton width="100%" height={6} /></div>)}
      </div>
    </section>
  );
}

export function Catalogue() {
  const { user } = useSession();
  const learner = user?.role === 'STUDENT';
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [problems, setProblems] = useState<ProblemSummary[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [sort, setSort] = useState<SortState | null>(null);
  const search = params.get('q') ?? '';
  const difficulty = params.get('difficulty') ?? '';
  const state = params.get('status') ?? '';
  const savedOnly = params.get('saved') === '1';
  const topic = params.get('topic') ?? '';
  const language = params.get('language') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const availableLanguages = useMemo(() => [...new Set(problems?.flatMap((problem) => problem.languages ?? []) ?? [])].sort(), [problems]);
  const topics = useMemo(() => [...new Set(problems?.map((problem) => problem.topic) ?? [])].sort((a, b) => a.localeCompare(b)), [problems]);
  const progress = useMemo(() => learner ? summarise(problems) : null, [problems, learner]);
  const results = useMemo(() => problems?.filter((item) => (
    (item.title + ' ' + item.topic).toLowerCase().includes(search.trim().toLowerCase()) &&
    (!difficulty || item.difficulty === difficulty) &&
    (!state || item.status === state) && (!language || item.languages?.some((value) => value === language)) && (!savedOnly || item.saved) && (!topic || item.topic === topic)
  )) ?? null, [problems, search, difficulty, state, language, savedOnly, topic]);
  const totalPages = Math.max(1, Math.ceil((results?.length ?? 0) / pageSize));
  const currentPage = Math.min(page, totalPages);
  const sortedResults = useMemo(() => {
    if (!results || !sort) return results;
    const sortValue = (row: ProblemSummary): string | number => {
      if (sort.key === 'difficulty') return difficultyRank[row.difficulty];
      if (sort.key === 'topic') return row.topic;
      return row.title;
    };
    return [...results].sort((a, b) => {
      const left = sortValue(a);
      const right = sortValue(b);
      const order = typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
      return sort.direction === 'asc' ? order : -order;
    });
  }, [results, sort]);
  const pageRows = useMemo(() => sortedResults?.slice((currentPage - 1) * pageSize, currentPage * pageSize) ?? null, [sortedResults, currentPage]);
  const hasFilters = Boolean(search || difficulty || state || language || savedOnly || topic);

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ problems: ProblemSummary[] }>('/practice/problems', { signal: controller.signal }).then(({ data }) => {
      setProblems(data.problems);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(reason, 'Could not load the problem catalogue.'));
    });
    return () => controller.abort();
  }, [retry]);

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  }

  function goPage(next: number) {
    const nextParams = new URLSearchParams(params);
    if (next > 1) nextParams.set('page', String(next));
    else nextParams.delete('page');
    setParams(nextParams, { replace: true });
  }

  function clearFilters() {
    setParams(new URLSearchParams(), { replace: true });
  }

  function pickOne() {
    if (!problems?.length) return;
    const pool = problems.filter((item) => item.status !== 'SOLVED');
    const candidates = pool.length ? pool : problems;
    const target = candidates[Math.floor(Math.random() * candidates.length)];
    navigate('/practice/solve/' + encodeURIComponent(target.slug));
  }

  const columns: DataColumn<ProblemSummary>[] = [
    ...(learner ? [{
      key: 'status',
      header: <span className="sr-only">Status</span>,
      width: '54px',
      align: 'center' as const,
      render: (row: ProblemSummary) => <StatusMark status={row.status} />,
    }] : []),
    {
      key: 'title',
      header: 'Problem',
      sortable: true,
      sortValue: (row) => row.title,
      render: (row) => (
        <span className="problems-title">
          <Link className="problems-title__link" to={'/practice/solve/' + encodeURIComponent(row.slug)} data-testid={`problem-link-${row.slug}`}>{row.title}</Link>
          <span className="problems-title__meta">
            <span>{row.topic}</span>
            <span className="problems-title__difficulty"><DifficultyBadge difficulty={row.difficulty} /></span>
            {row.executionPending && <Badge tone="neutral" size="sm">Read &amp; edit</Badge>}
            {learner && row.saved && <Bookmark size={12} aria-label="Saved" className="problems-title__saved" />}
          </span>
        </span>
      ),
    },
    {
      key: 'difficulty',
      header: 'Difficulty',
      width: '120px',
      sortable: true,
      sortValue: (row) => difficultyRank[row.difficulty],
      render: (row) => <DifficultyBadge difficulty={row.difficulty} />,
    },
    {
      key: 'topic',
      header: 'Topic',
      width: '180px',
      sortable: true,
      sortValue: (row) => row.topic,
      render: (row) => <span className="problems-topic">{row.topic}</span>,
    },
    {
      key: 'languages',
      header: 'Languages',
      width: '200px',
      render: (row) => (
        <span className="problems-languages">
          {(row.languages ?? []).slice(0, 3).map((key) => <span className="problems-language" key={key}>{practiceLanguageLabels[key]}</span>)}
          {(row.languages?.length ?? 0) > 3 && <span className="problems-language problems-language--more">+{(row.languages?.length ?? 0) - 3}</span>}
          {!row.languages?.length && <span className="muted">—</span>}
        </span>
      ),
    },
    {
      key: 'go',
      header: <span className="sr-only">Open</span>,
      width: '44px',
      align: 'end',
      render: () => <ChevronRight size={17} aria-hidden="true" className="problems-row-arrow" />,
    },
  ];

  return (
    <main className="problems-page" data-testid="problem-catalogue">
      <PageHeader
        title={learner ? 'Practice Problems' : 'Problem library'}
        subtitle={learner
          ? 'A judged catalogue for interview prep. Write a solution, run the examples, then submit for the hidden tests.'
          : 'Browse the published catalogue and open a problem to try it while you pick it for an exam.'}
        actions={(
          <>
            <Button variant="secondary" icon={<Code2 size={16} />} onClick={() => navigate('/practice/compiler')}>Open compiler</Button>
            <Button variant="primary" icon={<Shuffle size={16} />} onClick={pickOne} disabled={!problems?.length} data-testid="pick-one">{learner ? 'Pick one' : 'Try a problem'}</Button>
          </>
        )}
      />

      {learner && (progress ? <ProgressSummary progress={progress} /> : !error ? <ProgressSkeleton /> : null)}
      {!results && !error && <p className="sr-only" role="status">Loading problems…</p>}

      <section className="problems-toolbar" aria-label="Problem filters" data-testid="catalogue-filters">
        <Input
          className="problems-toolbar__search"
          label="Search problems"
          hideLabel
          icon={<Search size={16} />}
          placeholder="Search by title or topic"
          value={search}
          onChange={(event) => filter('q', event.target.value)}
          inputSize="sm"
          data-testid="catalogue-search"
        />
        <Select label="Difficulty" hideLabel value={difficulty} onChange={(event) => filter('difficulty', event.target.value)} data-testid="filter-difficulty">
          <option value="">All difficulties</option><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option>
        </Select>
        <Select label="Topic" hideLabel value={topic} onChange={(event) => filter('topic', event.target.value)} data-testid="filter-topic">
          <option value="">All topics</option>{topics.map((item) => <option key={item}>{item}</option>)}
        </Select>
        <Select label="Language" hideLabel value={language} onChange={(event) => filter('language', event.target.value)} data-testid="filter-language">
          <option value="">All languages</option>{availableLanguages.map((key) => <option key={key} value={key}>{practiceLanguageLabels[key]}</option>)}
        </Select>
        {learner && <>
          <Select label="Progress" hideLabel value={state} onChange={(event) => filter('status', event.target.value)} data-testid="filter-status">
            <option value="">All progress</option><option value="NOT_STARTED">Not started</option><option value="ATTEMPTED">Attempted</option><option value="SOLVED">Solved</option>
          </Select>
          <Button
            variant={savedOnly ? 'primary' : 'secondary'}
            icon={<Bookmark size={15} fill={savedOnly ? 'currentColor' : 'none'} />}
            aria-pressed={savedOnly}
            onClick={() => filter('saved', savedOnly ? '' : '1')}
            data-testid="filter-saved"
          >
            Saved
          </Button>
        </>}
        {hasFilters && <Button variant="ghost" size="sm" icon={<FilterX size={15} />} onClick={clearFilters}>Clear</Button>}
      </section>

      {error ? (
        <ErrorState
          title="The catalogue could not load"
          message={error}
          onRetry={() => { setError(''); setRetry((value) => value + 1); }}
          data-testid="catalogue-error"
        />
      ) : results ? (
        <>
          <div className="problems-results-head">
            <p className="problems-results-count" role="status" aria-live="polite">
              {results.length === 0 ? 'No problems match these filters' : <>Showing <strong>{results.length}</strong> {results.length === 1 ? 'problem' : 'problems'}</>}
            </p>
            {results.length > pageSize && <span className="problems-page-count">Page {currentPage} of {totalPages}</span>}
          </div>
          <DataTable
            rows={pageRows ?? []}
            columns={columns}
            rowKey={(row) => row.id}
            caption={learner ? 'Practice problems' : 'Problem library'}
            loading={!pageRows}
            loadingRows={8}
            sort={sort}
            onSortChange={setSort}
            stickyHeader={false}
            className="problems-table"
            data-testid="catalogue-table"
            empty={(
              <EmptyState
                title={hasFilters ? 'No problems match these filters' : 'No problems yet'}
                description={hasFilters ? 'Try a different difficulty, topic or language, or clear the filters.' : learner ? 'The catalogue is empty. Check back after your teacher publishes problems.' : 'The library is empty. Publish problems from the problem bank to see them here.'}
                icon={<Play size={20} />}
                action={hasFilters ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
              />
            )}
            rowProps={(row) => ({ 'data-testid': `problem-row-${row.slug}` })}
          />
          <div className="problems-footer">
            <p>{learner ? 'Attempts are saved automatically. Submissions are judged for correctness.' : 'Open a problem to try it before you add it to an exam.'}</p>
            <Pagination page={currentPage} totalPages={totalPages} onPageChange={goPage} ariaLabel="Problem pages" />
          </div>
        </>
      ) : (
        <DataTable
          rows={[]}
          columns={columns}
          rowKey={(row) => row.id}
          caption={learner ? 'Practice problems' : 'Problem library'}
          loading
          loadingRows={8}
          className="problems-table"
        />
      )}
    </main>
  );
}
