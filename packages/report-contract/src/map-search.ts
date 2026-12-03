import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { cleanupEstimate } from './cleanup-plan';
import { withSearchRewards } from './search-rewards';
import { getDistanceMiles, LITTER_OPTIONS } from './report';

type Client = SupabaseClient<Database>;
type Fields = {
  id: string;
  title?: string | null;
  notes_other?: string | null;
  notes_presets?: string[] | null;
  litter_types?: string[] | null;
  types?: string | null;
  cleanup_plan?: unknown;
  severity?: string | null;
  cleanup_state?: string | null;
  funded_amount_cents?: number | null;
  completedRewardCents?: number | null;
  searchTown?: string;
  searchArea?: string;
};
type Point = { latitude: number; longitude: number };
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();
const ignore = new Set([
  'a',
  'an',
  'the',
  'in',
  'on',
  'of',
  'at',
  'with',
  'for',
  'to',
  'near',
  'me',
  'and',
  'cleanup',
  'cleanups',
  'report',
  'reports',
]);
export function parseCleanupSearch(input: string) {
  let text = normalize(input)
    .replace(/\bhalf an hour\b/g, '30 minutes')
    .replace(/\bbeing cleaned\b/g, 'in progress');
  text = text.replace(
    /\b(\d+)\s*(?:hours?|hrs?|h)\s*(?:and )?(\d+)\s*(?:minutes?|mins?|m)\b/g,
    (_, hours, mins) => String(Number(hours) * 60 + Number(mins)) + ' minutes',
  );
  let minutes: number | undefined,
    strict = false,
    people: number | undefined;
  text = text.replace(
    /\b(?:(under|less than|up to|within|at most) )?(\d+(?:\.\d+)?|an?|one|two|four|eight)\s*(minutes?|mins?|hours?|hrs?|h)\b/,
    (_, cap, value, unit) => {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, four: 4, eight: 8 };
      minutes = (words[value] ?? Number(value)) * (unit.startsWith('h') ? 60 : 1);
      strict = cap === 'under' || cap === 'less than';
      return ' ';
    },
  );
  text = text.replace(
    /\b(\d+|one|two|three) (?:people|persons?|cleaners?)\b|\b(solo|by myself|pair|crew)\b/,
    (_, n, tier) => {
      const counts: Record<string, number> = {
        one: 1,
        two: 2,
        three: 3,
        solo: 1,
        'by myself': 1,
        pair: 2,
        crew: 3,
      };
      people = counts[n ?? tier] ?? Number(n);
      return ' ';
    },
  );
  const crew = /\bcrew\b/i.test(input);
  const words = text.split(/\s+/).filter((w) => w && !ignore.has(w));
  const detail = people !== undefined || minutes !== undefined || words.some((w) => detailWords.has(w));
  return { words, people, minutes, strict, crew, detail };
}
const detailWords = new Set(
  normalize(
    [
      ...LITTER_OPTIONS,
      'truck trailer wheelbarrow cart grabber funded volunteer available cleaned',
    ].join(' '),
  ).split(' '),
);
export function matchesCleanupSearch(report: Fields, query: ReturnType<typeof parseCleanupSearch>) {
  const estimate = cleanupEstimate(report.cleanup_plan);
  const people = report.cleanup_plan
    ? estimate.people
    : { Low: 1, Medium: 2, High: 3 }[report.severity as 'Low' | 'Medium' | 'High'];
  if (query.people !== undefined && (query.crew ? (people ?? 0) < 3 : people !== query.people))
    return false;
  if (
    query.minutes !== undefined &&
    (estimate.minutes === null ||
      (query.strict ? estimate.minutes >= query.minutes : estimate.minutes > query.minutes))
  )
    return false;
  const status =
    report.cleanup_state === 'completed'
      ? 'cleaned completed'
      : report.cleanup_state === 'available'
        ? 'available open'
        : 'in progress busy claimed';
  const reward =
    report.cleanup_state === 'completed' ? report.completedRewardCents : report.funded_amount_cents;
  const gear = estimate.gear.map((g) =>
    g === 'Truck' ? 'truck trailer' : g === 'Cart' ? 'cart wheelbarrow' : g,
  );
  const haystack = normalize(
    [
      report.title,
      report.types,
      report.notes_other,
      ...(report.notes_presets ?? []),
      ...(report.litter_types ?? []),
      ...gear,
      report.searchTown,
      report.searchArea,
      status,
      reward == null ? '' : reward > 0 ? 'funded paid' : 'volunteer',
    ]
      .filter(Boolean)
      .join(' '),
  );
  const searchableWords = haystack.split(' ');
  return query.words.every((w) => searchableWords.some((word) => word.startsWith(w)));
}
export async function withSearchTowns<T extends { id: string }>(
  client: Client,
  reports: T[],
  signal?: AbortSignal,
) {
  if (!reports.length) return reports;
  // community_for_reports is also used by the public report pages. It predates the generated client types.
  type Town = {
    report_id: string;
    town: string | null;
    area_name: string;
    name: string;
    region_code: string | null;
  };
  const request = client.rpc(
    'community_for_reports' as never,
    { p_report_ids: reports.map((r) => r.id) } as never,
  );
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error && signal?.aborted) throw error;
  const towns = new Map(((data ?? []) as Town[]).map((t) => [t.report_id, t]));
  return reports.map((r) => {
    const t = towns.get(r.id);
    return t
      ? {
          ...r,
          searchTown: [t.town || t.area_name, t.region_code?.replace(/^US-/, '')]
            .filter(Boolean)
            .join(', '),
          searchArea: t.name,
        }
      : r;
  });
}
export type SearchReport = Fields & Point & { user_id: string | null; searchTown?: string };
export async function loadSearchReports(client: Client, signal: AbortSignal): Promise<SearchReport[]> {
  const rows: SearchReport[] = [];
  const seen = new Set<string>();
  const now = new Date().toISOString();
  for (let from = 0; ; from += 250) {
    const { data, error } = await client
      .from('reports')
      .select(
        'id,user_id,cleanup_site_id,title,latitude,longitude,cleanup_plan,severity,litter_types,types,notes_other,notes_presets,cleanup_state,funded_amount_cents',
      )
      .eq('is_published', true)
      .eq('is_sample', false)
      .is('cancelled_at', null)
      .is('expired_at', null)
      .or(
        'cleanup_state.in.(completed,claimed,completion_submitted,changes_requested),expires_at.gt.' +
          now,
      )
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + 249)
      .abortSignal(signal);
    if (error) throw error;
    const current = (data ?? []).flatMap((r) => {
      const id = r.cleanup_site_id || r.id;
      if (seen.has(id) || r.latitude === null || r.longitude === null) return [];
      seen.add(id);
      return [{ ...r, latitude: r.latitude, longitude: r.longitude }];
    });
    const rewarded = await withSearchRewards(client, current, signal);
    rows.push(...(await withSearchTowns(client, rewarded, signal)));
    if ((data?.length ?? 0) < 250) return rows;
  }
}
export function cleanupSuggestions(reports: SearchReport[], input: string, center?: Point | null) {
  const query = parseCleanupSearch(input),
    phrase = normalize(input);
  const score = (r: SearchReport) => {
    const title = normalize(r.title || '');
    return title === phrase
      ? 3
      : title.includes(phrase)
        ? 2
        : query.words.some((w) => title.includes(w))
          ? 1
          : 0;
  };
  return reports
    .filter((r) => matchesCleanupSearch(r, query))
    .sort(
      (a, b) =>
        score(b) - score(a) || (center ? getDistanceMiles(a, center) - getDistanceMiles(b, center) : 0),
    );
}
export function searchRows<P extends { id: string; label: string }>(
  text: string,
  matches: SearchReport[],
  places: P[],
) {
  type Row = { kind: 'report'; report: SearchReport } | { kind: 'place'; place: P } | { kind: 'query' };
  const query: Row = { kind: 'query' },
    items: Row[] = matches.slice(0, 2).map((report) => ({ kind: 'report', report }));
  const locations: Row[] = places.map((place) => ({ kind: 'place', place }));
  const exact = places.findIndex((place) =>
    [place.label, place.label.split(',')[0]].some((name) => normalize(name) === normalize(text)),
  );
  if (exact >= 0) {
    const [first] = locations.splice(exact, 1);
    return [first, ...items, query, ...locations].slice(0, 5);
  }
  if (parseCleanupSearch(text).detail) return [query, ...items, ...locations].slice(0, 5);
  if (!items.length && locations.length) return [...locations.slice(0, 4), query];
  return [...items, query, ...locations].slice(0, 5);
}
export function searchReportSubtitle(report: SearchReport) {
  return [
    'Report',
    report.searchTown,
    report.cleanup_plan ? cleanupEstimate(report.cleanup_plan).label : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// A town already attached to a public report can be shown while a place provider is loading.
// Its bounds cover the matching report locations, not an administrative boundary.
export function reportTownPlaces(reports: SearchReport[], text: string) {
  const query = normalize(text);
  if (query.length < 2) return [];
  const groups = new Map<string, SearchReport[]>();
  for (const r of reports) {
    const town = r.searchTown;
    if (!town || !normalize(town).startsWith(query)) continue;
    const group = groups.get(town) ?? [];
    group.push(r);
    groups.set(town, group);
  }
  return [...groups].slice(0, 5).map(([label, group]) => {
    const ys = group.map((r) => r.latitude),
      xs = group.map((r) => r.longitude);
    const bounds = {
      north: Math.max(...ys) + 0.008,
      south: Math.min(...ys) - 0.008,
      east: Math.max(...xs) + 0.008,
      west: Math.min(...xs) - 0.008,
    };
    const latitude = (bounds.north + bounds.south) / 2,
      longitude = (bounds.east + bounds.west) / 2;
    return {
      id: 'report-town:' + label,
      label,
      subtitle: 'Town or area · Show on map',
      latitude,
      longitude,
      bounds,
      region: {
        latitude,
        longitude,
        latitudeDelta: bounds.north - bounds.south,
        longitudeDelta: bounds.east - bounds.west,
      },
    };
  });
}
