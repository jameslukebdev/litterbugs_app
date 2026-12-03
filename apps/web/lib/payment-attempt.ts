import { createClient } from '@/lib/supabase/client';
import { createCleanupContribution, type ContributionIntent } from '@/lib/funding';

type Attempt = { requestId: string; amount: number; createdAt: number; showContributorName?: boolean };
const key = (userId: string, reportId: string) => `litterbugs-payment:${userId}:${reportId}`;
const maxAge = 23 * 60 * 60 * 1000;
export function readPaymentAttempt(userId: string, reportId: string): Attempt | null {
  const raw = localStorage.getItem(key(userId, reportId));
  if (!raw) return null;
  const saved = JSON.parse(raw) as Attempt;
  if (!saved.requestId || !Number.isInteger(saved.amount) || saved.amount < 100 || saved.amount > 100000 || !Number.isFinite(saved.createdAt)
    || (saved.showContributorName !== undefined && typeof saved.showContributorName !== 'boolean')) throw new Error('Your saved payment could not be read. Check Payments before paying again.');
  return saved;
}
export async function resumeOrCreatePayment(userId: string, reportId: string, amount: number, pricingVersion?: number, showContributorName?: boolean): Promise<{ intent?: ContributionIntent; contributionId?: string; amount: number }> {
  // Persist only an idempotency reference, never card data or a Stripe client secret.
  const saved = readPaymentAttempt(userId, reportId);
  const attempt = saved ?? { requestId: crypto.randomUUID(), amount, createdAt: Date.now(), showContributorName };
  if (saved) {
    const client = createClient();
    const { data: row, error } = await client.from('cleanup_contributions').select('*').eq('contributor_id', userId).eq('client_request_id', attempt.requestId).maybeSingle();
    if (error) throw new Error('We couldn’t check your previous payment. Retry before paying again.');
    if (row) {
      pricingVersion = row.pricing_version;
      // Existing reservations own their privacy choice, including old public payments.
      attempt.showContributorName = row.show_contributor_name !== false;
      const { data, error: checkError } = await client.functions.invoke('check-contribution-status', { body: { contributionId: row.id } });
      if (checkError || data?.error) throw new Error('We couldn’t confirm your previous payment. Check Payments before paying again.');
      if (!['requires_payment_method', 'requires_confirmation'].includes(data?.providerState)) {
        // Terminal confirmation lets a later, explicit visit start another contribution.
        // This visit still opens the receipt instead of charging again.
        if (['succeeded', 'canceled'].includes(data?.providerState) && readPaymentAttempt(userId, reportId)?.requestId === attempt.requestId) localStorage.removeItem(key(userId, reportId));
        // Processing payments retain their recovery reference.
        return { contributionId: row.id, amount: attempt.amount };
      }
    }
    else if (attempt.showContributorName === undefined) attempt.showContributorName = showContributorName;
    if (Date.now() - attempt.createdAt > maxAge) throw new Error('Your earlier payment needs a status check. Open Payments or contact support before paying again.');
  }
  localStorage.setItem(key(userId, reportId), JSON.stringify(attempt));
  const intent = await createCleanupContribution(reportId, attempt.amount, attempt.requestId, pricingVersion, attempt.showContributorName);
  return { intent, amount: attempt.amount };
}

/** A guest can recover only the attempt whose random reference is on this browser. */
export async function resumeGuestPayment(reportId: string, amount: number, version: number, receiptEmail: string) {
  const saved = readPaymentAttempt('guest', reportId);
  const attempt = saved ?? { requestId: crypto.randomUUID(), amount, createdAt: Date.now() };
  if (saved) {
    const { data, error } = await createClient().functions.invoke('create-cleanup-contribution', {
      body: { mode: 'guest-status', reportId, clientRequestId: saved.requestId },
    });
    if (error || !data || data.error) throw new Error('Could not verify the previous payment. Please try again.');
    const row = data?.contribution;
    if (row && row.status !== 'payment_pending') {
      if (readPaymentAttempt('guest', reportId)?.requestId === saved.requestId) localStorage.removeItem(key('guest', reportId));
      throw new Error(['paid_out', 'succeeded'].includes(row.status)
        ? 'Your previous contribution was received. Stripe sends the receipt by email.'
        : 'Your previous payment is closed or being refunded. Check your receipt before continuing.');
    }
    if (data.providerState === 'canceled') {
      if (readPaymentAttempt('guest', reportId)?.requestId === saved.requestId) localStorage.removeItem(key('guest', reportId));
      throw new Error('Your previous payment was canceled. You can start a new contribution.');
    }
    if (data.providerState && !['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(data.providerState)) {
      throw new Error('Your payment was submitted. Check your receipt email before paying again.');
    }
    if (row) {
      version = row.pricing_version;
      attempt.amount = row.principal_amount_cents;
    }
  }
  localStorage.setItem(key('guest', reportId), JSON.stringify(attempt));
  const intent = await createCleanupContribution(reportId, attempt.amount, attempt.requestId, version, false, receiptEmail);
  if (intent.showContributorName !== false) throw new Error('Your anonymous contribution could not be verified. Please try again.');
  return { intent, amount: attempt.amount };
}
