import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

// Loads a GET endpoint and lets the page reload it. `poll` refreshes every n milliseconds.
export function useApi(url, { poll } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(url));
  const alive = useRef(true);

  const reload = useCallback(async () => {
    if (!url) return null;
    try {
      const result = await api.get(url);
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
  }, [url]);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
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
