import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import BrandBug from './BrandBug';
import { cleanupStatusPresentation } from '../lib/cleanupEligibility';
import { cleanupApprovalLabel } from '../lib/cleanupProfile';
import { paymentDisplayStatus, statusLabel } from '../lib/contributionPresentation';
import { formatUsd } from '../lib/funding';
import { paymentTone, statusColors } from '../lib/statusColors';
import { colors } from '../lib/theme';

// Rows for My activity and Payments, matched to the website's account lists
// (apps/web components/account-dialog.tsx): a bold title, small grey lines under
// it, and a chevron. Status is the bug plus coloured words, never a chip.

const shortDate = (value) => (value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  : '');

const dateTime = (value) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Same bugs and words as the map pins; closed reports are plain grey.
function reportStatus(report, closed) {
  if (report.cleanup_state === 'completed') return { label: 'Cleaned up', bug: 'flower', color: colors.done };
  if (closed) return { label: 'Closed', bug: null, color: colors.muted };
  if (report.cleanup_state === 'available') return { label: 'Needs a cleanup', bug: 'ladybug', color: colors.needsCleanup };
  return { label: 'Being cleaned', bug: 'caterpillar', color: colors.beingCleaned };
}

const cleanupRewardStatus = (attempt) => (attempt.dispute_status === 'open'
  ? 'Payout paused for dispute review'
  : attempt.financial_review_status === 'admin_review'
    ? 'Payout paused for review'
    : attempt.financial_review_status === 'better_photos'
      ? 'Replacement photos requested'
      : attempt.first_paid_admin_status === 'pending'
        ? 'First payout is being reviewed'
        : attempt.financial_review_status === 'passed'
          ? 'Payout in 48-hour dispute window'
          : attempt.financial_review_status === 'queued'
            ? 'Photos are being reviewed'
            : attempt.status === 'claimed'
              ? 'Payout held for this cleanup'
              : 'Payout pending');

const payoutStatus = (attempt) => ({
  blocked: 'Awaiting release',
  pending: 'Payout pending',
  processing: 'Sending payout',
  transferred: 'Payout sent',
  failed: 'Payout needs attention',
}[attempt.payout_status] || 'Payout status unavailable');

function ActivityRow({ title, onPress, divided, accessibilityLabel, children }) {
  return (
    <TouchableOpacity
      style={[styles.row, divided && styles.divider]}
      onPress={onPress}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        {children}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
    </TouchableOpacity>
  );
}

export function ReportActivityRow({ report, closed, onPress, divided }) {
  const status = reportStatus(report, closed);
  const title = report.title || 'Litter Report';
  return (
    <ActivityRow title={title} onPress={onPress} divided={divided} accessibilityLabel={`Open ${title}, ${status.label}`}>
      {shortDate(report.created_at) ? <Text style={styles.line}>{shortDate(report.created_at)}</Text> : null}
      <View style={styles.status}>
        {status.bug ? <BrandBug kind={status.bug} size={14} /> : null}
        <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
      </View>
    </ActivityRow>
  );
}

export function CurrentCleanupRow({ attempt, onPress, divided }) {
  const presentation = cleanupStatusPresentation({ cleanup_state: attempt.status }, true);
  const title = attempt.report?.title || 'Litter cleanup';
  return (
    <ActivityRow title={title} onPress={onPress} divided={divided} accessibilityLabel={`Return to ${title}`}>
      {shortDate(attempt.report?.created_at) ? <Text style={styles.line}>{shortDate(attempt.report.created_at)}</Text> : null}
      <Text style={styles.line}>{presentation?.title}{attempt.is_paid ? ` · ${formatUsd(attempt.reward_amount_cents)}` : ''}</Text>
      {attempt.is_paid ? <Text style={styles.line}>{cleanupRewardStatus(attempt)}</Text> : null}
      {attempt.status === 'claimed' && attempt.claim_expires_at ? <Text style={styles.line}>Complete by {dateTime(attempt.claim_expires_at)}</Text> : null}
    </ActivityRow>
  );
}

export function CompletedCleanupRow({ attempt, onPress, divided }) {
  const title = attempt.report?.title || 'Completed litter cleanup';
  return (
    <ActivityRow title={title} onPress={onPress} divided={divided} accessibilityLabel={`Open completed cleanup ${title}`}>
      <Text style={styles.line}>{shortDate(attempt.completed_at) || 'Date unavailable'} · {cleanupApprovalLabel(attempt.approval_method)}</Text>
      {attempt.is_paid ? <Text style={styles.line}>{formatUsd(attempt.reward_amount_cents)} · {payoutStatus(attempt)}</Text> : null}
    </ActivityRow>
  );
}

// A tip someone sent: who it was from, the amount, and their note. Opens the report when the tip was left on one.
export function TipRow({ tip, onPress, divided }) {
  const title = tip.tipper_name ? `Tip from ${tip.tipper_name}` : 'Tip';
  const lines = <>
    <Text style={styles.line}>{formatUsd(tip.tip_amount_cents)} · Sent to Stripe · {shortDate(tip.paid_at || tip.created_at)}</Text>
    {tip.note ? <Text style={styles.line} numberOfLines={2}>“{tip.note}”</Text> : null}
  </>;
  if (onPress) return <ActivityRow title={title} onPress={onPress} divided={divided} accessibilityLabel={`${title}, ${formatUsd(tip.tip_amount_cents)}. Open report`}>{lines}</ActivityRow>;
  return (
    <View style={[styles.row, divided && styles.divider]} accessible accessibilityLabel={`${title}, ${formatUsd(tip.tip_amount_cents)}${tip.note ? `. ${tip.note}` : ''}`}>
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        {lines}
      </View>
    </View>
  );
}

// Website Payments list: report title, "$5.00 contribution · $0.50 fee", status and
// date, with the total charged on the right.
export function ContributionRow({ item, onPress, divided }) {
  const title = item.report?.title || 'Litter report';
  const status = paymentDisplayStatus(item);
  const tone = statusColors[paymentTone(status)];
  return (
    <TouchableOpacity
      style={[styles.row, divided && styles.divider]}
      onPress={onPress}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${formatUsd(item.total_amount_cents)}, ${statusLabel(status)}. View payment details`}
    >
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        <Text style={styles.line}>{formatUsd(item.principal_amount_cents)} contribution · {formatUsd(item.platform_fee_cents)} fee</Text>
        <Text style={styles.line}><Text style={[styles.statusText, { color: tone.color }]}>{statusLabel(status)}</Text>{shortDate(item.created_at) ? ` · ${shortDate(item.created_at)}` : ''}</Text>
      </View>
      <Text style={styles.amount}>{formatUsd(item.total_amount_cents)}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 64, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.white },
  divider: { borderTopWidth: 1, borderTopColor: colors.edge },
  copy: { flex: 1, gap: 3 },
  title: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  line: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  amount: { color: colors.ink, fontSize: 16, fontWeight: '800' },
});
