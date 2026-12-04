import { sameLitterTag } from './litter-tags';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { reportEstimate } from './cleanup-plan';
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
export type SearchOrigin = { latitude: number; longitude: number; label: string };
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
// A geographic phrase is removed before matching report words. A missing origin
// is an unresolved search, never a reason to return reports outside the radius.
const distancePhrase =
  /\b(?:within|less than|under) (\d+(?:\.\d+)?)\s*(miles?|mi|kilometers?|kilometres?|km)\b(?: (?:of|from|around|near) (.+))?$/i;
export function distanceSearch(input: string) {
  if (/^litter:/i.test(input.trim())) return null;
  const match = input.trim().match(distancePhrase);
  if (!match) return null;
  const place = (match[3] || 'map center').trim();
  const miles = Number(match[1]) * (/^k/i.test(match[2]) ? 1 / 1.609344 : 1);
  const kind = /^(me|my location|here)$/i.test(place)
    ? 'device'
    : /^(the )?map( cent(er|re))?$/i.test(place)
      ? 'map'
      : 'place';
  return { miles, place, kind, phrase: match[0] };
}
export function distanceRegion(point: Point, miles: number) {
  return {
    ...point,
    latitudeDelta: Math.min(170, Math.max(0.01, (miles / 69) * 2.25)),
    longitudeDelta: Math.min(
      360,
      Math.max(0.01, (miles / (69 * Math.max(0.01, Math.cos((point.latitude * Math.PI) / 180)))) * 2.25),
    ),
  };
}
export function parseCleanupSearch(input: string) {
  const tag = /^litter:\s*(.+)$/i.exec(input.trim())?.[1]?.trim();
  if (tag) return { tag, words: [] as string[], people: undefined, minutes: undefined, strict: false, crew: false, detail: true, distance: null };
  const distance = distanceSearch(input);
  let text = normalize(distance ? input.trim().slice(0, -distance.phrase.length) : input)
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
  const detail =
    Boolean(distance) ||
    people !== undefined ||
    minutes !== undefined ||
    words.some((w) => detailWords.has(w));
  return { words, people, minutes, strict, crew, detail, distance };
}
const detailWords = new Set(
  normalize(
    [...LITTER_OPTIONS, 'truck trailer wheelbarrow cart grabber funded volunteer available cleaned'].join(
      ' ',
    ),
  ).split(' '),
);
export function matchesCleanupSearch(
  report: Fields & Partial<Point>,
  query: ReturnType<typeof parseCleanupSearch>,
  origin?: Point | null,
) {
  if (query.tag) {
    const labels = [...(report.litter_types ?? []), report.types];
    return labels.some(label => label && sameLitterTag(label, query.tag));
  }
  if (
    query.distance &&
    (!origin ||
      !Number.isFinite(report.latitude) ||
      !Number.isFinite(report.longitude) ||
      getDistanceMiles(report as Point, origin) > query.distance.miles)
  )
    return false;
  const estimate = reportEstimate({ plan: report.cleanup_plan, severity: report.severity, litterTypes: report.litter_types });
  const people = estimate.people;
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
export function cleanupSuggestions(
  reports: SearchReport[],
  input: string,
  center?: Point | null,
  origin?: Point | null,
) {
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
    .filter((r) => matchesCleanupSearch(r, query, origin))
    .sort(
      (a, b) =>
        (query.distance && origin ? getDistanceMiles(a, origin) - getDistanceMiles(b, origin) : 0) ||
        score(b) - score(a) ||
        (center ? getDistanceMiles(a, center) - getDistanceMiles(b, center) : 0),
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
export function searchReportSubtitle(report: SearchReport, origin?: Point | null) {
  return [
    'Report',
    origin
      ? (getDistanceMiles(report, origin) < 0.1 ? '<0.1' : getDistanceMiles(report, origin).toFixed(1)) +
        ' mi'
      : '',
    report.searchTown,
    report.cleanup_state === 'completed' ? '' : reportEstimate({ plan: report.cleanup_plan, severity: report.severity, litterTypes: report.litter_types }).label,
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

type Refinement = { text: string; label: string; count: number };

// One insertion, deletion, substitution, or adjacent transposition. Keep short
// words, numbers and existing prefixes intact ("can" must still match "cans").
function closeSpelling(a: string, b: string) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

export function searchRefinements(
  reports: SearchReport[],
  input: string,
  origin?: Point | null,
): Refinement[] {
  const query = parseCleanupSearch(input);
  if (query.tag || !reports.length || (query.distance && !origin)) return [];
  const suggestions: Refinement[] = [];
  function offer(text: string, label: string) {
    text = text.trim().replace(/\s+/g, ' ');
    if (!text || text === input || suggestions.some((s) => s.text === text)) return;
    const count = cleanupSuggestions(reports, text, origin, origin).length;
    if (count) suggestions.push({ text, label, count });
  }
  const terms = new Set([
    ...detailWords,
    'solo',
    'pair',
    'crew',
    'minutes',
    'hours',
    ...reports.flatMap((r) =>
      normalize(
        [
          r.title,
          r.searchTown,
          r.searchArea,
          r.notes_other,
          ...(r.notes_presets ?? []),
          ...(r.litter_types ?? []),
        ]
          .filter(Boolean)
          .join(' '),
      ).split(' '),
    ),
  ]);
  const termsArray = [...terms];
  const body = query.distance ? input.trim().slice(0, -query.distance.phrase.length) : input;
  for (const word of new Set(query.words)) {
    if (word.length < 4 || termsArray.some((t) => t.startsWith(word))) continue;
    for (const term of termsArray.filter((t) => closeSpelling(word, t))) {
      const corrected = body.replace(new RegExp('\\b' + word.replace(/\./g, '\\.') + '\\b', 'i'), term);
      offer(corrected + (query.distance?.phrase || ''), 'Did you mean');
    }
  }
  if (suggestions.length) return suggestions.sort((a, b) => b.count - a.count).slice(0, 2);
  if (query.minutes !== undefined) {
    for (const cap of [30, 60, 90, 120, 240, 480]) {
      if (cap <= query.minutes) continue;
      const unit = cap % 60 ? cap + ' minutes' : cap / 60 + (cap === 60 ? ' hour' : ' hours');
      const time =
        /(?:\b(?:under|less than|up to|within|at most) )?\b(?:half an hour|(?:\d+(?:\.\d+)?|an?|one|two|four|eight)\s*(?:hours?|hrs?|h|minutes?|mins?)\b(?:\s*(?:and )?\d+\s*(?:minutes?|mins?|m)\b)?)/i;
      offer(input.replace(time, 'up to ' + unit), 'Allow more time');
      if (suggestions.length) break;
    }
  }
  if (query.distance && query.distance.miles > 0) {
    const wider = query.distance.phrase.replace(/\d+(?:\.\d+)?/, (n) => String(Number(n) * 2));
    offer(input.trim().slice(0, -query.distance.phrase.length) + wider, 'Search farther');
  }
  // Keep constraints explicit. Each alternative drops only one search word.
  if (
    query.words.length > 1 ||
    query.people !== undefined ||
    query.minutes !== undefined ||
    query.distance
  ) {
    for (const word of query.words) {
      if (suggestions.length >= 2) break;
      const shortened = body
        .replace(new RegExp('\\b' + word.replace(/\./g, '\\.') + '\\b', 'i'), '')
        .trim()
        .replace(/\b(?:near|in|with|of)\s*$/i, '')
        .trim();
      if (shortened || query.distance)
        offer([shortened, query.distance?.phrase].filter(Boolean).join(' '), 'Try');
    }
  }
  if (!suggestions.length && !query.distance) offer('available', 'Browse instead');
  return suggestions.slice(0, 2);
}

export function reportCount(count: number) {
  return count + (count === 1 ? ' report' : ' reports');
}

export async function communitySearchOrigin(client: Client, place: string): Promise<SearchOrigin | null> {
  const { data, error } = await client.rpc('community_directory' as never, {} as never);
  if (error) return null;
  type Community = Point & { name: string; region_code: string | null; country_name: string };
  const candidates = ((data ?? []) as Community[]).filter((row) => {
    const label = [row.name, row.region_code?.replace(/^US-/, '') || row.country_name].join(', ');
    return (
      [row.name, label].some((name) => normalize(name) === normalize(place)) &&
      Number.isFinite(row.latitude) &&
      Number.isFinite(row.longitude)
    );
  });
  if (candidates.length !== 1) return null;
  const row = candidates[0];
  return {
    latitude: row.latitude,
    longitude: row.longitude,
    label: [row.name, row.region_code?.replace(/^US-/, '') || row.country_name].join(', '),
  };
}

export function searchDropdown<P extends { id: string; label: string }>(
  reports: SearchReport[],
  text: string,
  places: P[],
  center: Point | null | undefined,
  origin: SearchOrigin | null,
  loaded: boolean,
  originStatus: string,
  failed: boolean,
) {
  const distance = distanceSearch(text);
  const resolved = !distance || !!origin;
  const matches = cleanupSuggestions(reports, text, center, origin);
  const complete = loaded && resolved && !failed;
  const subtitle = !resolved
    ? originStatus
    : failed
      ? 'Reports unavailable'
      : !loaded
        ? 'Finding reports…'
        : reportCount(matches.length) + (origin ? ' · From ' + origin.label : '');
  const rows = searchRows(text, matches, distance ? [] : places);
  const alternatives = complete && !matches.length ? searchRefinements(reports, text, origin) : [];
  // Keep exact places first and the count visible, even when four towns match.
  const options = rows.flatMap((row): (typeof row | { kind: 'alternative'; suggestion: Refinement })[] =>
    row.kind === 'query'
      ? [row, ...alternatives.map((suggestion) => ({ kind: 'alternative' as const, suggestion }))]
      : [row],
  );
  // A recovery option must remain reachable in a crowded list of place matches.
  if (alternatives.length && rows[0]?.kind !== 'query' && rows[0]?.kind !== 'report') {
    const queryIndex = options.findIndex((row) => row.kind === 'query');
    if (queryIndex > 1) options.splice(1, 0, ...options.splice(queryIndex, 1 + alternatives.length));
  }
  return {
    matches,
    subtitle,
    rows: options.slice(0, 5),
    hint:
      complete && !matches.length && !alternatives.length
        ? 'Try a shorter report title, a litter type, or a nearby town.'
        : '',
  };
}

// Fit the selected hits, including a cluster that straddles the date line.
export function resultRegion(points: Point[]) {
  if (!points.length) return null;
  const longitudes = points.map((p) => (p.longitude + 360) % 360).sort((a, b) => a - b);
  let gap = -1,
    start = 0;
  for (let i = 0; i < longitudes.length; i++) {
    const next = longitudes[(i + 1) % longitudes.length] + (i === longitudes.length - 1 ? 360 : 0);
    if (next - longitudes[i] > gap) {
      gap = next - longitudes[i];
      start = next % 360;
    }
  }
  const latitudes = points.map((p) => p.latitude);
  const north = Math.max(...latitudes),
    south = Math.min(...latitudes);
  return {
    latitude: (north + south) / 2,
    longitude: ((start + (360 - gap) / 2 + 540) % 360) - 180,
    latitudeDelta: Math.min(180, Math.max(0.032, (north - south) * 1.25)),
    longitudeDelta: Math.min(360, Math.max(0.032, (360 - gap) * 1.25)),
  };
}
