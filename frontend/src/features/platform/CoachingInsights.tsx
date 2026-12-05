import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { CoachingStatus } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { useResource } from './resource';
import './learner.css';

const path = '/practice/study/coaching';
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const labels = { strongestArea: 'Strongest area', weakestArea: 'Area to work on', nextStep: 'What to practice next', encouragement: 'Coach note' } as const;

export function CoachingInsights() {
  const { data, error, reload } = useResource<CoachingStatus>(path);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    if (!data?.retryAt) return;
    const timer = window.setTimeout(reload, Math.max(250, Date.parse(data.retryAt) - Date.now() + 250));
    return () => window.clearTimeout(timer);
  }, [data?.retryAt, reload]);

  async function generate() {
    setBusy(true);
    setFailure('');
    try {
      await api.post<CoachingStatus>(path, undefined, { timeout: 55_000 });
    } catch (reason) {
      setFailure(errorMessage(reason, 'Could not generate coaching.'));
    } finally {
      reload();
      setBusy(false);
    }
  }

  return <section className="learn-card feature-card" aria-labelledby="coaching-title">
    <div className="learn-section-head">
      <div>
        <h2 id="coaching-title"><Sparkles size={18} aria-hidden="true" /> AI coaching</h2>
        <p>A short read on what is working and what to practise next.</p>
      </div>
      <Badge tone="violet" size="sm">AI</Badge>
    </div>
    {(error || failure) && <p className="error" role="alert">{failure || error}</p>}
    {!data && !error && <p role="status" className="muted">Loading coaching…</p>}
    {data?.enabled && data.hasActivity && <>
      <p className="pf-note">Generating a note sends a summary of your practice counts, topics, and public exercises to the configured AI provider.</p>
      <div className="learn-inline">
        <Button variant="secondary" size="sm" disabled={busy || Boolean(data.retryAt)} onClick={() => void generate()}>
          {data.insights ? 'Refresh coaching' : 'Generate coaching'}
        </Button>
        {busy && <span role="status" className="muted">Generating coaching…</span>}
        {!busy && data.retryAt && <span className="muted">Available again at <time dateTime={data.retryAt}>{timestamp.format(new Date(data.retryAt))}</time>.</span>}
      </div>
    </>}
    {data?.enabled && !data.hasActivity && <p className="muted">Submit a solution to a public Practice problem to generate coaching.</p>}
    {data && !data.enabled && <p className="muted">AI coaching is unavailable until a provider is configured.</p>}
    {data?.insights && <dl className="learner-distribution">
      {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => <div key={key}>
        <dt><strong>{labels[key]}</strong></dt><dd>{data.insights?.[key]}</dd>
      </div>)}
    </dl>}
    {data?.generatedAt && <p className="pf-note">Generated <time dateTime={data.generatedAt}>{timestamp.format(new Date(data.generatedAt))}</time></p>}
  </section>;
}
