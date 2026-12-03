import type { Report } from '@litterbugs/report-contract';

export type ReportWithCleanupReward = Report & { completedRewardCents?: number | null };

export function reportRewardCents(report: {cleanup_state?: string | null; funded_amount_cents?: number | null; completedRewardCents?: number | null}) {
  return report.cleanup_state === 'completed' ? report.completedRewardCents : report.funded_amount_cents;
}

export { withSearchRewards as withCompletedRewards } from '@litterbugs/report-contract';
