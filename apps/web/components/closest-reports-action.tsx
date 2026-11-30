'use client';

import { trackMapDiscovery, reportDistanceBucket } from '@/lib/website-analytics';
import { useEffect, useRef, useState } from 'react';
import type { ClosestReport } from '@/lib/closest-report';
import styles from './map-empty-state.module.css';

export function ClosestReportsAction({ find, onShow, radius = 0, auto = false, searchKey = '' }: {
  find: (signal: AbortSignal) => Promise<ClosestReport | null>;
  onShow: (result: ClosestReport) => void;
  radius?: number;
  /** Look straight away instead of waiting for a tap: an empty map should already say where the nearest report is. */
  auto?: boolean;
  /** The map area. When it changes, an automatic search runs again quietly, keeping the last answer on screen. */
  searchKey?: string;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'found' | 'empty' | 'error'>('idle');
  const [result, setResult] = useState<ClosestReport | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const searchRef = useRef<typeof search>(async () => {});
  useEffect(() => { searchRef.current = search; });
  useEffect(() => {
    if (!auto) return;
    void searchRef.current('closest_auto');
    return () => request.current?.abort();
  }, [auto, searchKey]);

  async function search(surface: 'closest_reports' | 'closest_auto' = 'closest_reports') {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState('busy');
    trackMapDiscovery('closest_requested', { surface });
    const timeout = window.setTimeout(() => { controller.abort(); setState('error'); trackMapDiscovery('closest_failed', { surface }); }, 15000);
    controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
    try {
      const match = await find(controller.signal);
      if (controller.signal.aborted) return;
      // Same nearest report as before: keep the same object so nothing on screen changes.
      setResult(current => current && match && current.report.id === match.report.id && Math.round(current.miles) === Math.round(match.miles) ? current : match);
      setState(match ? 'found' : 'empty');
      trackMapDiscovery(match ? 'closest_found' : 'closest_empty', { surface, ...(match ? { distance_bucket: reportDistanceBucket(match.miles) } : {}) });
    } catch {
      if (!controller.signal.aborted) { setState('error'); trackMapDiscovery('closest_failed', { surface }); }
    } finally { window.clearTimeout(timeout); }
  }

  const roundedMiles = result ? Math.round(result.miles) : 0;
  // While an automatic search re-checks a moved map, the last answer stays put (no flashing text);
  // before the first answer there is a quiet placeholder of the same size.
  const showResult = Boolean(result) && (state === 'found' || (auto && state === 'busy'));
  if (auto && state === 'busy' && !result) return <div className={styles.closest} aria-hidden="true"><div className={styles.placeholder} /></div>;
  return <div className={styles.closest}>
    {showResult && result ? <>
      <p role="status" className={styles.match}><strong>{result.miles < 1 ? 'Less than a mile' : `${roundedMiles.toLocaleString()} ${roundedMiles === 1 ? 'mile' : 'miles'}`} from this map area</strong></p>
      {radius > 0 && <p className={styles.message}>Viewing this report removes your {radius}-mile distance limit.</p>}
      <button className={styles.primary} onClick={() => { trackMapDiscovery('closest_viewed', { surface: 'closest_reports', distance_bucket: reportDistanceBucket(result.miles) }); onShow(result); }}>View on map</button>
    </> : <>
      <button className={styles.primary} disabled={state === 'busy'} aria-busy={state === 'busy'} onClick={() => void search()}>{state === 'busy' ? 'Finding closest reports…' : state === 'error' ? 'Try closest reports again' : 'Find closest reports'}</button>
      {state === 'error' && <p className={styles.message} role="status">Reports could not load. Please try again.</p>}
      {state === 'empty' && <p className={styles.message} role="status">No matching reports found. Try another filter or location.</p>}
    </>}
  </div>;
}
