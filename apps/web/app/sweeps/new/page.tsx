import { redirect } from 'next/navigation';
import { Website } from '@/components/public-website';
import { realUserIdFromClaims } from '@/lib/report-access';
import { lookupReportAddress } from '@/lib/report-town-lookup';
import { createClient } from '@/lib/supabase/server';
import { SWEEP_LOG_PATH, decodeRoute, sweepFormPath } from '@/lib/sweeps';
import { LogSweepForm } from './log-sweep-form';
import styles from '../sweeps.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Log a street sweep | Litterbugs', robots: { index: false, follow: false } };

const coordinate = (value: string | undefined, limit: number) => {
  const number = Number(value);
  return value && Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
};

/** The form for a spot chosen on the map (?lat=&lng=, plus ?route= when drawn). Without one, start on the map. */
export default async function LogSweepPage({ searchParams }: { searchParams: Promise<{ lat?: string; lng?: string; route?: string }> }) {
  const params = await searchParams;
  const latitude = coordinate(params.lat, 90);
  const longitude = coordinate(params.lng, 180);
  if (latitude == null || longitude == null) redirect(SWEEP_LOG_PATH);
  const route = typeof params.route === 'string' ? decodeRoute(params.route) ?? [] : [];
  const client = await createClient();
  const { data } = await client.auth.getClaims();
  const userId = realUserIdFromClaims(data?.claims);
  if (!userId) redirect(`/sign-in?next=${encodeURIComponent(sweepFormPath(latitude, longitude, route))}`);
  // The street at the pin (OpenStreetMap, cached), without a house number; they can edit it.
  const address = await lookupReportAddress(latitude, longitude, 4000);
  const street = address?.street.replace(/^\d+[A-Za-z]?\s+/, '') ?? '';
  const placeLabel = [address?.locality, address?.region].filter(Boolean).join(', ');
  return (
    <Website activePath="/cleaner" infoPage={false}>
      <main id="main-content" tabIndex={-1} className={styles.formPage}>
        <LogSweepForm userId={userId} spot={{ latitude, longitude }} initialStreet={street} placeLabel={placeLabel} route={route} />
      </main>
    </Website>
  );
}
