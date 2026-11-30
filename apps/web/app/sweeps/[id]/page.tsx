/* eslint-disable @next/next/no-img-element -- signed sweep photos and bug artwork. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FaHeart } from 'react-icons/fa6';
import { FiMapPin } from 'react-icons/fi';
import { Website } from '@/components/public-website';
import { tipPageHref } from '@/lib/tips';
import { leaderboardTipLinks } from '@/lib/tips-server';
import {
  SWEEP_LOG_PATH, bagsLabel, sweepDate, sweepDuration, sweepMiles, sweepMinutes, sweepPath, sweepTime, sweepTimeZone,
} from '@/lib/sweeps';
import { loadSweep } from '@/lib/sweeps-server';
import { CheerButton } from './cheer-button';
import { ShareSweepButton } from './share-sweep-button';
import { SweepShared } from './sweep-shared';
import { SweepRouteMap } from './sweep-route-map';
import styles from '../sweeps.module.css';

export const dynamic = 'force-dynamic';

const CENTIPEDE = '/brand/bugs/centipede.svg';
const FLOWER = '/brand/bugs/flower.png';
const firstName = (name: string) => name.split(/\s+/)[0] || name;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const sweep = await loadSweep((await params).id).catch(() => null);
  if (!sweep) return { title: 'Street sweep | Litterbugs', robots: { index: false, follow: false } };
  const minutes = sweepMinutes(sweep.started_at, sweep.ended_at);
  const title = `${firstName(sweep.name)} swept ${sweep.street}`;
  const description = [sweepDuration(minutes), bagsLabel(sweep.bags), sweep.place_label].filter(Boolean).join(' · ');
  return {
    title: `${title} | Litterbugs`,
    description,
    robots: { index: false, follow: true },
    // The picture comes from opengraph-image.tsx (route, street and stats).
    openGraph: { title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function SweepPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ shared?: string }>;
}) {
  const { id } = await params;
  const { shared } = await searchParams;
  const sweep = await loadSweep(id);
  if (!sweep) notFound();

  const first = firstName(sweep.name);
  const zone = sweepTimeZone(sweep.longitude);
  const minutes = sweepMinutes(sweep.started_at, sweep.ended_at);
  const distance = sweepMiles(sweep.distance_m);
  const visible = sweep.status === 'submitted' || sweep.status === 'approved';
  const tippable = !sweep.is_owner && visible ? (await leaderboardTipLinks([sweep.profile_id]))[sweep.profile_id] : undefined;
  const tipHref = tippable ? tipPageHref(sweep.profile_id, { role: 'cleaner', back: sweepPath(sweep.id), town: sweep.place_label }) : null;
  const last = sweep.photo_paths.length - 1;
  const cleaned = Array.isArray(sweep.reports_cleaned) ? sweep.reports_cleaned : [];
  const photoLabel = (index: number) => index === 0 ? 'Start' : index === last ? 'Finish' : null;
  const photoTime = (index: number) => index === 0 ? sweepTime(sweep.started_at, zone) : index === last ? sweepTime(sweep.ended_at, zone) : null;

  return (
    <Website infoPage={false}>
      <main id="main-content" tabIndex={-1} className={styles.sweepPage}>
        {shared === '1' && sweep.is_owner && <SweepShared street={sweep.street} />}
        <div className={styles.sweepTop}>
          <header className={styles.sweepHeader}>
            <div className={styles.pills}>
              <span className={styles.sweepPill}><img src={CENTIPEDE} alt="" width={20} height={20} />Street sweep</span>
              {sweep.is_owner && sweep.status === 'submitted' && <span className={styles.reviewPill}>In review</span>}
              {sweep.is_owner && sweep.status === 'approved' && <span className={styles.donePill}><img src={FLOWER} alt="" width={18} height={18} />+3 points</span>}
              {sweep.status === 'rejected' && <span className={styles.rejectedPill}>Not approved</span>}
            </div>
            <h1><Link href={`/members/${sweep.profile_id}`}>{first}</Link> swept {sweep.street}</h1>
            <p className={styles.when}>
              <span>{sweepDate(sweep.started_at, zone)} · {sweepTime(sweep.started_at, zone)} to {sweepTime(sweep.ended_at, zone)}</span>
              {sweep.place_label && <span className={styles.place}><FiMapPin aria-hidden="true" />{sweep.place_label}</span>}
            </p>
            <dl className={styles.stats}>
              <div><dt>Time</dt><dd>{sweepDuration(minutes)}</dd></div>
              {distance && <div><dt>Distance</dt><dd>{distance}</dd></div>}
              <div><dt>Bags</dt><dd>{sweep.bags}</dd></div>
              <div><dt>Photos</dt><dd>{sweep.photo_paths.length}</dd></div>
            </dl>
          </header>

          {visible && <aside className={styles.support} aria-label={`Support ${first}`}>
            {sweep.is_owner
              ? <ShareSweepButton path={sweepPath(sweep.id)} title={`I swept ${sweep.street}`} />
              : tipHref && <Link className={styles.tipButton} href={tipHref} prefetch={false}><FaHeart aria-hidden="true" />Tip {first}</Link>}
            <CheerButton sweepId={sweep.id} initialCount={sweep.cheers} initialCheered={sweep.cheered} own={sweep.is_owner} next={sweepPath(sweep.id)} />
          </aside>}
        </div>

        <SweepRouteMap route={sweep.route} nodes={sweep.nodes} photoUrls={sweep.photoUrls} label={`Route ${first} swept on ${sweep.street}`} />

        {cleaned.length > 0 && <section className={styles.cleanedAlong} aria-labelledby="cleaned-along">
          <h2 id="cleaned-along"><img src={FLOWER} alt="" width={24} height={24} />Cleaned along the way</h2>
          <ul>
            {cleaned.map(report => <li key={report.id}><Link href={`/reports/${encodeURIComponent(report.id)}`} prefetch={false}>
              <img src={FLOWER} alt="" width={22} height={22} /><span>{report.title || 'Litter report'}</span>
              <small>{report.cleanup_state === 'completed' ? 'Cleaned up' : 'In review'}</small>
            </Link></li>)}
          </ul>
        </section>}

        <ol className={styles.timeline}>
          {sweep.photoUrls.map((url, index) => <li key={sweep.photo_paths[index]} id={`sweep-photo-${index}`}>
            {url ? <img src={url} alt={`${photoLabel(index) ?? 'Sweep'} photo`} /> : <span className={styles.missingPhoto} />}
            {photoLabel(index) && <div><b>{photoLabel(index)}</b><time>{photoTime(index)}</time></div>}
          </li>)}
        </ol>

        {!sweep.is_owner && <Link className={styles.ownSweep} href={SWEEP_LOG_PATH}><img src={CENTIPEDE} alt="" width={26} height={26} />Sweep your own street</Link>}
      </main>
    </Website>
  );
}
