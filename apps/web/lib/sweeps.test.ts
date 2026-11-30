import { describe, expect, it } from 'vitest';
import { bagsLabel, sweepDuration, sweepMinutes, sweepTimes, sweepTimesProblem } from './sweeps';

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
