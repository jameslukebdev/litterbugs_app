import { reportEstimate } from '@litterbugs/report-contract';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from './components/ui';
import { colors } from './lib/theme';

// Website member page rows: a title, then a severity dot with plain words. No thumbnail.
const SEVERITY_DOT = { Low: colors.severityLow, Medium: colors.severityMedium, High: colors.severityHigh };
export default function ProfileReportList({ reports, onReportPress, emptyTitle = "No active reports", emptyText = "Active reports will appear here." }) {
  if (!reports?.length) {
    return <EmptyState bug="ladybug" title={emptyTitle} text={emptyText} />;
  }

  return reports.map((report, index) => {
    const size = reportEstimate({ plan: report.cleanup_plan, severity: report.severity, litterTypes: report.litter_types });
    const label = report.cleanup_state === 'completed' && !report.cleanup_plan ? report.severity : size.label;
    return (
      <TouchableOpacity
        key={report.id}
        style={[styles.row, index > 0 && styles.divider]}
        onPress={() => onReportPress?.(report)}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel={`Open ${report.title || 'litter report'}, ${label}`}
      >
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={2}>{report.title || 'Litter Report'}</Text>
          <View style={styles.meta}>
            <View style={[styles.severityDot, { backgroundColor: SEVERITY_DOT[size.severity] }]} />
            <Text numberOfLines={1} style={styles.severity}>{label}</Text>
            {report.created_at ? (
              <Text style={styles.date}>{new Date(report.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
            ) : null}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
      </TouchableOpacity>
    );
  });
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    paddingHorizontal: 20,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  copy: { flex: 1, marginRight: 8 },
  title: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  meta: { marginTop: 5, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  severityDot: { width: 8, height: 8, borderRadius: 4 },
  severity: { marginRight: 6, color: colors.body, fontSize: 13, fontWeight: '600' },
  date: { color: colors.muted, fontSize: 13 },
});
