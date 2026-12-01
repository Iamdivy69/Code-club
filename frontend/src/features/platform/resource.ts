import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../app/api';

type Snapshot<T> = { path: string; data?: T; error: string };
export function useResource<T>(path: string) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>({ path, error: '' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSnapshot(current => current.path === path ? { ...current, error: '' } : { path, error: '' });
    api.get<T>(path, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setSnapshot({ path, data, error: '' });
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setSnapshot(current => ({ path, data: current.path === path ? current.data : undefined,
        error: errorMessage(reason, 'Could not load this page.') }));
    });
    return () => controller.abort();
  }, [path, revision]);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  // Never expose a previous resource during the render before the new effect runs.
  return { data: snapshot.path === path ? snapshot.data : undefined, error: snapshot.path === path ? snapshot.error : '', reload };
}

export const slugUrl = (slug: string) => '/practice/solve/' + encodeURIComponent(slug);
