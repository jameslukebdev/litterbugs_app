import { describe, expect, it, vi } from 'vitest';
import { ANALYTICS_REPLAY_CHOICE_KEY, analyticsAllowed, analyticsPage, analyticsReferrer, consumeSharedReportAuthResult, drainJourneys, rememberMapSearchSelection, consumeMapSearchSelection, clearParticipationContext, webVitalProperties, journeyProperties, type AnalyticsConfig } from './website-analytics';

const config: AnalyticsConfig = { enabled: true, production: true, gaId: 'G-TEST123', posthogKey: 'phc_test', posthogHost: 'https://us.i.posthog.com' };
describe('analytics privacy boundary', () => {
  it.each(['localhost', '127.0.0.1', 'preview.vercel.app', 'litterbugs.app.example.com'])('never permits %s', hostname => {
    expect(analyticsAllowed(config, hostname)).toBe(false);
  });
  it('requires production, explicit enablement, and both configured providers', () => {
    expect(analyticsAllowed(config, 'litterbugs.app')).toBe(true);
    for (const change of [{ enabled: false }, { production: false }, { gaId: '' }, { posthogKey: '' }, { posthogHost: 'https://unknown.example' }]) {
      expect(analyticsAllowed({ ...config, ...change }, 'litterbugs.app')).toBe(false);
    }
  });
  it('removes report IDs and rejects all private or unknown routes', () => {
    expect(analyticsPage('/reports/private-id')).toBe('/reports/detail');
    for (const path of ['/account', '/account/reports/secret', '/auth/reset-password', '/payment-return', '/admin', '/members/id', '/unreviewed']) {
      expect(analyticsPage(path)).toBeNull();
    }
    expect(analyticsPage('/report-litter')).toBe('/report-litter');
    expect(analyticsPage('/get-app')).toBe('/get-app');
  });
  it('keeps referrer origin only, stripping searches, paths, and tokens', () => {
    expect(analyticsReferrer('https://www.google.com/search?q=private#secret')).toBe('https://www.google.com');
    expect(analyticsReferrer('invalid')).toBe('');
    expect(analyticsReferrer('javascript:alert(1)')).toBe('');
  });
});

it('expires and replaces in-memory search handoffs and clears them on exclusion', () => {
  vi.stubGlobal('window', {});
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    rememberMapSearchSelection('old-choice', 'toolbar_search');
    rememberMapSearchSelection('current-choice', 'empty_search');
    expect(consumeMapSearchSelection('old-choice')).toBeNull();
    expect(consumeMapSearchSelection('current-choice')).toEqual({ placeId: 'current-choice', surface: 'empty_search', started: 1000 });
    expect(consumeMapSearchSelection('current-choice')).toBeNull();
    rememberMapSearchSelection('expired-choice', 'toolbar_search');
    now.mockReturnValue(31001);
    expect(consumeMapSearchSelection('expired-choice')).toBeNull();
    rememberMapSearchSelection('excluded-choice', 'toolbar_search');
    clearParticipationContext();
    expect(consumeMapSearchSelection('excluded-choice')).toBeNull();
  } finally { clearParticipationContext(); now.mockRestore(); vi.unstubAllGlobals(); }
});

it.each([false, true])('consumes a shared-report result once while respecting opt-out (%s)', optedOut => {
  const url = new URL('https://litterbugs.app/map?report=private&shared_report_auth=google%3Asucceeded#map');
  const replaceState = vi.fn((_state, _title, path: string) => { url.href = new URL(path, url).href; });
  vi.stubGlobal('window', { location: url, history: { state: null, replaceState }, dispatchEvent: vi.fn() });
  vi.stubGlobal('localStorage', { getItem: (key: string) => optedOut && key === ANALYTICS_REPLAY_CHOICE_KEY ? 'declined' : null });
  try {
    consumeSharedReportAuthResult();
    consumeSharedReportAuthResult();
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, '', '/map?report=private#map');
    expect(drainJourneys()).toEqual(optedOut ? [] : [
      { event: 'shared_report_sign_in', properties: { stage: 'succeeded', provider: 'google', page_type: '/map' } },
    ]);
  } finally {
    drainJourneys();
    vi.unstubAllGlobals();
  }
});

describe('web vitals and closest-report surfaces', () => {
  it('keeps only the metric name, a rounded value and the rating', () => {
    expect(webVitalProperties({ metric: 'LCP', value: 2412.7, rating: 'needs-improvement' })).toEqual({ metric: 'LCP', value: 2413, rating: 'needs-improvement' });
    expect(webVitalProperties({ metric: 'CLS', value: 0.12345, rating: 'poor' })).toEqual({ metric: 'CLS', value: 0.123, rating: 'poor' });
    expect(webVitalProperties({ metric: 'LCP', value: -1, rating: 'good' })).toBeNull();
    expect(webVitalProperties({ metric: 'FID', value: 10, rating: 'good' })).toBeNull();
    expect(webVitalProperties({ metric: 'INP', value: 80, rating: 'great' })).toBeNull();
  });
  it('accepts the automatic closest-report surface', () => {
    expect(journeyProperties('map_discovery', { stage: 'closest_requested', surface: 'closest_auto' })).toEqual({ stage: 'closest_requested', surface: 'closest_auto' });
  });
});
