import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

const { addRoutePoints, clock, routeMetres, simplifyRoute, splitHiddenEnds, sweepDuration } = await import('./sweeps');

const fix = (latitude, longitude, seconds, accuracy = 5) => ({ coords: { latitude, longitude, accuracy }, timestamp: seconds * 1000 });
// About 11 m per 0.0001° of latitude.
const walk = (count, step = 0.0002) => Array.from({ length: count }, (_, i) => fix(36.2 + i * step, -81.68, i * 20));

describe('street sweep routes', () => {
  it('keeps real movement and skips standing still, poor accuracy and GPS jumps', () => {
    const points = addRoutePoints([], [
      fix(36.2, -81.68, 0),
      fix(36.20003, -81.68, 10), // 3 m: standing still
      fix(36.2003, -81.68, 20, 120), // poor accuracy
      fix(36.2003, -81.68, 30), // 33 m in 30 s: walking
      fix(36.21, -81.68, 31), // 1 km in a second: a jump
    ]);
    expect(points).toHaveLength(2);
    expect(Math.round(routeMetres(points))).toBe(33);
  });

  it('returns the same list when nothing new was kept', () => {
    const points = addRoutePoints([], [fix(36.2, -81.68, 0)]);
    expect(addRoutePoints(points, [fix(36.2, -81.68, 5)])).toBe(points);
  });

  it('hides the first and last 200 m, and everything on a short route', () => {
    const points = addRoutePoints([], walk(60)); // about 1.3 km
    const { start, middle, end } = splitHiddenEnds(points);
    expect(routeMetres(start)).toBeGreaterThanOrEqual(200);
    expect(routeMetres(end)).toBeGreaterThanOrEqual(200);
    expect(middle.length).toBeGreaterThan(2);
    expect(splitHiddenEnds(points.slice(0, 10)).middle).toEqual([]);
  });

  it('simplifies long routes keeping both ends', () => {
    const points = addRoutePoints([], walk(500));
    const simple = simplifyRoute(points, 50);
    expect(simple).toHaveLength(50);
    expect(simple[0]).toBe(points[0]);
    expect(simple[49]).toBe(points[points.length - 1]);
  });

  it('formats time', () => {
    expect(clock(4062)).toBe('1:07:42');
    expect(sweepDuration(112)).toBe('1h 52m');
    expect(sweepDuration(45)).toBe('45m');
  });
});

describe('sweep nodes', async () => {
  const { buildSweepNodes, nearestInTime, parseSweepNodes } = await import('./sweeps');
  const points = [
    { latitude: 36.1, longitude: -81.1, t: 1000 },
    { latitude: 36.2, longitude: -81.2, t: 5000 },
    { latitude: 36.3, longitude: -81.3, t: 9000 },
  ];

  it('places photos, bags and reports on the route by time', () => {
    expect(nearestInTime(points, 5200)).toEqual({ latitude: 36.2, longitude: -81.2 });
    const nodes = buildSweepNodes({
      points,
      photos: [{ uri: 'a', at: 900 }, { uri: 'b', at: 9100 }],
      bagTimes: [4800],
      reports: [{ id: 'r1', at: 6000, latitude: 36.25, longitude: -81.25 }],
    });
    expect(nodes.map((node) => node.kind)).toEqual(['photo', 'bag', 'report', 'photo']);
    expect(nodes[0]).toMatchObject({ photo: 0, lat: 36.1, lng: -81.1 });
    expect(nodes[2]).toMatchObject({ report_id: 'r1', lat: 36.25 });
    expect(nodes[3]).toMatchObject({ photo: 1, lat: 36.3 });
  });

  it('leaves out photos that will not be uploaded and anything without a route', () => {
    expect(buildSweepNodes({ points, photos: [{ at: 900 }, { at: 9100 }] }, 1)).toHaveLength(1);
    expect(buildSweepNodes({ points: [], photos: [{ at: 900 }] })).toEqual([]);
  });

  it('keeps only well-formed saved nodes', () => {
    const at = '2026-11-30T10:00:00Z';
    expect(parseSweepNodes([
      { kind: 'photo', at, lat: 1, lng: 1, photo: 0 },
      { kind: 'photo', at, lat: 1, lng: 1, photo: 1.5 },
      { kind: 'bag', at: 'nope', lat: 1, lng: 1 },
      { kind: 'report', at, lat: 1, lng: 1, report_id: 'r' },
    ]).map((node) => node.kind)).toEqual(['photo', 'report']);
    expect(parseSweepNodes(null)).toEqual([]);
  });
});
