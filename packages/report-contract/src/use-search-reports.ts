import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { loadSearchReports, type SearchReport } from './map-search';

// Load on demand. Typing another letter reuses the same public report summaries.
export function useSearchReports(
  active: boolean,
  client: () => SupabaseClient<Database>,
  owner?: string | null,
) {
  const [reports, setReports] = useState<SearchReport[]>([]);
  const [loaded, setLoaded] = useState(false);
  const pending = useRef<Promise<SearchReport[] | null> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setReports([]);
    setFailed(false);
    setLoaded(false);
    if (!active) return;
    const controller = new AbortController();
    pending.current = loadSearchReports(client(), controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setReports(rows);
          setLoaded(true);
        }
        return rows;
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
        return null;
      });
    return () => {
      controller.abort();
      pending.current = null;
    };
  }, [active, client, owner]);
  return { reports, loaded, failed, ready: () => pending.current ?? Promise.resolve(reports) };
}
