import { savePaymentVerification, withPaymentVerification } from './paymentVerification';
import { applyHistoryCursor, historyPage, HISTORY_PAGE_SIZE } from './historyPagination';
import { supabase } from './supabase';
import { edgeFunctionErrorMessage } from './edgeFunctionError';

export const formatUsd = (cents = 0) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'USD',
}).format(Number(cents) / 100);

export async function loadCleanupFeatureFlags() {
  const { data, error } = await supabase
    .from('cleanup_feature_flags')
    .select('name, enabled');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(({ name, enabled }) => [name, enabled]));
}

export async function loadContributionQuote(principalAmountCents) {
  const { data, error } = await supabase.functions.invoke('create-cleanup-contribution', { body: { mode: 'quote', principalAmountCents } });
  if (error || data?.error) throw new Error(await edgeFunctionErrorMessage(data, error, 'Pricing could not be loaded. Please retry.'));
  if (![1, 2].includes(data?.pricingVersion) || data?.principalAmountCents !== principalAmountCents
    || !Number.isInteger(data.platformFeeCents) || data.platformFeeCents < 0
    || data.totalAmountCents !== principalAmountCents + data.platformFeeCents || data.currency !== 'usd') {
    throw new Error('Pricing could not be verified. No payment has been made.');
  }
  return data;
}

export async function createCleanupContribution({ reportId, principalAmountCents, clientRequestId, pricingVersion, showContributorName = true, receiptEmail }) {
  const version = pricingVersion ?? (await loadContributionQuote(principalAmountCents)).pricingVersion;
  const { data, error } = await supabase.functions.invoke('create-cleanup-contribution', {
    body: { reportId, principalAmountCents, clientRequestId, pricingVersion: version, showContributorName, ...(receiptEmail ? { mode: 'guest', receiptEmail } : {}) },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(data, error, 'Payment could not be started. Please try again.'));
  if (data?.error) throw new Error(data.error);
  if (data?.showContributorName !== showContributorName) {
    throw new Error('Your donation privacy choice could not be verified. Check Payment activity before paying again.');
  }
  return data;
}

export async function loadPayoutStatus() {
  const { data, error } = await supabase.functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'status' },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(data, error, 'Payout status could not be loaded. Please try again.'));
  return data;
}

export async function createPayoutOnboardingLink() {
  const { data, error } = await supabase.functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'link', confirmAge18: true },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(
    data,
    error,
    'Payout setup is temporarily unavailable. Please try again later.',
  ));
  if (!data?.url) throw new Error(data?.error || 'Payout setup is unavailable');
  return data;
}

// A short-lived session for Stripe's embedded payout setup, shown inside the app.
// Returns null when the server does not offer it to the app, so the caller can fall
// back to Stripe's hosted page.
export async function createPayoutSession() {
  const { data, error } = await supabase.functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'session', returnTarget: 'mobile', confirmAge18: true },
  });
  if (error || !data?.clientSecret || !data?.publishableKey) return null;
  return data;
}

/** A short session for Stripe's payouts view (balance, payouts, bank or card) inside the app. */
export async function createPayoutManageSession() {
  const { data, error } = await supabase.functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'manage' },
  });
  if (error || !data?.clientSecret || !data?.publishableKey) return null;
  return data;
}

export async function createPayoutDashboardLink() {
  const { data, error } = await supabase.functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'dashboard' },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(
    data,
    error,
    'Payout details are temporarily unavailable. Please try again later.',
  ));
  if (!data?.url) throw new Error(data?.error || 'Payout dashboard is unavailable');
  return data;
}

export async function loadMyContribution(id, userId, { verify = true } = {}) {
  if (!id || !userId) return null;
  const { data, error } = await supabase.from('cleanup_contributions')
    .select('id, report_id, principal_amount_cents, platform_fee_cents, total_amount_cents, status, created_at, refunded_at, show_contributor_name, report:reports(id,title,cleanup_state,funding_eligibility)')
    .eq('id', id).eq('contributor_id', userId).maybeSingle();
  if (error) throw error;
  if (data?.status === 'payment_pending' && verify) {
    const { data: verification, error: verificationError } = await supabase.functions.invoke('check-contribution-status', { body: { contributionId: id } });
    if (verificationError || verification?.error) return { ...await withPaymentVerification(userId, data), verificationUnavailable: true };
    await savePaymentVerification(userId, data, verification);
    const latest = await loadMyContribution(id, userId, { verify: false });
    return { ...(latest || data), providerState: verification.providerState, checkedAt: verification.checkedAt };
  }
  return withPaymentVerification(userId, data);
}

export async function loadMyContributions({ userId, cursor = null, completedOnly = false } = {}) {
  if (!userId) return historyPage();
  let query = supabase.from('cleanup_contributions')
    .select(`id, report_id, principal_amount_cents, platform_fee_cents, total_amount_cents, status, created_at, refunded_at, report:reports${completedOnly ? '!inner' : ''}(id,title,cleanup_state,funding_eligibility)`)
    .eq('contributor_id', userId);
  if (completedOnly) query = query.eq('report.cleanup_state', 'completed').in('status', ['succeeded', 'paid_out']);
  query = applyHistoryCursor(query, cursor);
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(HISTORY_PAGE_SIZE + 1);
  if (error) throw error;
  return historyPage(await Promise.all((data ?? []).map(item => withPaymentVerification(userId, item))));
}

export async function loadReportFundingFeedback(reportId) {
  const { data, error } = await supabase
    .from('cleanup_ai_checks')
    .select('status, user_summary, reason_codes, completed_at')
    .eq('report_id', reportId)
    .eq('check_kind', 'report')
    .not('user_summary', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export async function loadMyExpiredReports(userId) {
  const { data, error } = await supabase
    .from('reports')
    .select('id, title, photo_paths, funded_amount_cents, expires_at, renewal_decision_due_at, renewal_status')
    .eq('user_id', userId)
    .eq('renewal_status', 'decision_required')
    .order('renewal_decision_due_at');
  if (error) throw error;
  return data ?? [];
}

export async function renewExpiredReport(reportId) {
  const { data, error } = await supabase.rpc('renew_report', { target_report_id: reportId });
  if (error) throw error;
  return data;
}

export async function closeExpiredReport(reportId) {
  const { data, error } = await supabase.rpc('close_expired_report', { target_report_id: reportId });
  if (error) throw error;
  return data;
}

export async function requestGeminiReview(target) {
  const { data, error } = await supabase.functions.invoke('run-financial-maintenance', {
    body: target,
  });
  if (error) throw new Error(data?.error || error.message);
  return data;
}

// Every contribution's status and charged amount, for the "Donated" total on Payments.
export async function loadMyContributionAmounts(userId) {
  const amounts = [];
  if (!userId) return amounts;
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase.from('cleanup_contributions')
      .select('id, status, total_amount_cents').eq('contributor_id', userId).order('id').range(start, start + 499);
    if (error) throw error;
    amounts.push(...(data ?? []));
    if (!data || data.length < 500) return amounts;
  }
}

/** Tips this member received that went through and were not refunded. Tips are destination charges, so the money is
 * already in their Stripe account; they count as earned straight away. */
export async function loadReceivedTips(userId) {
  const tips = [];
  for (let start = 0; ; start += 100) {
    const { data, error } = await supabase.from('cleaner_tips')
      .select('id, tip_amount_cents, tipper_name, note, recipient_role, report_id, paid_at, created_at')
      .eq('cleaner_id', userId).eq('status', 'succeeded').is('refunded_at', null)
      .order('created_at', { ascending: false }).order('id').range(start, start + 99);
    if (error) throw error;
    tips.push(...(data ?? []));
    if (!data || data.length < 100) return tips;
  }
}

export async function loadReporterRewards(userId) {
  const rewards = [];
  for (let start = 0; ; start += 100) {
    const { data, error } = await supabase.from('reporter_rewards')
      .select('cleanup_attempt_id, report_id, amount_cents, status, created_at, report:reports(title)')
      .eq('reporter_id', userId).order('created_at', { ascending: false }).order('cleanup_attempt_id').range(start, start + 99);
    if (error) throw error;
    rewards.push(...(data ?? []));
    if (!data || data.length < 100) return rewards;
  }
}
