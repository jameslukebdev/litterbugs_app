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
