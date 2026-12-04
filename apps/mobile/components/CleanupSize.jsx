import { useState } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { reportEstimate } from '@litterbugs/report-contract';
import { colors } from '../lib/theme';

export function CleanupPlanLine({plan}) {
  return <View accessible accessibilityLabel={plan.full} style={styles.line}>
    <View style={[styles.dot, {backgroundColor: colors['severity' + plan.severity]}]}/>
    <Text style={styles.text} numberOfLines={1}>{plan.label}</Text>
  </View>;
}

export function CleanupSizePanel({report}) {
  const [expanded, setExpanded] = useState(false);
  if (!report) return null;
  const plan = reportEstimate({ plan: report.cleanup_plan, severity: report.severity, litterTypes: report.litter_types });
  return <View style={styles.detail}>
    <CleanupPlanLine plan={plan} />
    {!!plan.bags && <Text style={styles.bags}>Estimated trash bags · {plan.bags}</Text>}
    {plan.full !== plan.label && <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)}>
      <Text style={styles.text}>{expanded ? plan.gear.join(', ') : 'Equipment to bring'}</Text>
    </Pressable>}
  </View>;
}
const styles = StyleSheet.create({
  bags: { marginTop: 4, fontSize: 13, color: colors.muted },
  detail: { marginTop: 6, marginBottom: 4 },
  line: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: '600', color: colors.body },
});
