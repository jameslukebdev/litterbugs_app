import { supabase } from './supabase';

// Street sweeps: shared helpers for recording, posting and showing a sweep. Same database
// functions as the website (supabase/migrations/*street_sweep*).

export const SWEEP_MAX_PHOTOS = 8;
export const SWEEP_MAX_BAGS = 50;
export const SWEEP_MIN_MINUTES = 10;
export const HIDDEN_ENDS_METRES = 200;
export const sweepUrl = (id) => `https://litterbugs.app/sweeps/${id}`;

export function metresBetween(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function routeMetres(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += metresBetween(points[i - 1], points[i]);
  return total;
}

/**
 * Keeps GPS fixes that are accurate and actually moved, so standing still doesn't add distance
 * and a jumpy fix doesn't draw a spike. Returns the new list (same array when nothing was kept).
 */
export function addRoutePoints(points, fixes) {
  let next = points;
  for (const fix of fixes) {
    const { latitude, longitude, accuracy } = fix.coords ?? fix;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    if (Number.isFinite(accuracy) && accuracy > 50) continue;
    const point = { latitude, longitude, t: fix.timestamp ?? Date.now() };
    const last = next[next.length - 1];
    if (last) {
      const moved = metresBetween(last, point);
      const seconds = Math.max(1, (point.t - last.t) / 1000);
      if (moved < 8) continue;
      if (moved / seconds > 12) continue; // faster than 27 mph: a GPS jump, not walking
    }
    next = next === points ? [...points, point] : [...next, point];
  }
  return next;
}

/** At most `max` points for upload, always keeping the first and last. */
export function simplifyRoute(points, max = 4000) {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

/** Splits a route into the hidden start, the shared middle and the hidden end. */
export function splitHiddenEnds(points, hide = HIDDEN_ENDS_METRES) {
  const total = routeMetres(points);
  if (points.length < 2 || total <= hide * 2) return { start: points, middle: [], end: [] };
  const start = [];
  const middle = [];
  const end = [];
  let walked = 0;
  points.forEach((point, index) => {
    if (index) walked += metresBetween(points[index - 1], point);
    if (walked < hide) start.push(point);
    else if (walked <= total - hide) middle.push(point);
    else end.push(point);
  });
  if (middle.length) { start.push(middle[0]); end.unshift(middle[middle.length - 1]); }
  return { start, middle, end };
}

export const toLatLng = (route) => (Array.isArray(route) ? route : [])
  .filter((pair) => Array.isArray(pair) && pair.length === 2)
  .map(([latitude, longitude]) => ({ latitude, longitude }));

export function sweepDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`;
}

export const sweepMinutes = (startedAt, endedAt) => Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000));
export const milesLabel = (metres) => `${(metres / 1609.344).toFixed(1)} mi`;
export const bagsLabel = (bags) => `${bags} ${bags === 1 ? 'bag' : 'bags'}`;
export const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'A Litterbug';

export function clock(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = Math.floor(seconds % 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function sweepDateLabel(startedAt, endedAt) {
  const start = new Date(startedAt);
  const day = start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const time = (date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time(start)} to ${time(new Date(endedAt))}`;
}

function rpcError(error, fallback) {
  const message = error?.message;
  return new Error(typeof message === 'string' && message && !/^(PGRST|JWT)/.test(message) ? message : fallback);
}

export async function createRecordedSweep({ street, placeLabel, points, startedAt, endedAt, bags }) {
  const route = simplifyRoute(points).map(({ latitude, longitude }) => [
    Math.round(latitude * 1e6) / 1e6, Math.round(longitude * 1e6) / 1e6,
  ]);
  const { data, error } = await supabase.rpc('create_recorded_street_sweep', {
    p_street: street.trim().slice(0, 80),
    p_place_label: placeLabel ? placeLabel.slice(0, 120) : null,
    p_route: route,
    p_started_at: new Date(startedAt).toISOString(),
    p_ended_at: new Date(endedAt).toISOString(),
    p_bags: bags,
  });
  if (error || typeof data !== 'string') throw rpcError(error, 'Your sweep couldn’t be saved. Please try again.');
  return data;
}

export async function submitSweep(sweepId, photoPaths) {
  const { error } = await supabase.rpc('submit_street_sweep', { p_sweep_id: sweepId, p_photo_paths: photoPaths });
  if (error) throw rpcError(error, 'Your sweep couldn’t be posted. Please try again.');
}

export async function loadSweep(sweepId) {
  const { data, error } = await supabase.rpc('street_sweep_details', { p_sweep_id: sweepId });
  if (error) throw rpcError(error, 'This sweep couldn’t be loaded.');
  const sweep = Array.isArray(data) ? data[0] : data;
  if (!sweep) return null;
  const urls = await signedSweepPhotos(sweep.photo_paths ?? []);
  return { ...sweep, photoUrls: urls };
}

export async function signedSweepPhotos(paths) {
  const wanted = paths.filter(Boolean);
  if (!wanted.length) return paths.map(() => null);
  const { data } = await supabase.storage.from('sweep_photos').createSignedUrls(wanted, 3600);
  const byPath = new Map((data ?? []).map((item) => [item.path, item.signedUrl]));
  return paths.map((path) => byPath.get(path) ?? null);
}

export async function loadRecentSweeps(days = 30) {
  const { data, error } = await supabase.rpc('recent_street_sweeps', { p_days: days, p_limit: 300 });
  return error || !Array.isArray(data) ? [] : data;
}

export async function loadMemberSweeps(profileId) {
  const { data, error } = await supabase.rpc('member_street_sweeps', { p_profile_id: profileId, p_limit: 24 });
  if (error || !Array.isArray(data)) return [];
  const urls = await signedSweepPhotos(data.map((sweep) => sweep.photo_path ?? ''));
  return data.map((sweep, index) => ({ ...sweep, photoUrl: urls[index] }));
}

export async function cheerSweep(sweepId, cheer) {
  const { data, error } = await supabase.rpc('cheer_street_sweep', { p_sweep_id: sweepId, p_cheer: cheer });
  if (error || typeof data !== 'number') throw rpcError(error, 'Couldn’t cheer right now.');
  return data;
}
