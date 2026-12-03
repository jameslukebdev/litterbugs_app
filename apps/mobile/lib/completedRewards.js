import { withSearchRewards } from '@litterbugs/report-contract';
import { supabase } from './supabase';
export const reportRewardCents = report => report.cleanup_state === 'completed' ? report.completedRewardCents : report.funded_amount_cents;
export const withCompletedRewards = reports => withSearchRewards(supabase, reports);
