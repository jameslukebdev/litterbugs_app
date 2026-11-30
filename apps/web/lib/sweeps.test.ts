import { describe, expect, it } from 'vitest';
import { bagsLabel, decodeRoute, drawnRouteMetres, encodeRoute, sweepDuration, sweepFormPath, sweepMinutes, sweepTimes, sweepTimesProblem } from './sweeps';

describe('street sweep times', () => {
  it('formats durations and bags', () => {
    expect(sweepDuration(112)).toBe('1h 52m');
    expect(sweepDuration(45)).toBe('45m');
    expect(sweepDuration(120)).toBe('2h');
    expect(bagsLabel(1)).toBe('1 bag');
    expect(bagsLabel(4)).toBe('4 bags');
    expect(sweepMinutes('2026-11-15T14:12:00Z', '2026-11-15T16:04:00Z')).toBe(112);
  });

  it('treats a finish before the start as the next day', () => {
    const times = sweepTimes('2026-11-15', '23:30', '00:45');
    expect(times && (times.endedAt.getTime() - times.startedAt.getTime()) / 60000).toBe(75);
  });

  it('rejects bad input, too-short, future and old sweeps', () => {
    const now = new Date(2026, 10, 20, 12, 0);
    expect(sweepTimes('2026-11-15', '9:1', '10:00')).toBeNull();
    expect(sweepTimesProblem(null, now)).toBe('Add the date and times.');
    expect(sweepTimesProblem(sweepTimes('2026-11-20', '10:00', '10:05'), now)).toMatch(/at least 10 minutes/);
    expect(sweepTimesProblem(sweepTimes('2026-11-20', '11:00', '13:00'), now)).toMatch(/future/);
    expect(sweepTimesProblem(sweepTimes('2026-11-01', '09:00', '10:00'), now)).toMatch(/two weeks/);
    expect(sweepTimesProblem(sweepTimes('2026-11-20', '09:12', '11:04'), now)).toBeNull();
  });
});

describe('drawn sweep routes', () => {
  const route = [{ lat: 36.21635, lng: -81.67464 }, { lat: 36.21665, lng: -81.67713 }, { lat: 36.21691, lng: -81.67934 }];

  it('round-trips through the form link', () => {
    const decoded = decodeRoute(encodeRoute(route));
    expect(decoded).toEqual(route);
    const link = new URL(sweepFormPath(36.21665, -81.67713, route), 'https://litterbugs.app');
    expect(link.pathname).toBe('/sweeps/new');
    expect(decodeRoute(link.searchParams.get('route')!)).toEqual(route);
    expect(Math.round(drawnRouteMetres(route))).toBe(426);
  });

  it('rejects junk, single points and too many points', () => {
    expect(decodeRoute('not a route!!')).toBeNull();
    expect(decodeRoute(encodeRoute([route[0]]))).toBeNull();
    const many = Array.from({ length: 200 }, (_, i) => ({ lat: 36.2 + i * 0.0001, lng: -81.68 }));
    expect(decodeRoute(encodeRoute(many))).toBeNull();
    expect(sweepFormPath(36.2, -81.6)).toBe('/sweeps/new?lat=36.200000&lng=-81.600000');
  });
});

describe('sweepNodes', () => {
  it('keeps well-formed photo, bag and report nodes in time order', async () => {
    const { sweepNodes } = await import('./sweeps');
    const nodes = sweepNodes([
      { kind: 'bag', at: '2026-11-30T10:20:00Z', lat: 36.2, lng: -81.6 },
      { kind: 'photo', at: '2026-11-30T10:00:00Z', lat: 36.1, lng: -81.6, photo: 0 },
      { kind: 'report', at: '2026-11-30T10:40:00Z', lat: 36.3, lng: -81.6, report_id: 'r1' },
      { kind: 'photo', at: 'soon', lat: 1, lng: 1, photo: 1 },
      { kind: 'photo', at: '2026-11-30T10:00:00Z', lat: 1, lng: 1, photo: 1.5 },
      { kind: 'mystery', at: '2026-11-30T10:00:00Z', lat: 1, lng: 1 },
      null,
    ]);
    expect(nodes.map(node => node.kind)).toEqual(['photo', 'bag', 'report']);
    expect(sweepNodes('nope')).toEqual([]);
  });
});
