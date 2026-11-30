/* eslint-disable @next/next/no-img-element -- signed sweep photos. */
import Link from 'next/link';
import { FiHeart } from 'react-icons/fi';
import { bagsLabel, sweepDuration, sweepMiles, sweepMinutes, sweepPath, type SweepListItem } from '@/lib/sweeps';
import styles from './member-sweeps.module.css';

/** A member's street sweeps, newest first, each opening its sweep page. Nothing shows until they have one. */
export function MemberSweeps({ sweeps }: { sweeps: readonly (SweepListItem & { photoUrl: string | null })[] }) {
  if (!sweeps.length) return null;
  return <section className={styles.sweeps}>
    <h3>Sweeps</h3>
    <ul>
      {sweeps.map(sweep => <li key={sweep.id}>
        <Link href={sweepPath(sweep.id)}>
          {sweep.photoUrl ? <img src={sweep.photoUrl} alt="" /> : <span className={styles.noPhoto} />}
          <strong>{sweep.street}</strong>
          <span>{[sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at)), sweepMiles(sweep.distance_m), bagsLabel(sweep.bags)].filter(Boolean).join(' · ')}
            {sweep.cheers > 0 && <> · <FiHeart aria-label="Cheers" /> {sweep.cheers}</>}</span>
        </Link>
      </li>)}
    </ul>
  </section>;
}
