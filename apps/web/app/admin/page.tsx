import Link from 'next/link';

import { AdminAccess } from '@/app/admin/admin-access';
import { AdminInbox } from '@/app/admin/admin-inbox';
import { getAdminAccessState } from '@/lib/admin-access';

import styles from './admin.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const access = await getAdminAccessState();
  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>LITTERBUGS OPERATIONS</span>
          <h1>Community & cleanup review</h1>
        </div>
        <nav style={{ display: 'flex', gap: 24 }}><Link href="/admin/sweeps">Sweeps</Link><Link href="/admin/analytics">Analytics</Link><Link href="/admin/email">Email list</Link><Link href="/map">Return to map</Link></nav>
      </header>
      {access === 'authorized'
        ? <AdminInbox />
        : <AdminAccess state={access} />}
    </main>
  );
}
