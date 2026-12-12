import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

// Last answer for each URL, kept while the tab is open. A page that was seen before shows
// its data at once and refreshes it in the background, instead of a spinner on every visit.
const cache = new Map();

export function clearApiCache() {
  cache.clear();
}

// Loads a GET endpoint and lets the page reload it. `poll` refreshes every n milliseconds.
export function useApi(url, { poll } = {}) {
  const [data, setDataState] = useState(() => (url && cache.has(url) ? cache.get(url) : null));
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(url) && !cache.has(url));
  const setData = useCallback(
    (value) => {
      setDataState((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        if (url) cache.set(url, next);
        return next;
      });
    },
    [url],
  );
  const alive = useRef(true);

  const reload = useCallback(async () => {
    if (!url) return null;
    try {
      const result = await api.get(url);
      cache.set(url, result);
      if (alive.current) {
        setData(result);
        setError(null);
      }
      return result;
    } catch (err) {
      if (alive.current) setError(err);
      return null;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [url, setData]);

  useEffect(() => {
    alive.current = true;
    setDataState(url && cache.has(url) ? cache.get(url) : null);
    setLoading(!cache.has(url));
    reload();
    if (!poll) return () => {
      alive.current = false;
    };
    const t = setInterval(reload, poll);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [reload, poll]);

  return { data, error, loading, reload, setData };
}
