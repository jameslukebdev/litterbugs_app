// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SweepShared } from './sweep-shared';

describe('SweepShared', () => {
  it('celebrates once with the centipede, then drops ?shared from the address', () => {
    window.history.replaceState(null, '', '/sweeps/abc?shared=1');
    const { container } = render(<SweepShared street="Elm Street" />);
    expect(screen.getByRole('status').textContent).toBe('Sweep shared!Thanks for cleaning up Elm Street.');
    expect(container.querySelector('.bug-celebration')).not.toBeNull();
    expect(container.querySelector('img[src*="centipede"]')).not.toBeNull();
    expect(window.location.pathname + window.location.search).toBe('/sweeps/abc');
  });
});
