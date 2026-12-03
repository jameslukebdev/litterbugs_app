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
  const pending = useRef<Promise<SearchReport[]> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setReports([]);
    setFailed(false);
    if (!active) return;
    const controller = new AbortController();
    pending.current = loadSearchReports(client(), controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setReports(rows);
        return rows;
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
        return [];
      });
    return () => { controller.abort(); pending.current = null; };
  }, [active, client, owner]);
  return { reports, failed, ready: () => pending.current ?? Promise.resolve(reports) };
}
