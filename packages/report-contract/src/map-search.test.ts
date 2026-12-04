import { describe, it, expect } from 'vitest';
import {
  cleanupSuggestions,
  parseCleanupSearch,
  matchesCleanupSearch,
  reportTownPlaces,
  searchRows,
  resultRegion,
  searchDropdown,
  searchRefinements,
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
      matchesCleanupSearch({ ...creek, cleanup_plan: null, severity: 'High' }, parseCleanupSearch('under 2 hours')),
    ).toBe(false);
    expect(
      matchesCleanupSearch({ ...creek, cleanup_plan: null, severity: 'Low' }, parseCleanupSearch('under 2 hours')),
    ).toBe(true);
    expect(
      matchesCleanupSearch({ ...creek, cleanup_plan: null, severity: 'Low', litter_types: ['Tires'] }, parseCleanupSearch('truck')),
    ).toBe(true);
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

it('offers a transposition correction without replacing the typed query or changing an exact prefix', () => {
  const result = searchDropdown(rows, 'available bottels', [], null, null, true, '', false);
  expect(result.subtitle).toBe('0 reports');
  expect(result.rows).toContainEqual({
    kind: 'alternative',
    suggestion: { text: 'available bottles', label: 'Did you mean', count: 1 },
  });
  expect(
    searchDropdown(rows, 'bott', [], null, null, true, '', false).rows.some(
      (row) => row.kind === 'alternative',
    ),
  ).toBe(false);
  expect(searchDropdown([], 'bottels', [], null, null, false, '', false).subtitle).toBe(
    'Finding reports…',
  );
});
it('only proposes a change that actually recovers eligible reports', () => {
  const options = searchRefinements(rows, 'available solo up to 30 minutes near Boone');
  expect(options[0]).toEqual({
    text: 'available solo up to 1 hour near Boone',
    label: 'Allow more time',
    count: 1,
  });
  for (const option of options) expect(cleanupSuggestions(rows, option.text)).toHaveLength(option.count);
});
it('uses the resolved geographic reference for distance, including when the map moves', () => {
  const farther = { ...short, latitude: 36.22 };
  const query = 'available within 2 km of Boone';
  expect(cleanupSuggestions([farther, creek], query, farther)).toEqual([]);
  expect(cleanupSuggestions([farther, creek], query, farther, creek)).toEqual([creek]);
  expect(cleanupSuggestions([farther, creek], 'within 2 miles of me', farther, creek)).toEqual([
    creek,
    farther,
  ]);
  expect(searchDropdown(rows, query, [], null, null, true, 'Finding the place…', false).subtitle).toBe(
    'Finding the place…',
  );
});

it('frames all selected reports across the international date line', () => {
  expect(resultRegion([])).toBeNull();
  const region = resultRegion([{latitude:35, longitude:179}, {latitude:36,longitude:-179}])!;
  expect(Math.abs(region.longitude)).toBe(180);
  expect(region.longitudeDelta).toBe(2.5);
  expect(region.latitudeDelta).toBeGreaterThan(1);
});
