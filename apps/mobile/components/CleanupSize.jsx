import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { cleanupSize, needsTruck, SEVERITY_LEVELS } from '@litterbugs/report-contract';
import { getSeveritySelectionColors } from '../lib/severitySelectionColors';
import { colors } from '../lib/theme';

export function TruckTag({ items }) {
  return <View style={styles.truck}><Ionicons name="car-outline" size={14} color={colors.red} />
    <Text style={styles.truckText}>{items?.length ? items.join(' · ') + ' · ' : ''}Truck</Text></View>;
}

export function SizeFacts({ size, compact = false }) {
  const facts = [
    ['time-outline', size.time],
    [size.icon, size.people, size.people === '1' ? 'person' : 'people'],
    ['bag-handle-outline', compact ? size.bags + ' bags' : size.bags, 'bags'],
  ];
  return <View style={[styles.row, compact && styles.compact]}>
    {facts.map(([icon, label, unit]) => <View key={icon} style={[styles.fact, !compact && styles.tile]}>
      <Ionicons name={icon} size={14} color={colors.body} /><Text style={[styles.factText, !compact && styles.value]}>{label}</Text>
      {!compact && unit && <Text style={styles.unit}>{unit}</Text>}
    </View>)}
  </View>;
}

export function CleanupSizePanel({ report }) {
  const size = cleanupSize(report.severity);
  const palette = getSeveritySelectionColors(SEVERITY_LEVELS.indexOf(size.level));
  const truck = needsTruck(report);
  return <View accessible accessibilityLabel={size.accessibleLabel + (truck ? ', Truck' : '')}
    style={[styles.panel, { backgroundColor: palette.backgroundColor, borderColor: palette.borderColor }]}>
    <View style={styles.head}><View style={styles.nameRow}>
      <Ionicons name={size.icon} size={21} color={palette.foregroundColor} />
      <Text style={[styles.title, { color: palette.foregroundColor }]}>{size.name}</Text>
    </View>{truck && <TruckTag />}</View>
    <SizeFacts size={size} />
  </View>;
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 12, gap: 9 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 5 },
  compact: { marginTop: 4, flexWrap: 'wrap', columnGap: 8 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tile: { flex: 1, flexDirection: 'column', justifyContent: 'flex-start', backgroundColor: '#ffffffcf', borderRadius: 8, paddingVertical: 7, paddingHorizontal: 2 },
  value: { fontWeight: '700', fontSize: 15 },
  unit: { color: colors.muted, fontSize: 11 },
  factText: { fontSize: 13, color: colors.body },
  truck: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: 99, gap: 4, backgroundColor: '#ffe6e7', paddingHorizontal: 7, paddingVertical: 2 },
  truckText: { flexShrink: 1, fontSize: 12, fontWeight: '700', color: '#94313a' },
});
