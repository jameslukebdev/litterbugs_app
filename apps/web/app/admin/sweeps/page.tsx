import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AdminAccess } from '@/app/admin/admin-access';
import { getAdminAccessState } from '@/lib/admin-access';
import { createClient } from '@/lib/supabase/server';
import { signedSweepPhotos } from '@/lib/sweeps-server';
import { SweepReviewList, type ReviewSweep } from './sweep-review-list';
import styles from '../admin.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminSweepsPage() {
  const access = await getAdminAccessState();
  let sweeps: ReviewSweep[] = [];
  let failed = false;
  if (access === 'authorized') {
    const client = await createClient() as unknown as SupabaseClient;
    const { data, error } = await client.rpc('admin_street_sweeps_to_review', { p_limit: 50 });
    if (error || !Array.isArray(data)) failed = true;
    else {
      const rows = data as Omit<ReviewSweep, 'photoUrls'>[];
      sweeps = await Promise.all(rows.map(async row => ({ ...row, photoUrls: await signedSweepPhotos(client, row.photo_paths) })));
    }
  }
  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>LITTERBUGS OPERATIONS</span>
          <h1>Street sweeps</h1>
        </div>
        <nav style={{ display: 'flex', gap: 24 }}><Link href="/admin">Review inbox</Link><Link href="/admin/analytics">Analytics</Link></nav>
      </header>
      {access !== 'authorized' ? <AdminAccess state={access} />
        : failed ? <p>Sweeps couldn’t be loaded. Refresh to try again.</p>
          : <SweepReviewList sweeps={sweeps} />}
    </main>
  );
}
