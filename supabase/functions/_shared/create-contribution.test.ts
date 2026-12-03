import { createContributionResponse } from './create-contribution.ts';

const assert = (condition: unknown, message = 'Assertion failed') => { if (!condition) throw new Error(message); };
const userId = '91000000-0000-4000-8000-000000000001';
const reportId = '92000000-0000-4000-8000-000000000001';
const requestId = '93000000-0000-4000-8000-000000000001';
function fixture(identity: 'member' | 'guest' | 'anonymous' = 'member') {
  let activeVersion = 2;
  let createCount = 0;
  let attachFailures = 0;
  let row: Record<string, any> | null = null;
  let intent: Record<string, any> | null = null;
  const deps = {
    authenticatedUser: async () => identity === 'guest' ? null : ({ id: userId, email: 'fixture@example.com', is_anonymous: identity === 'anonymous' }),
    requiredEnv: () => 'pk_test_fixture',
    serviceClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { pricing_version: activeVersion }, error: null }) }) }) }), rpc: async (name: string, args: Record<string, any>) => {
      if (name === 'reserve_cleanup_contribution' || name === 'reserve_named_cleanup_contribution') {
        if (row) {
          if (row.report_id !== args.target_report_id || row.principal_amount_cents !== args.principal_cents) return { error: new Error('cleanup_contribution_idempotency_mismatch') };
          return { data: row };
        }
        if (args.expected_pricing_version !== activeVersion) return { error: new Error('cleanup_pricing_changed') };
        const fee = activeVersion === 2 ? Math.floor((args.principal_cents + 2) / 5) + (args.principal_cents < 500 ? 50 : 0) : Math.floor((args.principal_cents + 5) / 10);
        row = { id: requestId, report_id: reportId, principal_amount_cents: args.principal_cents, platform_fee_cents: fee,
          total_amount_cents: args.principal_cents + fee, pricing_version: activeVersion, stripe_receipt_email: args.receipt_email,
          stripe_payment_intent_id: null, created_at: new Date().toISOString(),
          show_contributor_name: name === 'reserve_named_cleanup_contribution' ? args.show_name : null };
        return { data: row };
      }
      if (attachFailures-- > 0) return { error: new Error('interrupted attachment') };
      row!.stripe_payment_intent_id = args.payment_intent_id;
      return { data: row };
    }}),
    stripeClient: () => ({ paymentIntents: {
      create: async (params: Record<string, any>, options: Record<string, any>) => {
        assert(row, 'Stripe called before reservation');
        assert(options.idempotencyKey === `cleanup-reservation-${requestId}`);
        if (!intent) { createCount++; intent = { ...params, id: 'pi_fixture', client_secret: 'pi_fixture_secret', status: 'requires_payment_method' }; }
        return intent;
      },
      retrieve: async (id: string) => { assert(id === intent!.id); return intent; },
    }}),
  } as unknown as NonNullable<Parameters<typeof createContributionResponse>[1]>;
  const call = (body: Record<string, unknown> = {}) => createContributionResponse(new Request('https://example.com', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reportId, principalAmountCents: 100, clientRequestId: requestId, pricingVersion: 2, ...body }),
  }), deps);
  return { call, get row() { return row!; }, get intent() { return intent!; }, get createCount() { return createCount; },
    set activeVersion(v: number) { activeVersion = v; }, set attachFailures(n: number) { attachFailures = n; } };
}
Deno.test('new $1 charge uses server quote, repeated and concurrent calls reuse one PaymentIntent', async () => {
  const f = fixture();
  const results = await Promise.all([f.call(), f.call(), f.call()]);
  for (const response of results) {
    assert(response.status === 200);
    const data = await response.json();
    assert(data.principalAmountCents === 100 && data.platformFeeCents === 70 && data.totalAmountCents === 170 && data.pricingVersion === 2);
  }
  assert(f.createCount === 1);
});

Deno.test('checkout saves public and anonymous choices without changing the charge or retrying as a second donation', async () => {
  for (const shown of [true, false]) {
    const f = fixture();
    const result = await f.call({ showContributorName: shown });
    const initial = await result.json();
    assert(result.status === 200 && initial.showContributorName === shown);
    assert(initial.totalAmountCents === 170 && initial.principalAmountCents === 100);
    const retry = await (await f.call({ showContributorName: !shown })).json();
    assert(retry.showContributorName === shown && retry.contributionId === initial.contributionId);
    assert(f.createCount === 1, 'privacy retries must reuse the existing charge');
  }
});

Deno.test('invalid anonymity values never create a reservation or charge', async () => {
  for (const showContributorName of [null, 'false', 0, {}, []]) {
    const f = fixture();
    assert((await f.call({ showContributorName })).status === 400);
    assert(!f.row && f.createCount === 0);
  }
});
Deno.test('legacy clients are rejected before Stripe and receive an update message', async () => {
  const f = fixture(); const response = await f.call({ pricingVersion: undefined });
  assert(response.status === 409); assert((await response.json()).error.includes('update the app')); assert(f.createCount === 0);
});
Deno.test('old pending payment keeps original price after activation and after 24 hours', async () => {
  const f = fixture(); f.activeVersion = 1;
  assert((await f.call({ pricingVersion: undefined })).status === 200);
  f.activeVersion = 2; f.row.created_at = '2026-01-01T00:00:00Z'; delete f.intent.metadata.pricing_version;
  const response = await f.call(); const data = await response.json();
  assert(response.status === 200 && data.platformFeeCents === 10 && data.totalAmountCents === 110 && data.pricingVersion === 1);
  assert(f.createCount === 1);
});
Deno.test('interruption after Stripe creation recovers original intent; unsafe aged orphan does not create another', async () => {
  const f = fixture(); f.attachFailures = 1;
  assert((await f.call()).status === 500); assert(f.createCount === 1);
  assert((await f.call()).status === 200); assert(f.createCount === 1);
  f.row.stripe_payment_intent_id = null; f.row.created_at = '2026-01-01T00:00:00Z';
  assert((await f.call()).status === 409); assert(f.createCount === 1);
});
Deno.test('submitted or canceled payments cannot be paid again; declined intent can be retried', async () => {
  const f = fixture(); await f.call();
  for (const status of ['succeeded','processing','canceled']) {
    f.intent.status = status; assert((await f.call()).status === 409);
  }
  f.intent.status = 'requires_payment_method'; assert((await f.call()).status === 200); assert(f.createCount === 1);
});
Deno.test('mismatched identities, totals, and pricing metadata cannot expose a payment secret', async () => {
  const f = fixture(); await f.call();
  assert((await f.call({ principalAmountCents: 500 })).status === 409);
  f.intent.amount = 110; assert((await f.call()).status === 409);
  f.intent.amount = 170; f.intent.metadata.pricing_version = '1'; assert((await f.call()).status === 409);
});
Deno.test('invalid amounts never call Stripe', async () => {
  for (const principalAmountCents of [0,99,100001,100.5,'100']) {
    const f = fixture(); assert((await f.call({ principalAmountCents })).status === 400); assert(f.createCount === 0);
  }
});

Deno.test('read-only quotes follow active pricing without reserving or calling Stripe', async () => {
  const f = fixture();
  for (const version of [1, 2]) {
    f.activeVersion = version;
    const response = await f.call({ mode: 'quote', principalAmountCents: 2000 });
    const quote = await response.json();
    assert(response.status === 200);
    assert(quote.pricingVersion === version);
    assert(quote.platformFeeCents === (version === 1 ? 200 : 400));
    assert(quote.totalAmountCents === (version === 1 ? 2200 : 2400));
    assert(f.createCount === 0 && !f.row);
  }
});
Deno.test('a pricing change between quote and reservation requires a new quote, never a hidden price change', async () => {
  const f = fixture(); f.activeVersion = 1;
  const quote = await (await f.call({ mode: 'quote' })).json();
  f.activeVersion = 2;
  const rejected = await f.call({ pricingVersion: quote.pricingVersion });
  assert(rejected.status === 409 && f.createCount === 0);
  const refreshed = await (await f.call({ mode: 'quote' })).json();
  assert((await f.call({ pricingVersion: refreshed.pricingVersion })).status === 200);
});

Deno.test('guest and anonymous app sessions need a receipt email and explicit guest checkout', async () => {
  for (const identity of ['guest', 'anonymous'] as const) {
    const f = fixture(identity);
    assert((await f.call({ mode: 'quote' })).status === 200);
    assert((await f.call()).status === 401);
    assert((await f.call({ mode: 'guest', receiptEmail: 'bad' })).status === 400);
    assert(f.createCount === 0);
    const body = { mode: 'guest', receiptEmail: 'visitor@example.test', showContributorName: true };
    assert((await f.call(body)).status === 200);
    assert(f.intent.receipt_email === body.receiptEmail && f.row.show_contributor_name === false);
    assert(f.intent.metadata.guest_funding === 'true' && !f.intent.metadata.contributor_id);
  }
  assert((await fixture().call({ mode: 'guest', receiptEmail: 'visitor@example.test' })).status === 409);
});
