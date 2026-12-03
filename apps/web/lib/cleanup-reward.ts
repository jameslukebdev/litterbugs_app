import type { Report } from '@litterbugs/report-contract';

export type ReportWithCleanupReward = Report & { completedRewardCents?: number | null };

export function reportRewardCents(report: ReportWithCleanupReward) {
  return report.cleanup_state === 'completed' ? report.completedRewardCents : report.funded_amount_cents;
}

export { withSearchRewards as withCompletedRewards } from '@litterbugs/report-contract';
