import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';
import type { AuthOptions } from './google-account';

export function useAuthOptions(enabled = true) {
  const [options, setOptions] = useState<AuthOptions>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setError('');
    api.get<AuthOptions>('/auth/options', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setOptions(data); })
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason, 'Could not check account options. Try again.')); });
    return () => controller.abort();
  }, [enabled, revision]);
  const retry = useCallback(() => setRevision(value => value + 1), []);
  return { options, error, retry };
}
