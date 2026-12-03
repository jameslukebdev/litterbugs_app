import { createClient } from '@/lib/supabase/client';

export type CleanupFeatureFlags = {
  payments_enabled?: boolean;
  gemini_financial_review_enabled?: boolean;
};

export type ContributionIntent = {
  contributionId: string;
  paymentIntentClientSecret: string;
  publishableKey: string;
  principalAmountCents: number;
  platformFeeCents: number;
  totalAmountCents: number;
  currency: 'usd';
  pricingVersion?: number;
  showContributorName?: boolean | null;
};

export type ContributionQuote = Pick<ContributionIntent, 'principalAmountCents' | 'platformFeeCents' | 'totalAmountCents' | 'currency'> & { pricingVersion: 1 | 2; supportsContributorVisibility?: boolean };

export async function loadContributionQuote(principalAmountCents: number): Promise<ContributionQuote> {
  const { data, error } = await createClient().functions.invoke('create-cleanup-contribution', {
    body: { mode: 'quote', principalAmountCents },
  });
  if (error || data?.error) throw new Error(await edgeFunctionErrorMessage(data, error, 'Pricing could not be loaded. Please retry.'));
  if (![1, 2].includes(data?.pricingVersion) || data?.principalAmountCents !== principalAmountCents
    || !Number.isInteger(data.platformFeeCents) || data.platformFeeCents < 0
    || data.totalAmountCents !== principalAmountCents + data.platformFeeCents || data.currency !== 'usd') {
    throw new Error('Pricing could not be verified. No payment has been made.');
  }
  return data;
}

export type PayoutStatus = {
  onboardingStatus: 'not_started' | 'pending' | 'restricted' | 'enabled';
  payoutsEnabled: boolean;
  requirementsDue: string[];
  /** Whether this member already confirmed age and eligibility (the server records it). */
  age18Confirmed?: boolean;
};

export function formatUsd(cents = 0) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

export function parseContributionAmount(value: string) {
  const normalized = value.trim();
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents >= 100 && cents <= 100_000 ? cents : null;
}

export function calculatePlatformFee(principalAmountCents: number) {
  return principalAmountCents === 0 ? 0 : Math.floor((principalAmountCents + 2) / 5) + (principalAmountCents < 500 ? 50 : 0);
}

export async function edgeFunctionErrorMessage(
  data: unknown,
  error: unknown,
  fallback: string,
) {
  if (
    data
    && typeof data === 'object'
    && 'error' in data
    && typeof data.error === 'string'
  ) return data.error;

  const context = error && typeof error === 'object' && 'context' in error
    ? error.context
    : null;
  if (context instanceof Response) {
    try {
      const payload = await context.clone().json() as { error?: unknown };
      if (typeof payload.error === 'string') return payload.error;
    } catch {
      // Supabase can return a non-JSON response for network or gateway failures.
    }
  }

  return fallback;
}

export async function loadCleanupFeatureFlags(): Promise<CleanupFeatureFlags> {
  const { data, error } = await createClient()
    .from('cleanup_feature_flags')
    .select('name, enabled');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(({ name, enabled }) => [name, enabled]));
}

export async function requestReportPhotoReview(reportId: string) {
  const { data, error } = await createClient().functions.invoke('run-financial-maintenance', {
    body: { reportId },
  });
  if (error || data?.error) {
    throw new Error(await edgeFunctionErrorMessage(data, error, 'Photo review could not be refreshed.'));
  }
}

export async function createCleanupContribution(
  reportId: string,
  principalAmountCents: number,
  clientRequestId = crypto.randomUUID(),
  pricingVersion?: number,
  showContributorName?: boolean,
  receiptEmail?: string,
): Promise<ContributionIntent> {
  const version = pricingVersion ?? (await loadContributionQuote(principalAmountCents)).pricingVersion;
  const { data, error } = await createClient().functions.invoke('create-cleanup-contribution', {
    body: {
      reportId,
      ...(receiptEmail ? { mode: 'guest', receiptEmail } : {}),
      principalAmountCents,
      clientRequestId,
      pricingVersion: version,
      ...(typeof showContributorName === 'boolean' ? { showContributorName } : {}),
    },
  });
  if (error || data?.error) {
    throw new Error(await edgeFunctionErrorMessage(data, error, 'Payment could not be started. Please try again.'));
  }
  return data as ContributionIntent;
}

export async function loadPayoutStatus(): Promise<PayoutStatus> {
  const { data, error } = await createClient().functions.invoke('create-cleaner-onboarding-link', {
    body: { mode: 'status' },
  });
  if (error || data?.error) {
    throw new Error(await edgeFunctionErrorMessage(data, error, 'We couldn’t load your payout status. Please try again.'));
  }
  return data as PayoutStatus;
}

export async function createPayoutLink(mode: 'link' | 'dashboard') {
  const { data, error } = await createClient().functions.invoke('create-cleaner-onboarding-link', {
    body: {
      mode,
      returnTarget: 'web',
      ...(mode === 'link' ? { confirmAge18: true } : {}),
    },
  });
  if (error || data?.error || !data?.url) {
    throw new Error(await edgeFunctionErrorMessage(
      data,
      error,
      'Payout setup is temporarily unavailable. Please try again later.',
    ));
  }
  return data as PayoutStatus & { url: string };
}

export type PayoutSession = {
  clientSecret: string;
  publishableKey: string;
  expiresAt: number;
};

export type PayoutSessionMode = 'session' | 'manage';

/** A fresh, short-lived session for the signed-in member. Never persist or track its secret. */
export async function createPayoutSession(mode: PayoutSessionMode = 'session'): Promise<PayoutSession> {
  if (process.env.NODE_ENV === 'development' && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    const response = await fetch('/api/local/payout-session', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mode === 'manage' ? { mode } : { confirmAge18: true }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Your payout form couldn’t open. Please try again.');
    return verifiedPayoutSession(data);
  }
  const { data, error } = await createClient().functions.invoke('create-cleaner-onboarding-link', {
    body: mode === 'manage' ? { mode } : { mode, returnTarget: 'web', confirmAge18: true },
  });
  if (error) throw new Error('The secure payout form didn’t load here. Try again, or continue on Stripe’s website.');
  return verifiedPayoutSession(data);
}

function verifiedPayoutSession(data: Partial<PayoutSession> & { error?: unknown }): PayoutSession {
  if (!data || data.error || typeof data.clientSecret !== 'string' || !data.clientSecret
    || typeof data?.publishableKey !== 'string' || !/^pk_(test|live)_/.test(data.publishableKey)
    || typeof data.expiresAt !== 'number' || !Number.isFinite(data.expiresAt) || data.expiresAt * 1000 <= Date.now()) {
    throw new Error('The secure payout form didn’t load here. Try again, or continue on Stripe’s website.');
  }
  return data as PayoutSession;
}
