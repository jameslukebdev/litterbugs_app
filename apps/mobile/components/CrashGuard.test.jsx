// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureGuardedError = vi.fn();
vi.mock('../lib/analytics', () => ({ captureGuardedError: (...args) => captureGuardedError(...args) }));
import CrashGuard from './CrashGuard';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let container;
let root;
beforeEach(() => {
  captureGuardedError.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container, { onCaughtError: () => {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Panel({ report }) {
  return <p>{report.cleanup_plan}</p>;
}

describe('CrashGuard', () => {
  it('renders its children when nothing fails', () => {
    act(() => root.render(<CrashGuard name="test"><Panel report={{ cleanup_plan: 'Solo' }} /></CrashGuard>));
    expect(container.textContent).toBe('Solo');
    expect(captureGuardedError).not.toHaveBeenCalled();
  });

  it('keeps the app running, reports the error and shows the fallback', () => {
    const onCatch = vi.fn();
    act(() => root.render(<CrashGuard name="report_details" fallback={<p>Fallback</p>} onCatch={onCatch}><Panel report={null} /></CrashGuard>));
    expect(container.textContent).toBe('Fallback');
    expect(onCatch).toHaveBeenCalledWith(expect.any(TypeError));
    expect(captureGuardedError).toHaveBeenCalledWith(expect.any(TypeError), expect.objectContaining({ guard: 'report_details', componentStack: expect.stringContaining('Panel') }));
  });

  it('renders nothing by default and tries again when the reset key changes', () => {
    act(() => root.render(<CrashGuard name="test" resetKey="a"><Panel report={null} /></CrashGuard>));
    expect(container.textContent).toBe('');
    act(() => root.render(<CrashGuard name="test" resetKey="b"><Panel report={{ cleanup_plan: 'Pair' }} /></CrashGuard>));
    expect(container.textContent).toBe('Pair');
  });

  it('lets a fallback try again', () => {
    let report = null;
    const Fallback = ({ reset }) => <button onClick={reset}>Try again</button>;
    act(() => root.render(<CrashGuard name="app" fallback={Fallback}><Panel report={report} /></CrashGuard>));
    report = { cleanup_plan: 'Crew' };
    act(() => root.render(<CrashGuard name="app" fallback={Fallback}><Panel report={report} /></CrashGuard>));
    expect(container.textContent).toBe('Try again');
    act(() => container.querySelector('button').click());
    expect(container.textContent).toBe('Crew');
  });

  it('survives a failing onCatch handler', () => {
    act(() => root.render(<CrashGuard name="test" fallback={<p>Fallback</p>} onCatch={() => { throw new Error('handler'); }}><Panel report={null} /></CrashGuard>));
    expect(container.textContent).toBe('Fallback');
  });
});
