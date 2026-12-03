import {
  authenticatedUser,
  corsHeaders,
  errorMessage,
  isUuid,
  jsonResponse,
  MAX_CLEANUP_CONTRIBUTION_CENTS,
  MIN_CLEANUP_CONTRIBUTION_CENTS,
  requiredEnv,
  serviceClient,
  stripeClient,
} from "./funded-cleanup.ts";

type RequestBody = {
  mode?: unknown;
  receiptEmail?: unknown;
  reportId?: unknown;
  principalAmountCents?: unknown;
  clientRequestId?: unknown;
  pricingVersion?: unknown;
  showContributorName?: unknown;
};

// Only this digest is stored in the ledger or sent in Stripe metadata. The random
// request UUID kept by the guest acts as a private recovery credential.
async function guestLedgerId(secret: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('guest-funding:' + secret));
  const bytes = new Uint8Array(digest).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export async function createContributionResponse(request: Request, dependencies = {
  authenticatedUser, serviceClient, stripeClient, requiredEnv,
}) {
  const { authenticatedUser, serviceClient, stripeClient, requiredEnv } = dependencies;
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const admin = serviceClient();
  let body: RequestBody;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request" }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonResponse({ error: 'Invalid request' }, 400);
  const reportId = body.reportId;
  const guest = body.mode === 'guest';
  if (body.mode === 'guest-status') {
    if (!isUuid(reportId) || !isUuid(body.clientRequestId)) return jsonResponse({ error: 'Invalid payment reference' }, 400);
    const { data, error } = await admin.from('cleanup_contributions')
      .select('id,status,principal_amount_cents,total_amount_cents,show_contributor_name,pricing_version,stripe_payment_intent_id')
      .eq('report_id', reportId).eq('guest_funding', true).eq('client_request_id', await guestLedgerId(body.clientRequestId)).maybeSingle();
    if (error) return jsonResponse({ error: 'Unable to check this contribution' }, 503);
    if (!data) return jsonResponse({ contribution: null });
    const { stripe_payment_intent_id, ...contribution } = data;
    try {
      const providerState = stripe_payment_intent_id && contribution.status === 'payment_pending'
        ? (await stripeClient().paymentIntents.retrieve(stripe_payment_intent_id)).status : null;
      return jsonResponse({ contribution, providerState });
    } catch {
      return jsonResponse({ error: 'Unable to check this contribution' }, 503);
    }
  }
  const rawRequestId = body.clientRequestId;
  const principalAmountCents = body.principalAmountCents;
  if (body.mode === 'quote') {
    if (!Number.isInteger(principalAmountCents)
      || Number(principalAmountCents) < MIN_CLEANUP_CONTRIBUTION_CENTS
      || Number(principalAmountCents) > MAX_CLEANUP_CONTRIBUTION_CENTS) {
      return jsonResponse({ error: 'Enter an amount from $1 to $1,000' }, 400);
    }
    const { data, error } = await admin.from('cleanup_pricing_config').select('pricing_version').eq('id', true).single();
    if (error || !data || ![1, 2].includes(data.pricing_version)) {
      return jsonResponse({ error: 'Pricing is temporarily unavailable. No payment has been made.' }, 503);
    }
    const principal = Number(principalAmountCents);
    const fee = data.pricing_version === 2 ? Math.floor((principal + 2) / 5) + (principal < 500 ? 50 : 0) : Math.floor((principal + 5) / 10);
    // Read-only quote. Reservation rechecks this version under its pricing lock.
    return jsonResponse({ principalAmountCents: principal, platformFeeCents: fee,
      totalAmountCents: principal + fee, pricingVersion: data.pricing_version, currency: 'usd', supportsContributorVisibility: true });
  }
  const user = await authenticatedUser(request, admin);
  const memberId = user && !user.is_anonymous ? user.id : null;
  if (!memberId && !guest) return jsonResponse({ error: 'A Litterbugs account is required for member checkout' }, 401);
  if (memberId && guest) return jsonResponse({ error: 'Your sign-in changed. Reopen the cleanup fund.' }, 409);
  const receiptEmail = guest ? (typeof body.receiptEmail === 'string' ? body.receiptEmail.trim() : '') : user?.email;
  if (guest && (!receiptEmail || receiptEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiptEmail))) {
    return jsonResponse({ error: 'Enter an email for your receipt.' }, 400);
  }
  if (body.showContributorName !== undefined && typeof body.showContributorName !== 'boolean') {
    return jsonResponse({ error: 'Choose whether to show your name.' }, 400);
  }
  if (
    !isUuid(reportId)
    || !isUuid(rawRequestId)
    || !Number.isInteger(principalAmountCents)
    || Number(principalAmountCents) < MIN_CLEANUP_CONTRIBUTION_CENTS
    || Number(principalAmountCents) > MAX_CLEANUP_CONTRIBUTION_CENTS
  ) {
    return jsonResponse({ error: "Enter an amount from $1 to $1,000" }, 400);
  }

  const clientRequestId = guest ? await guestLedgerId(rawRequestId) : rawRequestId;
  const stripe = stripeClient();
  try {
    const { data: contribution, error: reservationError } = await admin.rpc(
      typeof body.showContributorName === 'boolean' ? "reserve_named_cleanup_contribution" : "reserve_cleanup_contribution", {
        target_report_id: reportId,
        target_contributor_id: memberId,
        target_client_request_id: clientRequestId,
        principal_cents: Number(principalAmountCents),
        expected_pricing_version: body.pricingVersion === undefined ? 1 : body.pricingVersion,
        receipt_email: receiptEmail ?? null,
        ...(typeof body.showContributorName === 'boolean' ? { show_name: guest ? false : body.showContributorName } : {}),
      },
    );
    if (reservationError) throw reservationError;
    // Reuse the ledger's original PaymentIntent, even beyond Stripe's 24-hour
    // idempotency retention. Never recalculate prices for an existing payment.
    if (!contribution.stripe_payment_intent_id
      && Date.now() - Date.parse(contribution.created_at) > 23 * 60 * 60 * 1000) {
      return jsonResponse({ error: "Your earlier payment needs a status check. Open Payments or contact support before paying again." }, 409);
    }
    const paymentIntent = contribution.stripe_payment_intent_id
      ? await stripe.paymentIntents.retrieve(contribution.stripe_payment_intent_id)
      : await stripe.paymentIntents.create({
        amount: contribution.total_amount_cents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        description: "Litterbugs cleanup fund contribution",
        ...(contribution.stripe_receipt_email ? { receipt_email: contribution.stripe_receipt_email } : {}),
        transfer_group: `cleanup_report_${reportId}`,
        metadata: {
          purpose: "cleanup_fund",
          report_id: reportId,
          ...(memberId ? { contributor_id: memberId } : { guest_funding: "true" }),
          client_request_id: clientRequestId,
          principal_amount_cents: String(contribution.principal_amount_cents),
          platform_fee_cents: String(contribution.platform_fee_cents),
          pricing_version: String(contribution.pricing_version),
        },
      }, { idempotencyKey: `cleanup-reservation-${contribution.id}` });

    if (paymentIntent.amount !== contribution.total_amount_cents
      || paymentIntent.currency !== "usd"
      || paymentIntent.metadata.report_id !== reportId
      || (guest ? paymentIntent.metadata.guest_funding !== "true" : paymentIntent.metadata.contributor_id !== memberId)
      || paymentIntent.metadata.client_request_id !== clientRequestId
      || paymentIntent.metadata.principal_amount_cents !== String(contribution.principal_amount_cents)
      || paymentIntent.metadata.platform_fee_cents !== String(contribution.platform_fee_cents)
      || Number(paymentIntent.metadata.pricing_version ?? 1) !== contribution.pricing_version) {
      throw new Error("cleanup_contribution_idempotency_mismatch");
    }
    if (!contribution.stripe_payment_intent_id) {
      const { error } = await admin.rpc("attach_cleanup_payment_intent", {
        target_contribution_id: contribution.id,
        payment_intent_id: paymentIntent.id,
      });
      if (error) throw error;
    }
    if (!paymentIntent.client_secret) throw new Error("Stripe did not return a client secret");
    if (!["requires_payment_method", "requires_confirmation", "requires_action"].includes(paymentIntent.status)) {
      return jsonResponse({ error: "This payment has already been submitted or closed. Check Payments before paying again." }, 409);
    }
    // A guest may correct a receipt address when resuming an unpaid intent.
    if (guest && receiptEmail && paymentIntent.receipt_email !== receiptEmail) {
      await stripe.paymentIntents.update(paymentIntent.id, { receipt_email: receiptEmail });
    }
    return jsonResponse({
      contributionId: contribution.id,
      paymentIntentClientSecret: paymentIntent.client_secret,
      publishableKey: requiredEnv("STRIPE_PUBLISHABLE_KEY"),
      principalAmountCents: contribution.principal_amount_cents,
      platformFeeCents: contribution.platform_fee_cents,
      totalAmountCents: contribution.total_amount_cents,
      pricingVersion: contribution.pricing_version,
      showContributorName: contribution.show_contributor_name ?? null,
      currency: "usd",
    });
  } catch (error) {
    const message = errorMessage(error);
    const pricingChanged = /cleanup_pricing_changed/i.test(message);
    const expected = /payments_disabled|financial_review_disabled|report_not_open_for_funding|report_paused_for_issue|cleanup_report_not_found|cleanup_contribution_idempotency_mismatch/i.test(message);
    console.error("Unable to create cleanup contribution", error);
    return jsonResponse({
      error: pricingChanged
        ? "Contribution pricing has changed. Refresh the website or update the app before starting a new payment. No payment has been made."
        : expected
        ? "This report is not accepting cleanup fund contributions right now"
        : "We couldn’t start the contribution. Please try again.",
    }, pricingChanged || expected ? 409 : 500);
  }
}
