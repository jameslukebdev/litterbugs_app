'use client';
/* eslint-disable @next/next/no-img-element -- signed sweep photos for review. */

import Link from 'next/link';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { bagsLabel, sweepDate, sweepDuration, sweepMiles, sweepMinutes, sweepPath, sweepTime, sweepTimeZone } from '@/lib/sweeps';
import styles from './sweep-review.module.css';

export type ReviewSweep = {
  id: string;
  profile_id: string;
  name: string;
  street: string;
  place_label: string | null;
  latitude: number;
  longitude: number;
  started_at: string;
  ended_at: string;
  bags: number;
  photo_paths: string[];
  submitted_at: string;
  route_kind: 'gps' | 'drawn' | 'pin';
  distance_m: number | null;
  photoUrls: string[];
};

const ROUTE_KIND = { gps: 'GPS route', drawn: 'Drawn route', pin: 'Pin only' } as const;

type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Oldest first. Approving awards 3 cleaner points; declining hides the sweep. */
export function SweepReviewList({ sweeps }: { sweeps: ReviewSweep[] }) {
  const [done, setDone] = useState<Record<string, 'approved' | 'rejected'>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Record<string, string>>({});

  async function review(id: string, approve: boolean) {
    setBusy(id);
    setError(current => ({ ...current, [id]: '' }));
    const { data, error: rpcError } = await (createClient() as unknown as { rpc: Rpc })
      .rpc('review_street_sweep', { p_sweep_id: id, p_approve: approve, p_note: null });
    if (rpcError || (data !== 'approved' && data !== 'rejected')) setError(current => ({ ...current, [id]: rpcError?.message ?? 'Couldn’t save. Try again.' }));
    else setDone(current => ({ ...current, [id]: data }));
    setBusy(null);
  }

  if (!sweeps.length) return <p className={styles.empty}>No sweeps waiting.</p>;
  return <ul className={styles.list}>
    {sweeps.map(sweep => {
      const zone = sweepTimeZone(sweep.longitude);
      const result = done[sweep.id];
      return <li key={sweep.id} className={styles.card} data-done={result}>
        <div className={styles.head}>
          <div>
            <h2><Link href={sweepPath(sweep.id)} target="_blank">{sweep.street}</Link></h2>
            <p>
              <Link href={`/members/${sweep.profile_id}`} target="_blank">{sweep.name}</Link>
              {sweep.place_label ? ` · ${sweep.place_label}` : ''}
              {' · '}<a href={`https://www.google.com/maps?q=${sweep.latitude},${sweep.longitude}`} target="_blank" rel="noreferrer">Map</a>
            </p>
            <p>{sweepDate(sweep.started_at, zone)} · {sweepTime(sweep.started_at, zone)}–{sweepTime(sweep.ended_at, zone)} ·{' '}
              {sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at))} · {bagsLabel(sweep.bags)}</p>
            <p>{ROUTE_KIND[sweep.route_kind]}{sweep.distance_m != null ? ` · ${sweepMiles(sweep.distance_m)}` : ''}</p>
          </div>
          {result ? <strong className={styles.result}>{result === 'approved' ? 'Approved · +3 points' : 'Declined'}</strong>
            : <div className={styles.actions}>
              <button type="button" className={styles.approve} disabled={busy === sweep.id} onClick={() => review(sweep.id, true)}>Approve</button>
              <button type="button" className={styles.decline} disabled={busy === sweep.id} onClick={() => review(sweep.id, false)}>Decline</button>
            </div>}
        </div>
        {error[sweep.id] && <p className={styles.error} role="alert">{error[sweep.id]}</p>}
        <ol className={styles.photos}>
          {sweep.photoUrls.map((url, index) => <li key={sweep.photo_paths[index]}>
            {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Photo ${index + 1}`} /></a> : <span />}
            <small>{index === 0 ? 'Start' : index === sweep.photoUrls.length - 1 ? 'Finish' : `Photo ${index + 1}`}</small>
          </li>)}
        </ol>
      </li>;
    })}
  </ul>;
}
