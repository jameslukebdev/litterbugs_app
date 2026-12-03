import { describe, expect, it } from 'vitest';
import { addPendingLitterTag, litterTagQuery } from './litter-tags';
import { matchesCleanupSearch, parseCleanupSearch } from './map-search';

describe('litter tags', () => {
  it('adds a multiword label, resolves preset names and ignores repeats', () => {
    const add = (selectedTypes: string[], types: string) => addPendingLitterTag({ selectedTypes, types });
    expect(add([], ' fishing   line ')).toEqual({ selectedTypes: ['fishing line'], types: '' });
    expect(add(['Bottles'], 'bottle')).toEqual({ selectedTypes: ['Bottles'], types: '' });
    expect(add(['Fishing line'], 'FISHING LINE').selectedTypes).toEqual(['Fishing line']);
    expect(add([], 'tire').selectedTypes).toEqual(['Tires']);
  });
  it('matches whole tags including legacy Other, independently of the ordinary keyword parser', () => {
    const query = parseCleanupSearch(litterTagQuery('Fishing line'));
    const report = { id: '1', title: 'Fishing line', notes_other: 'fishing line' };
    expect(matchesCleanupSearch({ ...report, litter_types: ['Fishing lines'] }, query)).toBe(false);
    expect(matchesCleanupSearch({ ...report, litter_types: [' Fishing  LINE '] }, query)).toBe(true);
    expect(matchesCleanupSearch({ ...report, types: 'Fishing line' }, query)).toBe(true);
    expect(matchesCleanupSearch({ ...report, types: 'Fishing line and rope' }, query)).toBe(false);
    expect(matchesCleanupSearch(report, parseCleanupSearch('fishing line'))).toBe(true);
  });
});
