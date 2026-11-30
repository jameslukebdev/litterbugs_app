'use client';

import { useRouter } from 'next/navigation';
import { useState, type MouseEvent } from 'react';
import { FiHeart } from 'react-icons/fi';
import { replayClass } from '@/lib/bug-motion';
import { createClient } from '@/lib/supabase/client';
import styles from '../sweeps.module.css';

type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** A free thumbs-up. Signed-out visitors sign in first and come back here; your own sweep shows the count only. */
export function CheerButton({ sweepId, initialCount, initialCheered, own, next }: {
  sweepId: string; initialCount: number; initialCheered: boolean; own: boolean; next: string;
}) {
  const router = useRouter();
  const [count, setCount] = useState(initialCount);
  const [cheered, setCheered] = useState(initialCheered);
  const [busy, setBusy] = useState(false);

  if (own) {
    return <p className={styles.cheer} data-own="true"><FiHeart aria-hidden="true" />Cheers<b>{count}</b></p>;
  }

  async function toggle(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const supabase = createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims?.sub || data.claims.is_anonymous) {
      router.push(`/sign-in?next=${encodeURIComponent(next)}`);
      return;
    }
    const want = !cheered;
    if (want) replayClass(button, 'bug-heart-pop');
    setBusy(true);
    setCheered(want);
    setCount(value => value + (want ? 1 : -1));
    const { data: total, error } = await (supabase as unknown as { rpc: Rpc }).rpc('cheer_street_sweep', { p_sweep_id: sweepId, p_cheer: want });
    if (error || typeof total !== 'number') {
      setCheered(!want);
      setCount(value => value - (want ? 1 : -1));
    } else {
      setCount(total);
    }
    setBusy(false);
  }

  return <button type="button" className={styles.cheer} aria-pressed={cheered} onClick={toggle} disabled={busy}>
    <FiHeart aria-hidden="true" />{cheered ? 'Cheered' : 'Cheer'}<b>{count}</b>
  </button>;
}
