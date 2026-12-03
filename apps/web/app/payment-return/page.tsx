import { PaymentReturnContent } from '@/components/payment-return-content';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { realUserIdFromClaims } from '@/lib/report-access';
export default async function PaymentReturnPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const contribution = typeof query.contribution === 'string' ? query.contribution : '';
  const report = typeof query.report === 'string' ? query.report : '';
  if (query.guest === '1') {
    const validReport = /^[a-f0-9-]{36}$/i.test(report);
    if (query.payment_intent_client_secret || query.payment_intent || query.redirect_status) {
      redirect('/payment-return?' + new URLSearchParams({ guest: '1', ...(validReport ? { report } : {}) }));
    }
    return <main className="standalone-page"><section className="standalone-card payment-return-card"><h1>Cleanup contribution</h1>
      <p>Stripe will email your receipt if your payment is successful. Check your email before paying again.</p>
      <a className="secondary-button button-link" href={validReport ? `/map?report=${report}` : '/map'}>Return to the map</a>
    </section></main>;
  }
  const client = await createClient();
  const { data } = await client.auth.getClaims();
  if (!realUserIdFromClaims(data?.claims)) {
    // Receipt lookup uses the signed-in account. Preserve identifiers, not provider secrets.
    const nextQuery = new URLSearchParams();
    if (contribution) nextQuery.set('contribution', contribution);
    if (report) nextQuery.set('report', report);
    const next = `/payment-return${nextQuery.size ? `?${nextQuery}` : ''}`;
    redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  }
  return <PaymentReturnContent contribution={contribution} report={report} />;
}
