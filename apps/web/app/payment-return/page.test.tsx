import { beforeEach, expect, it, vi } from 'vitest';
import Page from './page';

const identity = vi.hoisted(() => ({ claims: { sub: 'customer' } as Record<string, unknown> | null }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: identity.claims } }) } }) }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
vi.mock('@/components/payment-return-content', () => ({ PaymentReturnContent: () => null }));
beforeEach(() => { identity.claims = { sub: 'customer' }; });

it('keeps receipt and report identifiers through an expired-session sign-in without forwarding provider secrets', async () => {
  identity.claims = null;
  const next = '/payment-return?contribution=receipt-id&report=report-id';
  await expect(Page({ searchParams: Promise.resolve({ contribution: 'receipt-id', report: 'report-id', payment_intent_client_secret: 'do-not-forward' }) }))
    .rejects.toThrow(`redirect:/sign-in?next=${encodeURIComponent(next)}`);
});
it('requires a permanent account for an anonymous session', async () => {
  identity.claims = { sub: 'guest', is_anonymous: true };
  await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow(`redirect:/sign-in?next=${encodeURIComponent('/payment-return')}`);
});
it('passes authenticated receipt context through and ignores repeated parameters', async () => {
  const page = await Page({ searchParams: Promise.resolve({ contribution: 'receipt-id', report: ['a', 'b'] }) });
  expect(page.props).toEqual({ contribution: 'receipt-id', report: '' });
});

it('keeps only the receipt identifiers through expired-session authentication', async () => {
  identity.claims = null;
  const next = '/payment-return?contribution=receipt&report=report';
  await expect(Page({ searchParams: Promise.resolve({ contribution: 'receipt', report: 'report', returnTo: '/communities/us/nc/boone', payment_intent_client_secret: 'do-not-forward' }) })).rejects.toThrow(`redirect:/sign-in?next=${encodeURIComponent(next)}`);
});
it('does not forward a return URL', async () => {
  const page = await Page({ searchParams: Promise.resolve({ returnTo: 'https://evil.example', report: 'report' }) });
  expect(page.props).toEqual({ contribution: '', report: 'report' });
});

it('returns guests to their report without forwarding Stripe credentials or requiring an account', async () => {
  identity.claims = null;
  const report = '91000000-0000-4000-8000-000000000001';
  await expect(Page({ searchParams: Promise.resolve({ guest: '1', report, payment_intent_client_secret: 'fixture' }) }))
    .rejects.toThrow('redirect:/payment-return?guest=1&report=' + report);
  const page = await Page({ searchParams: Promise.resolve({ guest: '1', report }) });
  expect(page.type).toBe('main');
});
