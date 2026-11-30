import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPublicClient } from '@/lib/supabase/public';
import { createClient } from '@/lib/supabase/server';
import { isSweepId, type MapSweep, type SweepDetails, type SweepListItem } from '@/lib/sweeps';

type Untyped = SupabaseClient;
const SIGNED_SECONDS = 3600;

/** A sweep as the signed-in visitor may see it (theirs, or any logged one), with fresh photo links. */
export async function loadSweep(id: string): Promise<(SweepDetails & { photoUrls: string[] }) | null> {
  if (!isSweepId(id)) return null;
  const client = await createClient() as unknown as Untyped;
  const { data, error } = await client.rpc('street_sweep_details', { p_sweep_id: id });
  if (error) throw new Error('This sweep could not be loaded. Please try again.');
  const sweep = (Array.isArray(data) ? data[0] : data) as SweepDetails | undefined;
  if (!sweep) return null;
  return { ...sweep, photoUrls: await signedSweepPhotos(client, sweep.photo_paths) };
}

export async function loadMemberSweeps(profileId: string): Promise<(SweepListItem & { photoUrl: string | null })[]> {
  const client = createPublicClient() as unknown as Untyped;
  const { data, error } = await client.rpc('member_street_sweeps', { p_profile_id: profileId, p_limit: 24 });
  if (error || !Array.isArray(data)) return [];
  const sweeps = data as SweepListItem[];
  const urls = await signedSweepPhotos(client, sweeps.map(sweep => sweep.photo_path ?? ''));
  return sweeps.map((sweep, index) => ({ ...sweep, photoUrl: urls[index] || null }));
}

/** Recent sweeps for the map's pins (no photos: the pin opens the sweep page). */
export async function loadRecentSweeps(days = 30): Promise<MapSweep[]> {
  const client = createPublicClient() as unknown as Untyped;
  const { data, error } = await client.rpc('recent_street_sweeps', { p_days: days, p_limit: 300 });
  return error || !Array.isArray(data) ? [] : data as MapSweep[];
}

/** Signed links in the same order as the paths; an empty string where one can't be signed. */
export async function signedSweepPhotos(client: Untyped, paths: readonly string[]) {
  const wanted = paths.filter(Boolean);
  if (!wanted.length) return paths.map(() => '');
  const { data } = await client.storage.from('sweep_photos').createSignedUrls(wanted, SIGNED_SECONDS);
  const byPath = new Map((data ?? []).map(item => [item.path, item.signedUrl ?? '']));
  return paths.map(path => (path && byPath.get(path)) || '');
}
