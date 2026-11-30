import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import BrandBug from './components/BrandBug';
import SweepRouteMap from './components/SweepRouteMap';
import { LoadFailure } from './components/ui';
import { loadTipEligible } from './lib/community';
import { hapticTap } from './lib/haptics';
import { useSession } from './lib/session';
import {
  cheerSweep, firstName, loadSweep, milesLabel, sweepDateLabel, sweepDuration, sweepMinutes, toLatLng,
} from './lib/sweeps';
import { colors, fonts } from './lib/theme';

/** One street sweep: who swept where, the route, the photos, and Tip / Cheer (or Share for your own). */
export default function SweepDetailScreen({ route, navigation }) {
  const sweepId = route?.params?.sweepId;
  const insets = useSafeAreaInsets();
  const { user, isPermanentUser } = useSession();
  const [sweep, setSweep] = useState(undefined);
  const [tippable, setTippable] = useState(false);
  const [cheers, setCheers] = useState(0);
  const [cheered, setCheered] = useState(false);
  const [cheering, setCheering] = useState(false);

  const load = useCallback(() => {
    setSweep(undefined);
    loadSweep(sweepId).then((loaded) => {
      setSweep(loaded);
      setCheers(loaded?.cheers ?? 0);
      setCheered(Boolean(loaded?.cheered));
      if (loaded && !loaded.is_owner) loadTipEligible([loaded.profile_id]).then((eligible) => setTippable(eligible.has(loaded.profile_id))).catch(() => undefined);
    }).catch(() => setSweep(false));
  }, [sweepId]);
  useEffect(load, [load, user?.id]);

  if (sweep === undefined) return <View style={styles.center}><ActivityIndicator color={colors.sweepLine} /></View>;
  if (sweep === false) return <LoadFailure title="Couldn’t load this sweep" onRetry={load} />;
  if (!sweep) return <LoadFailure title="This sweep isn’t available" text="It may have been removed." />;

  const first = firstName(sweep.name);
  const minutes = sweepMinutes(sweep.started_at, sweep.ended_at);
  const points = toLatLng(sweep.route);
  const last = sweep.photoUrls.length - 1;

  const toggleCheer = async () => {
    if (!isPermanentUser) { navigation.navigate('Auth'); return; }
    const want = !cheered;
    hapticTap();
    setCheering(true); setCheered(want); setCheers((value) => value + (want ? 1 : -1));
    try { setCheers(await cheerSweep(sweep.id, want)); } catch { setCheered(!want); setCheers((value) => value - (want ? 1 : -1)); }
    setCheering(false);
  };

  const share = () => { hapticTap(); navigation.navigate('SweepShare', { sweepId: sweep.id }); };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
      <View style={styles.pills}>
        <View style={styles.sweepPill}><BrandBug kind="centipede" size={18} /><Text style={styles.sweepPillText}>Street sweep</Text></View>
        {sweep.is_owner && sweep.status === 'submitted' ? <View style={styles.reviewPill}><Text style={styles.reviewPillText}>In review</Text></View> : null}
        {sweep.is_owner && sweep.status === 'approved' ? <View style={styles.donePill}><BrandBug kind="flower" size={15} /><Text style={styles.donePillText}>+3 points</Text></View> : null}
      </View>
      <Text style={styles.title} accessibilityRole="header">
        <Text onPress={() => (sweep.is_owner ? null : navigation.navigate('PublicProfile', { profileId: sweep.profile_id }))}>{sweep.is_owner ? 'You' : first}</Text> swept {sweep.street}
      </Text>
      <Text style={styles.when}>{sweepDateLabel(sweep.started_at, sweep.ended_at)}</Text>
      {sweep.place_label ? <Text style={styles.place}><Ionicons name="location-outline" size={14} color={colors.muted} /> {sweep.place_label}</Text> : null}

      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statLabel}>Time</Text><Text style={styles.statValue}>{sweepDuration(minutes)}</Text></View>
        {sweep.distance_m != null ? <View style={styles.stat}><Text style={styles.statLabel}>Distance</Text><Text style={styles.statValue}>{milesLabel(sweep.distance_m)}</Text></View> : null}
        <View style={styles.stat}><Text style={styles.statLabel}>Bags</Text><Text style={styles.statValue}>{sweep.bags}</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>Photos</Text><Text style={styles.statValue}>{sweep.photoUrls.length}</Text></View>
      </View>

      <SweepRouteMap points={points} pin={{ latitude: sweep.latitude, longitude: sweep.longitude }} showHiddenEnds={sweep.is_owner} style={styles.map} />

      <View style={styles.actions}>
        {sweep.is_owner ? (
          <TouchableOpacity style={styles.shareButton} onPress={share} accessibilityRole="button">
            <Ionicons name="share-outline" size={19} color={colors.sweepInk} /><Text style={styles.shareText}>Share sweep</Text>
          </TouchableOpacity>
        ) : tippable ? (
          <TouchableOpacity style={styles.tipButton} onPress={() => navigation.navigate('Tip', { profileId: sweep.profile_id, name: sweep.name, role: 'cleaner' })} accessibilityRole="button" accessibilityLabel={`Tip ${first}`}>
            <Ionicons name="heart" size={17} color={colors.needsCleanup} /><Text style={styles.tipText}>Tip {first}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[styles.cheer, cheered && styles.cheered]} onPress={sweep.is_owner ? undefined : toggleCheer}
          disabled={sweep.is_owner || cheering} accessibilityRole="button" accessibilityState={{ selected: cheered }}
          accessibilityLabel={sweep.is_owner ? `${cheers} cheers` : cheered ? 'Cheered' : 'Cheer'}>
          <Ionicons name={cheered ? 'heart' : 'heart-outline'} size={18} color={cheered ? colors.white : colors.sweepLine} />
          <Text style={[styles.cheerText, cheered && { color: colors.white }]}>{sweep.is_owner ? 'Cheers' : cheered ? 'Cheered' : 'Cheer'}</Text>
          <Text style={[styles.cheerCount, cheered && { color: colors.white }]}>{cheers}</Text>
        </TouchableOpacity>
      </View>

      {sweep.photoUrls.map((url, index) => (
        <View key={sweep.photo_paths[index]} style={styles.photoCard}>
          {url ? <Image source={{ uri: url }} style={styles.photo} accessibilityLabel={index === 0 ? 'Start photo' : index === last ? 'Finish photo' : 'Sweep photo'} /> : <View style={styles.photo} />}
          {index === 0 || index === last ? <View style={styles.photoRow}>
            <Text style={styles.photoLabel}>{index === 0 ? 'Start' : 'Finish'}</Text>
            <Text style={styles.photoTime}>{new Date(index === 0 ? sweep.started_at : sweep.ended_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</Text>
          </View> : null}
        </View>
      ))}

      {!sweep.is_owner ? (
        <TouchableOpacity style={styles.ownSweep} onPress={() => { hapticTap(); navigation.navigate('Sweep'); }} accessibilityRole="button">
          <BrandBug kind="centipede" size={24} /><Text style={styles.ownSweepText}>Sweep your own street</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const card = { borderWidth: 1, borderColor: colors.line, borderBottomWidth: 3, borderBottomColor: colors.edge, backgroundColor: colors.white };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  content: { padding: 20, gap: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sweepPill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30 },
  sweepPillText: { color: colors.sweepText, fontSize: 15, fontFamily: fonts.heading },
  reviewPill: { justifyContent: 'center', minHeight: 30 },
  reviewPillText: { color: colors.muted, fontSize: 15, fontFamily: fonts.heading },
  donePill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 30 },
  donePillText: { color: colors.sweepText, fontSize: 15, fontFamily: fonts.heading },
  title: { color: colors.ink, fontSize: 32, lineHeight: 36, fontFamily: fonts.heading },
  when: { color: colors.muted, fontSize: 15 },
  place: { color: colors.muted, fontSize: 15, marginTop: -6 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 4 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 16, ...card },
  statLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  statValue: { color: colors.ink, fontSize: 19, fontFamily: fonts.heading },
  map: { height: 200, marginTop: 4 },
  actions: { gap: 10, marginTop: 4 },
  shareButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 4, backgroundColor: colors.sweepFill },
  shareText: { color: colors.sweepInk, fontSize: 17, fontFamily: fonts.heading },
  tipButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 1.5, borderColor: '#F8D3D7', borderBottomWidth: 3, borderBottomColor: '#ED8F97', backgroundColor: '#FFF0F1' },
  tipText: { color: colors.needsCleanup, fontSize: 17, fontFamily: fonts.heading },
  // Cheer: the sweep's mint, so it reads apart from the pink Tip button.
  cheer: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 4, backgroundColor: colors.sweepFill },
  cheered: { borderColor: colors.sweepLine, borderBottomColor: colors.sweepDeep, backgroundColor: colors.sweepLine },
  cheerText: { color: colors.sweepInk, fontSize: 16, fontFamily: fonts.heading },
  cheerCount: { color: colors.sweepInk, fontSize: 16, fontFamily: fonts.heading },
  photoCard: { overflow: 'hidden', borderRadius: 18, ...card },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: colors.mist },
  photoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 14, paddingVertical: 11 },
  photoLabel: { color: colors.ink, fontSize: 17, fontFamily: fonts.heading },
  photoTime: { color: colors.sweepLine, fontSize: 14, fontWeight: '700' },
  ownSweep: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  ownSweepText: { color: colors.sweepText, fontSize: 16, fontFamily: fonts.heading },
});
