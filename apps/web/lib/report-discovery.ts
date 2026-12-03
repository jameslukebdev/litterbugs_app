import { matchesCleanupSearch, parseCleanupSearch, withSearchTowns, getDistanceMiles, hasReportCoordinates, type SearchReport, type Coordinates, type Database, type MappableReport, type Report } from '@litterbugs/report-contract';
import type { SupabaseClient } from '@supabase/supabase-js';
import { inBoundary, type BoundaryGeometry } from '@/lib/place-geography';
import { withCompletedRewards, reportRewardCents } from '@/lib/cleanup-reward';
import { reportDiscoveryWindow } from '@/lib/report-visibility';
import { withContributorCredits } from '@/lib/contributor-credit';
import { loadContributorCredits } from '@/lib/load-contributor-credits';

export type DiscoveryFilters = {
  status: 'all' | 'available' | 'progress' | 'completed';
  funding: 'all' | 'funded' | 'volunteer';
  severity: 'all' | 'low' | 'medium' | 'high';
  radius: 0 | 5 | 25 | 50;
  query: string;
  searchOrigin?: string;
  scope: 'all' | 'favorites' | 'hidden';
};
export const DEFAULT_DISCOVERY_FILTERS: DiscoveryFilters = { status: 'all', funding: 'all', severity: 'all', radius: 0, query: '', scope: 'all' };
export type DiscoveryArea = Coordinates & { north: number; south: number; west: number; east: number };
export const DISCOVERY_LIMIT = 1000;
const EMPTY_IDS = new Set<string>();

export function readSearchOrigin(value?: string) {
  if (!value || !/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(value)) return null;
  const [latitude,longitude] = value.split(',').map(Number);
  return Math.abs(latitude)<=90 && Math.abs(longitude)<=180 ? {latitude,longitude} : null;
}

export function matchesDiscovery(report: MappableReport | SearchReport, filters: DiscoveryFilters, center?: Coordinates | null, favorites: ReadonlySet<string> = EMPTY_IDS, hidden: ReadonlySet<string> = EMPTY_IDS, geometry?: BoundaryGeometry) {
  if (geometry && !inBoundary(report, geometry)) return false;
  if (filters.scope === 'hidden' ? !hidden.has(report.id) : hidden.has(report.id)) return false;
  if (filters.scope === 'favorites' && !favorites.has(report.id)) return false;
  if (filters.status === 'available' && report.cleanup_state !== 'available') return false;
  if (filters.status === 'completed' && report.cleanup_state !== 'completed') return false;
  if (filters.status === 'progress' && !['claimed', 'completion_submitted', 'changes_requested'].includes(report.cleanup_state ?? '')) return false;
  if (filters.funding === 'funded' && !((reportRewardCents(report) ?? 0) > 0)) return false;
  if (filters.funding === 'volunteer' && (reportRewardCents(report) == null || (reportRewardCents(report) ?? 0) > 0)) return false;
  if (filters.severity !== 'all' && report.severity?.toLowerCase() !== filters.severity) return false;
  if (filters.query.trim() && !matchesCleanupSearch(report, parseCleanupSearch(filters.query),readSearchOrigin(filters.searchOrigin))) return false;
  if (filters.radius) {
    const distance = center ? getDistanceMiles(center, report) : NaN;
    if (!Number.isFinite(distance) || distance > filters.radius) return false;
  }
  return true;
}

export async function collectDiscoveryMatches<T>(fetchPage: (offset: number, size: number) => Promise<T[]>, accepts: (row: T) => boolean, limit = DISCOVERY_LIMIT, pageSize = 500, identity?: (row: T) => string) {
  const matches: T[] = [];
  const seen = new Set<string>();
  for (let offset = 0; matches.length <= limit; offset += pageSize) {
    const rows = await fetchPage(offset, pageSize);
    for (const row of rows) {
      // Pages arrive newest first. Choose the site representative before filtering
      // so an older cleanup cannot replace a current report that fails a filter.
      if (identity) {
        const key = identity(row);
        if (seen.has(key)) continue;
        seen.add(key);
      }
      if (accepts(row)) matches.push(row);
    }
    if (rows.length < pageSize) break;
  }
  return { reports: matches.slice(0, limit), truncated: matches.length > limit };
}

export async function loadDiscoveryReports(client: SupabaseClient<Database>, { filters, area, favorites = EMPTY_IDS, hidden = EMPTY_IDS, signal, geometry, limit = DISCOVERY_LIMIT }: { filters: DiscoveryFilters; area?: DiscoveryArea | null; favorites?: ReadonlySet<string>; hidden?: ReadonlySet<string>; signal?: AbortSignal; geometry?: BoundaryGeometry; limit?: number }) {
  const window = reportDiscoveryWindow();
  const result = await collectDiscoveryMatches<Report>(async (offset, size) => {
    if (signal?.aborted) throw new Error('Obsolete report search');
    let query = client.from('reports').select('*').eq('is_sample', false).eq('is_published', true)
      .is('cancelled_at', null).is('expired_at', null).or(window);
    if (area) {
      query = query.gte('latitude', area.south).lte('latitude', area.north);
      query = area.west <= area.east
        ? query.gte('longitude', area.west).lte('longitude', area.east)
        : query.or(`longitude.gte.${area.west},longitude.lte.${area.east}`);
    }
    if (filters.status === 'available' || filters.status === 'completed') query = query.eq('cleanup_state', filters.status);
    if (filters.status === 'progress') query = query.in('cleanup_state', ['claimed', 'completion_submitted', 'changes_requested']);
    const page = query.order('created_at', { ascending: false }).order('id').range(offset, offset + size - 1);
    const { data, error } = await (signal ? page.abortSignal(signal) : page);
    if (signal?.aborted) throw new Error('Obsolete report search');
    if (error) throw error;
    const rows = await withCompletedRewards(client, data ?? []);
    return filters.query.trim() ? withSearchTowns(client, rows, signal) : rows;
  }, report => hasReportCoordinates(report) && matchesDiscovery(report, filters, area, favorites, hidden, geometry), limit, 500, filters.scope === 'all' ? row => row.cleanup_site_id ?? row.id : undefined);
  const reports = await withContributorCredits(result.reports.filter(hasReportCoordinates), loadContributorCredits);
  if (signal?.aborted) throw new Error('Obsolete report search');
  return { ...result, reports };
}
