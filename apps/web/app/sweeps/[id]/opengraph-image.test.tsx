import { writeFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sweep = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@/lib/sweeps-server', () => ({ loadSweep: vi.fn(async () => sweep.current) }));
// The real logo and fonts, read from public/ (their loaders are server-only).
vi.mock('@/lib/social-card-logo', async () => {
  const { readFile } = await import('node:fs/promises');
  return { loadSocialCardLogo: async () => `data:image/png;base64,${(await readFile('public/brand/litterbugs-logo.png')).toString('base64')}` };
});
vi.mock('@/lib/social-card-fonts', async () => {
  const { readFile } = await import('node:fs/promises');
  return { loadSocialCardFonts: async () => [
    { name: 'Inter', data: await readFile('public/fonts/Inter-Regular.ttf'), weight: 400, style: 'normal' },
    { name: 'Inter', data: await readFile('public/fonts/Inter-Bold.ttf'), weight: 700, style: 'normal' },
  ] };
});

import Image from './opengraph-image';
import { routeSvgPath } from '@/lib/sweeps';

const ROUTE = [[36.2168, -81.6746], [36.2172, -81.6731], [36.2181, -81.6722], [36.2190, -81.6705], [36.2199, -81.6690], [36.2205, -81.6672], [36.2214, -81.6660]];

describe('sweep link preview', () => {
  beforeEach(() => {
    // No real map in tests: Google refuses, so the card draws the route on the grid.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    sweep.current = {
      status: 'submitted', is_owner: false, name: 'Maya Jones', street: 'King Street', place_label: 'Boone, NC', bags: 4,
      started_at: '2026-11-15T14:12:00Z', ended_at: '2026-11-15T16:04:00Z', distance_m: 1600, route: ROUTE, photoUrls: [],
    };
  });

  it('draws the street, stats and route as a 1200 x 630 PNG', async () => {
    const response = await Image({ params: Promise.resolve({ id: 'a' }) });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    if (process.env.SWEEP_CARD_OUT) await writeFile(process.env.SWEEP_CARD_OUT, bytes);
  });

  it('is not drawn for a sweep that is not public', async () => {
    sweep.current = { ...sweep.current, status: 'rejected' };
    expect((await Image({ params: Promise.resolve({ id: 'a' }) })).status).toBe(404);
  });

  it('fits a route into the box and needs two points', () => {
    expect(routeSvgPath([{ lat: 1, lng: 1 }], 100, 100)).toBeNull();
    const path = routeSvgPath([{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }], 100, 100, 10)!;
    expect(path).toBe('M10.0 90.0 L90.0 10.0');
  });
});
