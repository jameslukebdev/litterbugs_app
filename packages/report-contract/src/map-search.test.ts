import { describe, it, expect } from 'vitest';
import {
  cleanupSuggestions,
  parseCleanupSearch,
  matchesCleanupSearch,
  reportTownPlaces,
  searchRows,
} from './map-search';

const creek = {
  id: 'creek',
  user_id: null,
  latitude: 36.2,
  longitude: -81.6,
  title: 'Creek behind Circle K',
  litter_types: ['Bottles'],
  searchTown: 'Boone, NC',
  cleanup_state: 'available',
  cleanup_plan: { hours: '1.5', haul: true },
};
const short = {
  ...creek,
  id: 'short',
  title: 'Roadside cans',
  cleanup_plan: { hours: '1' },
  litter_types: ['Cans'],
};
const rows = [creek, short];
describe('map bar suggestions', () => {
  it('uses the recorded people, time, litter tags, and town together', () => {
    expect(cleanupSuggestions(rows, 'solo up to 1 hr 30 min bottles near Boone')).toEqual([creek]);
    expect(cleanupSuggestions(rows, 'solo under 90 min bottles')).toEqual([]);
    expect(cleanupSuggestions(rows, 'truck')).toEqual([creek]);
    expect(
      matchesCleanupSearch({ ...creek, cleanup_plan: null }, parseCleanupSearch('under 2 hours')),
    ).toBe(false);
  });
  it('distinguishes a title, an exact place, and a search for cleanup details', () => {
    const places = reportTownPlaces(rows, 'Boone');
    expect(places).toHaveLength(1);
    expect(searchRows('Circle K', [creek], [])[0].kind).toBe('report');
    expect(searchRows('Boone', rows, places)[0].kind).toBe('place');
    expect(searchRows('one person cans', [short], [])[0].kind).toBe('query');
  });
  it('keeps active and finished cleanups distinct', () => {
    const working = { ...short, cleanup_state: 'claimed' };
    expect(matchesCleanupSearch(working, parseCleanupSearch('being cleaned'))).toBe(true);
    expect(matchesCleanupSearch(working, parseCleanupSearch('cleaned'))).toBe(false);
  });
});
