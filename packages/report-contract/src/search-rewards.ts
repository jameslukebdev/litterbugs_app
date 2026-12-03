import type { Database } from './database.types';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function withSearchRewards<T extends { id: string; cleanup_state: string | null }>(
  client: SupabaseClient<Database>,
  reports: T[],
  signal?: AbortSignal,
): Promise<(T & { completedRewardCents?: number | null })[]> {
  const ids = reports
    .filter((report) => report.cleanup_state === 'completed')
    .map((report) => report.id);
  if (!ids.length) return reports;
  const rewards = new Map<string, number>();
  for (let start = 0; start < ids.length; start += 100) {
    const request = client
      .from('cleanup_attempts')
      .select('report_id, is_paid, reward_amount_cents, completed_at')
      .in('report_id', ids.slice(start, start + 100))
      .eq('status', 'completed')
      .order('completed_at', { ascending: false });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error) throw error;
    for (const attempt of data ?? []) {
      if (!rewards.has(attempt.report_id))
        rewards.set(attempt.report_id, attempt.is_paid ? attempt.reward_amount_cents : 0);
    }
  }
  return reports.map((report) =>
    report.cleanup_state === 'completed'
      ? { ...report, completedRewardCents: rewards.get(report.id) ?? null }
      : report,
  );
}
