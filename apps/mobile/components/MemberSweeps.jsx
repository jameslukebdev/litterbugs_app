import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { bagsLabel, milesLabel, sweepDuration, sweepMinutes } from '../lib/sweeps';
import { colors, fonts } from '../lib/theme';

/** A member's street sweeps as a row of cards, newest first. Nothing shows until they have one. */
export default function MemberSweeps({ sweeps, onOpen }) {
  if (!sweeps?.length) return null;
  return (
    <View>
      <Text style={styles.title}>Sweeps</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {sweeps.map((sweep) => (
          <TouchableOpacity key={sweep.id} style={styles.card} onPress={() => onOpen(sweep.id)} accessibilityRole="button"
            accessibilityLabel={`${sweep.street}, ${sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at))}, ${bagsLabel(sweep.bags)}`}>
            {sweep.photoUrl ? <Image source={{ uri: sweep.photoUrl }} style={styles.photo} /> : <View style={styles.photo} />}
            <Text style={styles.street} numberOfLines={1}>{sweep.street}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {[sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at)), sweep.distance_m != null ? milesLabel(sweep.distance_m) : null, bagsLabel(sweep.bags)].filter(Boolean).join(' · ')}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { marginHorizontal: 20, marginTop: 24, marginBottom: 10, color: colors.ink, fontSize: 20, fontFamily: fonts.heading },
  row: { gap: 12, paddingHorizontal: 20, paddingBottom: 4 },
  card: { width: 170, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.line, borderBottomWidth: 3, borderBottomColor: colors.edge, backgroundColor: colors.white },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: colors.mist },
  street: { paddingHorizontal: 12, paddingTop: 8, color: colors.ink, fontSize: 15, fontWeight: '700' },
  meta: { paddingHorizontal: 12, paddingBottom: 10, color: colors.muted, fontSize: 12 },
});
