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
  cheerSweep, firstName, loadSweep, milesLabel, parseSweepNodes, sweepDateLabel, sweepDuration, sweepMinutes, toLatLng,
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
  // Photos (with their picture), bags and reports cleaned, where they happened on the route.
  const nodes = parseSweepNodes(sweep.nodes).map((node, index) => ({
    key: `${node.kind}-${index}`, kind: node.kind, coordinate: { latitude: node.lat, longitude: node.lng },
    ...(node.kind === 'photo' ? { uri: sweep.photoUrls[node.photo] ?? null, number: node.photo + 1 } : {}),
  }));
  const reportsCleaned = Array.isArray(sweep.reports_cleaned) ? sweep.reports_cleaned : [];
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
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
      <SweepRouteMap points={points} pin={{ latitude: sweep.latitude, longitude: sweep.longitude }} nodes={nodes} style={styles.map} />
      <View style={styles.content}>
      <Text style={styles.title} accessibilityRole="header">
        <Text onPress={() => (sweep.is_owner ? null : navigation.navigate('PublicProfile', { profileId: sweep.profile_id }))}>{sweep.is_owner ? 'You' : first}</Text> swept {sweep.street}
      </Text>
      <Text style={styles.when}>{sweepDateLabel(sweep.started_at, sweep.ended_at)}</Text>
      {sweep.place_label ? <Text style={styles.place}><Ionicons name="location-outline" size={14} color={colors.muted} /> {sweep.place_label}</Text> : null}
      {sweep.is_owner && sweep.status === 'submitted' ? <Text style={styles.reviewText}>In review</Text> : null}
      {sweep.is_owner && sweep.status === 'approved' ? <View style={styles.doneRow}><BrandBug kind="flower" size={16} /><Text style={styles.doneText}>+3 points</Text></View> : null}

      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statLabel}>Time</Text><Text style={styles.statValue}>{sweepDuration(minutes)}</Text></View>
        {sweep.distance_m != null ? <View style={styles.stat}><Text style={styles.statLabel}>Distance</Text><Text style={styles.statValue}>{milesLabel(sweep.distance_m)}</Text></View> : null}
        <View style={styles.stat}><Text style={styles.statLabel}>Bags</Text><Text style={styles.statValue}>{sweep.bags}</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>Photos</Text><Text style={styles.statValue}>{sweep.photoUrls.length}</Text></View>
      </View>

      <View style={styles.actions}>
        {sweep.is_owner ? (
          <TouchableOpacity style={styles.shareButton} onPress={share} accessibilityRole="button">
            <Ionicons name="share-outline" size={20} color={colors.reportInk} /><Text style={styles.shareText}>Share sweep</Text>
          </TouchableOpacity>
        ) : tippable ? (
          <TouchableOpacity style={styles.tipButton} onPress={() => navigation.navigate('Tip', { profileId: sweep.profile_id, name: sweep.name, role: 'cleaner' })} accessibilityRole="button" accessibilityLabel={`Tip ${first}`}>
            <Ionicons name="heart" size={19} color={colors.needsCleanup} /><Text style={styles.tipText}>Tip {first}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[styles.cheer, cheered && styles.cheered]} onPress={sweep.is_owner ? undefined : toggleCheer}
          disabled={sweep.is_owner || cheering} accessibilityRole="button" accessibilityState={{ selected: cheered }}
          accessibilityLabel={sweep.is_owner ? `${cheers} cheers` : cheered ? 'Cheered' : 'Cheer'}>
          <BrandBug kind="bee" size={22} playKey={cheered ? cheers : undefined} />
          <Text style={styles.cheerText}>{sweep.is_owner ? 'Cheers' : cheered ? 'Cheered' : 'Cheer'}</Text>
          <Text style={styles.cheerCount}>{cheers}</Text>
        </TouchableOpacity>
      </View>

      {reportsCleaned.length ? (
        <View style={styles.cleanedAlong}>
          <View style={styles.cleanedHead}><BrandBug kind="flower" size={22} /><Text style={styles.cleanedTitle}>Cleaned along the way</Text></View>
          {reportsCleaned.map((report) => (
            <TouchableOpacity key={report.id} style={styles.cleanedItem} accessibilityRole="button"
              onPress={() => { hapticTap(); navigation.navigate('App', { screen: 'Map', params: { reportId: report.id } }); }}>
              <BrandBug kind="flower" size={20} />
              <Text style={styles.cleanedName} numberOfLines={1}>{report.title || 'Litter report'}</Text>
              <Text style={styles.cleanedState}>{report.cleanup_state === 'completed' ? 'Cleaned up' : 'In review'}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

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
      </View>
    </ScrollView>
  );
}

const card = { borderWidth: 1, borderColor: colors.line, borderBottomWidth: 3, borderBottomColor: colors.edge, backgroundColor: colors.white };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  content: { padding: 20, gap: 12 },
  reviewText: { color: colors.muted, fontSize: 15, fontFamily: fonts.heading },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { color: colors.sweepText, fontSize: 15, fontFamily: fonts.heading },
  title: { color: colors.ink, fontSize: 32, lineHeight: 36, fontFamily: fonts.heading },
  when: { color: colors.muted, fontSize: 15 },
  place: { color: colors.muted, fontSize: 15, marginTop: -6 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 4 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 16, ...card },
  statLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  statValue: { color: colors.ink, fontSize: 19, fontFamily: fonts.heading },
  // Full width at the top of the page, edge to edge.
  map: { height: 300, borderRadius: 0, borderWidth: 0, borderBottomWidth: 1, borderBottomColor: colors.line },
  actions: { gap: 10, marginTop: 4 },
  // Share: dragonfly blue (Report Litter's family), for spreading the word.
  shareButton: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 2, borderColor: colors.reportEdge, borderBottomWidth: 4, backgroundColor: colors.reportSoft },
  shareText: { color: colors.reportInk, fontSize: 17, fontFamily: fonts.heading },
  // Tip: the leaderboard's pink heart pill, full width so it is the first thing you see.
  tipButton: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, borderWidth: 1.5, borderColor: '#F8D3D7', borderBottomWidth: 4, borderBottomColor: '#F1AAB2', backgroundColor: '#FFF0F1' },
  tipText: { color: colors.needsCleanup, fontSize: 18, fontFamily: fonts.heading },
  // Cheer: the bee's honey yellow; cheered fills in gold.
  cheer: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 2, borderColor: colors.yellowBorder, borderBottomWidth: 4, backgroundColor: colors.yellowPale },
  cheered: { borderColor: colors.fundEdge, backgroundColor: colors.fundFill },
  cheerText: { color: colors.yellow, fontSize: 16, fontFamily: fonts.heading },
  cheerCount: { color: colors.yellow, fontSize: 16, fontFamily: fonts.heading },
  cleanedAlong: { gap: 8, marginTop: 4 },
  cleanedHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cleanedTitle: { color: colors.ink, fontSize: 20, fontFamily: fonts.heading },
  cleanedItem: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: 16, ...card },
  cleanedName: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 15, fontWeight: '700' },
  cleanedState: { color: colors.sweepText, fontSize: 13, fontWeight: '800' },
  photoCard: { overflow: 'hidden', borderRadius: 18, ...card },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: colors.mist },
  photoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 14, paddingVertical: 11 },
  photoLabel: { color: colors.ink, fontSize: 17, fontFamily: fonts.heading },
  photoTime: { color: colors.sweepLine, fontSize: 14, fontWeight: '700' },
  ownSweep: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  ownSweepText: { color: colors.sweepText, fontSize: 16, fontFamily: fonts.heading },
});
