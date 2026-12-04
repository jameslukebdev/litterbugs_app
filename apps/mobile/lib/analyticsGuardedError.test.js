import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAnalyticsForTests, captureGuardedError } from './analytics';

describe('guarded render errors', () => {
  let client;
  beforeEach(() => {
    client = { captureException: vi.fn() };
    __resetAnalyticsForTests({ testClient: client });
  });

  it('sends the error with the guard name and a bounded component stack', () => {
    const error = new TypeError('boom');
    expect(captureGuardedError(error, { guard: 'report_details', componentStack: `\n    in Panel${' '.repeat(5000)}` })).toBe(true);
    const [sent, properties] = client.captureException.mock.calls[0];
    expect(sent).toBe(error);
    expect(properties.crash_guard).toBe('report_details');
    expect(properties.$exception_component_stack.length).toBe(4000);
  });

  it('does nothing without a client and never throws', () => {
    __resetAnalyticsForTests({ testClient: null });
    expect(captureGuardedError(new Error('x'), { guard: 'app' })).toBe(false);
    __resetAnalyticsForTests({ testClient: { captureException: () => { throw new Error('sdk'); } } });
    expect(captureGuardedError(new Error('x'), { guard: 'app' })).toBe(false);
  });
});
