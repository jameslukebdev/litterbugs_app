/** Street sweeps: shared shapes and formatting for the log form, the sweep page and the lists. */

export const SWEEP_MIN_MINUTES = 10;
export const SWEEP_MAX_MINUTES = 12 * 60;
export const SWEEP_MAX_PHOTOS = 8;
export const SWEEP_MAX_BAGS = 50;
/** A sweep starts on the map: tap the route, then the form. */
export const SWEEP_LOG_PATH = '/map?view=map&sweep=1';
export const SWEEP_FORM_PATH = '/sweeps/new';
export const SWEEP_MAX_DRAWN_POINTS = 150;

/** The form for a spot (and, when drawn, the route through it, encoded so the link stays short). */
export function sweepFormPath(latitude: number, longitude: number, route: readonly { lat: number; lng: number }[] = []) {
  const params = new URLSearchParams({ lat: latitude.toFixed(6), lng: longitude.toFixed(6) });
  if (route.length > 1) params.set('route', encodeRoute(route));
  return `${SWEEP_FORM_PATH}?${params}`;
}

/** Google's encoded polyline format (5 decimals): compact and safe in a link. */
export function encodeRoute(points: readonly { lat: number; lng: number }[]) {
  let out = '';
  let lastLat = 0;
  let lastLng = 0;
  const encode = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let chunk = '';
    while (v >= 0x20) { chunk += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return chunk + String.fromCharCode(v + 63);
  };
  for (const point of points) {
    const lat = Math.round(point.lat * 1e5);
    const lng = Math.round(point.lng * 1e5);
    out += encode(lat - lastLat) + encode(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }
  return out;
}

/** Decodes encodeRoute; null when the text isn't a valid route. */
export function decodeRoute(text: string, maxPoints = SWEEP_MAX_DRAWN_POINTS): { lat: number; lng: number }[] | null {
  if (!/^[\x3f-\x7e]{2,4000}$/.test(text)) return null;
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= text.length) throw new Error('short');
      byte = text.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  try {
    while (index < text.length) {
      lat += next();
      lng += next();
      const point = { lat: lat / 1e5, lng: lng / 1e5 };
      if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return null;
      points.push(point);
      if (points.length > maxPoints) return null;
    }
  } catch {
    return null;
  }
  return points.length > 1 ? points : null;
}

/** Metres along a route of map points. */
export function drawnRouteMetres(points: readonly { lat: number; lng: number }[]) {
  return points.slice(1).reduce((sum, point, index) => sum + metres(points[index], point), 0);
}

export type SweepDetails = {
  id: string;
  profile_id: string;
  name: string;
  street: string;
  place_label: string | null;
  latitude: number;
  longitude: number;
  started_at: string;
  ended_at: string;
  bags: number;
  distance_m: number | null;
  route: unknown;
  photo_paths: string[];
  status: 'draft' | 'submitted' | 'approved' | 'rejected';
  cheers: number;
  cheered: boolean;
  is_owner: boolean;
  /** Where each bag, photo and cleaned report happened on the route (app sweeps). */
  nodes?: unknown;
  /** Reports cleaned along the way, in route order. */
  reports_cleaned?: { id: string; title: string | null; cleanup_state: string | null }[];
};

export type SweepListItem = {
  id: string;
  street: string;
  place_label: string | null;
  started_at: string;
  ended_at: string;
  bags: number;
  photo_path: string | null;
  cheers: number;
  distance_m: number | null;
};

export type MapSweep = {
  id: string;
  name: string;
  street: string;
  latitude: number;
  longitude: number;
  started_at: string;
  ended_at: string;
  bags: number;
  photo_path: string | null;
  distance_m: number | null;
  /** The route ([[lat, lng], ...]); null for sweeps logged with a single pin. */
  route: [number, number][] | null;
  nodes?: unknown;
};

/** A point on a sweep's route: a bag filled, a photo taken (index into its photos) or a report cleaned. */
export type SweepNode =
  | { kind: 'photo'; at: string; lat: number; lng: number; photo: number }
  | { kind: 'bag'; at: string; lat: number; lng: number }
  | { kind: 'report'; at: string; lat: number; lng: number; report_id: string };

/** The well-formed nodes of a sweep, in time order. */
export function sweepNodes(value: unknown): SweepNode[] {
  if (!Array.isArray(value)) return [];
  const nodes: SweepNode[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const node = item as Record<string, unknown>;
    const { lat, lng, at, kind } = node;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) continue;
    if (kind === 'photo' && Number.isInteger(node.photo) && (node.photo as number) >= 0) nodes.push({ kind, at, lat, lng, photo: node.photo as number });
    else if (kind === 'bag') nodes.push({ kind, at, lat, lng });
    else if (kind === 'report' && typeof node.report_id === 'string') nodes.push({ kind, at, lat, lng, report_id: node.report_id });
  }
  return nodes.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export const sweepPath = (id: string) => `/sweeps/${id}`;
export const isSweepId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export function sweepMinutes(startedAt: string, endedAt: string) {
  return Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000));
}

/** 112 → "1h 52m"; 45 → "45m". */
export function sweepDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`;
}

export const bagsLabel = (bags: number) => `${bags} ${bags === 1 ? 'bag' : 'bags'}`;

export function sweepMiles(metres: number | null) {
  return metres == null ? null : `${(metres / 1609.344).toFixed(1)} mi`;
}

/** "Saturday, November 15" in the visitor's own locale. */
export function sweepDate(iso: string, timeZone?: string) {
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(timeZone ? { timeZone } : {}) });
}

export function sweepTime(iso: string, timeZone?: string) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
}

/** The time zone for a sweep's place: US Eastern unless the longitude says otherwise. */
export function sweepTimeZone(longitude: number) {
  if (longitude > -82.5 && longitude < -66) return 'America/New_York';
  if (longitude > -101 && longitude <= -82.5) return 'America/Chicago';
  if (longitude > -115 && longitude <= -101) return 'America/Denver';
  if (longitude > -125 && longitude <= -115) return 'America/Los_Angeles';
  return undefined;
}

/**
 * Builds a start and finish time from the form's date (YYYY-MM-DD) and times (HH:MM) in the browser's
 * own time zone. A finish earlier than the start is the next day (a sweep past midnight).
 */
export function sweepTimes(date: string, start: string, finish: string): { startedAt: Date; endedAt: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(finish)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [startHour, startMinute] = start.split(':').map(Number);
  const [endHour, endMinute] = finish.split(':').map(Number);
  const startedAt = new Date(year, month - 1, day, startHour, startMinute);
  const endedAt = new Date(year, month - 1, day, endHour, endMinute);
  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) return null;
  if (endedAt <= startedAt) endedAt.setDate(endedAt.getDate() + 1);
  return { startedAt, endedAt };
}

/** The first problem with a logged sweep's times, or null when they're fine. */
export function sweepTimesProblem(times: { startedAt: Date; endedAt: Date } | null, now = new Date()) {
  if (!times) return 'Add the date and times.';
  const minutes = (times.endedAt.getTime() - times.startedAt.getTime()) / 60000;
  if (times.endedAt.getTime() > now.getTime() + 5 * 60000) return 'The finish time is in the future.';
  if (times.startedAt.getTime() < now.getTime() - 14 * 24 * 3600000) return 'Log sweeps from the last two weeks.';
  if (minutes < SWEEP_MIN_MINUTES) return `A sweep is at least ${SWEEP_MIN_MINUTES} minutes.`;
  if (minutes > SWEEP_MAX_MINUTES) return 'A sweep is at most 12 hours.';
  return null;
}

/** Local YYYY-MM-DD and HH:MM for form defaults. */
export function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** [[lat, lng], ...] from the database as map points; anything malformed is dropped. */
export function routePoints(route: unknown): { lat: number; lng: number }[] {
  return Array.isArray(route)
    ? route.filter((pair): pair is [number, number] => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite))
      .map(([lat, lng]) => ({ lat, lng }))
    : [];
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
};

/** The owner's view: the private first and last 200 m apart from the shared middle. */
export function splitHiddenEnds(points: { lat: number; lng: number }[], hide = 200) {
  const total = points.slice(1).reduce((sum, point, index) => sum + metres(points[index], point), 0);
  if (points.length < 2 || total <= hide * 2) return { start: points, middle: [] as typeof points, end: [] as typeof points };
  const start: typeof points = [], middle: typeof points = [], end: typeof points = [];
  let walked = 0;
  points.forEach((point, index) => {
    if (index) walked += metres(points[index - 1], point);
    (walked < hide ? start : walked <= total - hide ? middle : end).push(point);
  });
  if (middle.length) { start.push(middle[0]); end.unshift(middle[middle.length - 1]); }
  return { start, middle, end };
}

/**
 * An SVG path for a route drawn in a `width` × `height` box (north up, `pad` around it), for share
 * cards where no map tiles are available. Returns null for fewer than two points.
 */
export function routeSvgPath(points: { lat: number; lng: number }[], width: number, height: number, pad = 40) {
  if (points.length < 2) return null;
  const midLat = points.reduce((sum, point) => sum + point.lat, 0) / points.length;
  const squash = Math.cos(midLat * Math.PI / 180);
  const xs = points.map(point => point.lng * squash);
  const ys = points.map(point => -point.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1e-6), spanY = Math.max(maxY - minY, 1e-6);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2, offsetY = (height - spanY * scale) / 2;
  return xs.map((x, index) => `${index ? 'L' : 'M'}${((x - minX) * scale + offsetX).toFixed(1)} ${((ys[index] - minY) * scale + offsetY).toFixed(1)}`).join(' ');
}
