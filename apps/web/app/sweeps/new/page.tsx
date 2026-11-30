import { redirect } from 'next/navigation';
import { Website } from '@/components/public-website';
import { realUserIdFromClaims } from '@/lib/report-access';
import { createClient } from '@/lib/supabase/server';
import { SWEEP_LOG_PATH } from '@/lib/sweeps';
import { LogSweepForm } from './log-sweep-form';
import styles from '../sweeps.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Log a street sweep | Litterbugs', robots: { index: false, follow: false } };

export default async function LogSweepPage() {
  const client = await createClient();
  const { data } = await client.auth.getClaims();
  const userId = realUserIdFromClaims(data?.claims);
  if (!userId) redirect(`/sign-in?next=${encodeURIComponent(SWEEP_LOG_PATH)}`);
  return (
    <Website activePath="/cleaner" infoPage={false}>
      <main id="main-content" tabIndex={-1} className={styles.formPage}>
        <LogSweepForm userId={userId} />
      </main>
    </Website>
  );
}
