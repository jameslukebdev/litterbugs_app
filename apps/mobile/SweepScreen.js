import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput,
  TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import MapView, { Polyline } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import BrandBug from './components/BrandBug';
import SweepRouteMap from './components/SweepRouteMap';
import { hapticSuccess, hapticTap } from './lib/haptics';
import { reportCameraPickerOptions } from './lib/reportPhotoSelection';
import { isPhotoOptimizationAvailable } from './lib/photoSafetyPreparation';
import { useSession } from './lib/session';
import {
  SWEEP_MAX_BAGS, SWEEP_MAX_PHOTOS, SWEEP_MIN_MINUTES, clock, createRecordedSweep, milesLabel,
  routeMetres, submitSweep, sweepDuration,
} from './lib/sweeps';
import {
  discardSweep, ensureSweepRecording, finishSweep, readActiveSweep, resumeSweep, startSweep, updateActiveSweep,
  watchActiveSweep,
} from './lib/sweepTracking';
import { uploadSweepPhotos } from './lib/uploadSweepPhotos';
import { colors, fonts } from './lib/theme';

const HOUR = 3600 * 1000;

async function takePhoto() {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert('Camera is off', 'Allow the camera for Litterbugs in Settings to take sweep photos.');
    return null;
  }
  try {
    const result = await ImagePicker.launchCameraAsync(reportCameraPickerOptions({ nativePhotoOptimizationAvailable: isPhotoOptimizationAvailable() }));
    return result.canceled ? null : result.assets?.[0]?.uri ?? null;
  } catch {
    // No camera on this device (or the simulator): choose a photo instead.
    const [uri] = await pickPhotos(1);
    return uri ?? null;
  }
}

async function pickPhotos(remaining) {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: remaining > 1, selectionLimit: remaining, quality: 0.5,
  });
  return result.canceled ? [] : (result.assets ?? []).map((asset) => asset.uri).filter(Boolean);
}

async function streetFor(points) {
  const middle = points[Math.floor(points.length / 2)];
  if (!middle) return { street: '', placeLabel: '' };
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude: middle.latitude, longitude: middle.longitude });
    return {
      street: place?.street ?? '',
      placeLabel: [place?.city ?? place?.subregion, place?.region].filter(Boolean).join(', '),
    };
  } catch {
    return { street: '', placeLabel: '' };
  }
}

function nearestInTime(points, at) {
  let best = null;
  for (const point of points) {
    if (!Number.isFinite(point.t)) continue;
    if (!best || Math.abs(point.t - at) < Math.abs(best.t - at)) best = point;
  }
  return best ? { latitude: best.latitude, longitude: best.longitude } : null;
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    // Catch up straight away, so a sweep never opens on the time this screen was first shown.
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export default function SweepScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { user, isPermanentUser } = useSession();
  const [sweep, setSweep] = useState(undefined);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [here, setHere] = useState(null);

  useEffect(() => {
    let active = true;
    ensureSweepRecording().then((saved) => { if (active) setSweep(saved); });
    const stop = watchActiveSweep((next) => { if (active) setSweep(next); });
    // Background points are saved by the task; read them again every few seconds while open.
    const timer = setInterval(() => readActiveSweep().then((next) => { if (active) setSweep(next); }), 4000);
    return () => { active = false; stop(); clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (sweep) return;
    Location.getLastKnownPositionAsync().then((fix) => fix && setHere(fix.coords)).catch(() => undefined);
  }, [sweep]);

  const recording = Boolean(sweep && !sweep.finishedAt);
  const now = useNow(recording);

  const start = useCallback(async () => {
    setError(null);
    const photo = await takePhoto();
    if (!photo) return;
    setBusy('Starting');
    try {
      await startSweep({ startPhoto: photo });
      hapticSuccess();
      setSweep(await readActiveSweep());
    } catch (caught) {
      setError(caught?.message ?? 'Your sweep couldn’t start.');
    } finally {
      setBusy(null);
    }
  }, []);

  const addPhoto = useCallback(async () => {
    const photo = await takePhoto();
    if (photo) setSweep(await updateActiveSweep((current) => ({ photos: [...current.photos, { uri: photo, at: Date.now() }].slice(-SWEEP_MAX_PHOTOS) })));
  }, []);

  const finish = useCallback(async () => {
    hapticTap();
    const photo = await takePhoto();
    if (photo) await updateActiveSweep((current) => ({ photos: [...current.photos, { uri: photo, at: Date.now() }].slice(-SWEEP_MAX_PHOTOS) }));
    setSweep(await finishSweep());
  }, []);

  if (sweep === undefined) {
    return <View style={styles.center}><ActivityIndicator color={colors.sweepLine} /></View>;
  }

  if (!sweep) {
    return (
      <View style={styles.screen}>
        <MapView
          style={styles.startMap}
          showsUserLocation
          mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
          showsPointsOfInterest={false}
          toolbarEnabled={false}
          region={here ? { latitude: here.latitude, longitude: here.longitude, latitudeDelta: 0.008, longitudeDelta: 0.008 } : undefined}
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={styles.titleRow}>
            <BrandBug kind="centipede" size={30} playOnMount />
            <Text style={styles.title}>Street sweep</Text>
          </View>
          <View style={styles.rows}>
            <View style={styles.row}><Ionicons name="navigate-outline" size={20} color={colors.sweepLine} /><Text style={styles.rowText}>Your route</Text><Text style={styles.rowValue}>Saved as you walk</Text></View>
            <View style={styles.row}><Ionicons name="eye-off-outline" size={20} color={colors.sweepLine} /><Text style={styles.rowText}>Where you start and end</Text><Text style={styles.rowValue}>Kept private</Text></View>
            <View style={[styles.row, styles.rowLast]}><Ionicons name="camera-outline" size={20} color={colors.sweepLine} /><Text style={styles.rowText}>Photos</Text><Text style={styles.rowValue}>Start, every hour, finish</Text></View>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <TouchableOpacity style={styles.cleanButton} onPress={start} disabled={Boolean(busy)} accessibilityRole="button" accessibilityLabel="Take start photo and start the sweep">
            {busy ? <ActivityIndicator color={colors.sweepInk} /> : <Ionicons name="camera" size={21} color={colors.sweepInk} />}
            <Text style={styles.cleanButtonText}>{busy ?? 'Take start photo'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (recording) {
    return <Sweeping sweep={sweep} now={now} insets={insets} onBag={(change) => updateActiveSweep((current) => ({ bags: Math.max(0, Math.min(SWEEP_MAX_BAGS, current.bags + change)) })).then(setSweep)}
      onPhoto={addPhoto} onFinish={finish} />;
  }

  return <Finished sweep={sweep} user={user} signedIn={isPermanentUser} navigation={navigation} insets={insets}
    onResume={async () => setSweep(await resumeSweep())}
    onDiscard={() => Alert.alert('Discard this sweep?', 'Its route and photos will be deleted from this phone.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: async () => { await discardSweep(); navigation.goBack(); } },
    ])} />;
}

function Sweeping({ sweep, now, insets, onBag, onPhoto, onFinish }) {
  const mapRef = useRef(null);
  const points = sweep.points ?? [];
  const metres = useMemo(() => routeMetres(points), [points]);
  const last = points[points.length - 1];
  const elapsed = Math.max(0, now - sweep.startedAt);
  const nextHour = Math.ceil((elapsed + 1) / HOUR) * HOUR;
  const dueIn = Math.max(1, Math.round((nextHour - elapsed) / 60000));
  const lastPhotoAt = sweep.photos[sweep.photos.length - 1]?.at ?? sweep.startedAt;
  const photoDue = now - lastPhotoAt >= HOUR;

  useEffect(() => {
    if (last) mapRef.current?.animateCamera?.({ center: { latitude: last.latitude, longitude: last.longitude } }, { duration: 600 });
  }, [last]);

  return (
    <View style={styles.screen}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        showsUserLocation
        followsUserLocation={Platform.OS === 'ios'}
        mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
        showsPointsOfInterest={false}
        toolbarEnabled={false}
        initialRegion={last ? { latitude: last.latitude, longitude: last.longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 } : undefined}
      >
        {points.length > 1 ? <Polyline coordinates={points} strokeColor={colors.sweepLine} strokeWidth={6} lineCap="round" lineJoin="round" /> : null}
      </MapView>

      <View style={[styles.stats, { top: 12 }]} accessibilityRole="summary">
        <View style={styles.stat}><Text style={styles.statValue}>{clock(elapsed / 1000)}</Text><Text style={styles.statLabel}>Time</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{milesLabel(metres)}</Text><Text style={styles.statLabel}>Distance</Text></View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{sweep.bags}</Text><Text style={styles.statLabel}>Bags</Text>
        </View>
      </View>

      <View style={[styles.liveBottom, { paddingBottom: insets.bottom + 14 }]}>
        <Text style={[styles.photoDue, photoDue && styles.photoDueNow]}>
          <Ionicons name="camera-outline" size={15} color={photoDue ? colors.sweepInk : colors.muted} />{' '}
          {photoDue ? `Hour ${Math.floor(elapsed / HOUR)} photo` : `Hour ${Math.ceil((elapsed + 1) / HOUR)} photo in ${dueIn} min`}
        </Text>
        <View style={styles.liveButtons}>
          {/* One joined bag counter: a small minus, then the main "+ Bag". */}
          <View style={styles.bagGroup}>
            <TouchableOpacity style={styles.bagMinus} onPress={() => { hapticTap(); onBag(-1); }} disabled={!sweep.bags} accessibilityRole="button" accessibilityLabel="One bag fewer">
              <Ionicons name="remove" size={20} color={sweep.bags ? colors.sweepInk : colors.sweepEdge} />
            </TouchableOpacity>
            <View style={styles.bagDivider} />
            <TouchableOpacity style={styles.bagPlus} onPress={() => { hapticTap(); onBag(1); }} accessibilityRole="button" accessibilityLabel="Add a bag">
              <Ionicons name="add" size={20} color={colors.sweepInk} /><Text style={styles.liveButtonText}>Bag</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={[styles.liveButton, photoDue && styles.liveButtonDue]} onPress={onPhoto} accessibilityRole="button" accessibilityLabel="Take a photo">
            <Ionicons name="camera" size={19} color={colors.sweepInk} /><Text style={styles.liveButtonText}>Photo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.finishButton} onPress={onFinish} accessibilityRole="button" accessibilityLabel="Finish the sweep">
            <Ionicons name="checkmark" size={20} color={colors.white} /><Text style={styles.finishText}>Finish</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function Finished({ sweep, user, signedIn, navigation, insets, onResume, onDiscard }) {
  const points = sweep.points ?? [];
  const metres = useMemo(() => routeMetres(points), [points]);
  const minutes = (sweep.finishedAt - sweep.startedAt) / 60000;
  const [street, setStreet] = useState(sweep.street ?? '');
  const [placeLabel, setPlaceLabel] = useState(sweep.placeLabel ?? '');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (street) return;
    streetFor(points).then((found) => {
      setStreet((current) => current || found.street);
      setPlaceLabel((current) => current || found.placeLabel);
    });
  }, []); // Only the first time the summary opens.

  const photos = sweep.photos ?? [];
  // Each photo sits on the route where the person was when they took it.
  const photoSpots = useMemo(() => photos.map((photo, index) => {
    const spot = nearestInTime(points, photo.at);
    return spot ? { key: `${photo.uri}-${index}`, uri: photo.uri, number: index + 1, coordinate: spot } : null;
  }).filter(Boolean), [photos, points]);
  const tooShort = minutes < SWEEP_MIN_MINUTES;

  const addPhotos = async () => {
    const uris = await pickPhotos(SWEEP_MAX_PHOTOS - photos.length);
    if (uris.length) await updateActiveSweep((current) => ({ photos: [...current.photos, ...uris.map((uri) => ({ uri, at: Date.now() }))].slice(0, SWEEP_MAX_PHOTOS) }));
  };
  const removePhoto = (index) => updateActiveSweep((current) => ({ photos: current.photos.filter((_, i) => i !== index) }));

  const post = async () => {
    setError(null);
    // The sweep stays saved on this phone while they sign in, then they come back and post it.
    if (!signedIn) { await updateActiveSweep({ street, placeLabel }); navigation.navigate('Auth'); return; }
    if (street.trim().length < 2) { setError('Add the street you swept.'); return; }
    if (photos.length < 2) { setError('Add a start and a finish photo.'); return; }
    if (points.length < 2) { setError('No route was recorded. Check location is allowed for Litterbugs.'); return; }
    try {
      setProgress('Saving your sweep');
      await updateActiveSweep({ street, placeLabel });
      const sweepId = sweep.postedId ?? await createRecordedSweep({
        street, placeLabel, points, startedAt: sweep.startedAt, endedAt: sweep.finishedAt, bags: sweep.bags,
      });
      await updateActiveSweep({ postedId: sweepId });
      const paths = await uploadSweepPhotos(photos.map((photo) => photo.uri), sweepId, user.id, setProgress);
      setProgress('Almost done');
      await submitSweep(sweepId, paths);
      await discardSweep();
      hapticSuccess();
      navigation.replace('SweepShare', { sweepId, justPosted: true });
    } catch (caught) {
      setError(caught?.message ?? 'Your sweep couldn’t be posted. Please try again.');
      setProgress(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.summary, { paddingTop: 16, paddingBottom: insets.bottom + 28 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.doneRow}><BrandBug kind="flower" size={18} playOnMount /><Text style={styles.doneText}>Sweep finished</Text></View>
        <TextInput value={street} onChangeText={setStreet} placeholder="Street" maxLength={80} style={styles.streetInput}
          accessibilityLabel="Street you swept" placeholderTextColor={colors.subtle} />
        {placeLabel ? <Text style={styles.place}>{placeLabel}</Text> : null}
        <View style={styles.summaryStats}>
          <View style={styles.summaryStat}><Text style={styles.summaryLabel}>Time</Text><Text style={styles.summaryValue}>{sweepDuration(minutes)}</Text></View>
          <View style={styles.summaryStat}><Text style={styles.summaryLabel}>Distance</Text><Text style={styles.summaryValue}>{milesLabel(metres)}</Text></View>
          <View style={styles.summaryStat}><Text style={styles.summaryLabel}>Bags</Text><Text style={styles.summaryValue}>{sweep.bags}</Text></View>
        </View>
        {points.length > 1 ? <>
          <SweepRouteMap points={points} showHiddenEnds photos={photoSpots} style={styles.summaryMap} />
          <View style={styles.legend}><View style={styles.legendLine} /><Text style={styles.legendText}>Only you see the grey ends</Text></View>
        </> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {photos.map((photo, index) => (
            <View key={`${photo.uri}-${index}`} style={styles.stripItem}>
              {photoSpots.length ? <Text style={styles.stripNumber}>{index + 1}</Text> : null}
              <Image source={{ uri: photo.uri }} style={styles.stripPhoto} />
              <Text style={styles.stripLabel}>{index === 0 ? 'Start' : index === photos.length - 1 ? 'Finish' : `Photo ${index + 1}`}</Text>
              <Text style={styles.stripTime}>{new Date(photo.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</Text>
              <TouchableOpacity style={styles.stripRemove} onPress={() => removePhoto(index)} accessibilityRole="button" accessibilityLabel="Remove photo"><Ionicons name="close" size={15} color={colors.white} /></TouchableOpacity>
            </View>
          ))}
          {photos.length < SWEEP_MAX_PHOTOS ? (
            <TouchableOpacity style={styles.addPhoto} onPress={addPhotos} accessibilityRole="button" accessibilityLabel="Add photos">
              <Ionicons name="images-outline" size={22} color={colors.sweepInk} /><Text style={styles.addPhotoText}>Add</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        {tooShort ? <Text style={styles.error}>A sweep is at least {SWEEP_MIN_MINUTES} minutes.</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <TouchableOpacity style={[styles.cleanButton, styles.shareButton, (tooShort || progress) && styles.disabled]} onPress={post}
          disabled={tooShort || Boolean(progress)} accessibilityRole="button" accessibilityLabel="Share sweep">
          {progress ? <ActivityIndicator color={colors.reportInk} /> : <Ionicons name="share-outline" size={21} color={colors.reportInk} />}
          <Text style={[styles.cleanButtonText, { color: colors.reportInk }]}>{progress ?? (signedIn ? 'Share sweep' : 'Sign in to share')}</Text>
        </TouchableOpacity>
        <View style={styles.summaryLinks}>
          <TouchableOpacity onPress={onResume} disabled={Boolean(progress)} accessibilityRole="button" style={styles.link}><Text style={styles.linkText}>Keep sweeping</Text></TouchableOpacity>
          <TouchableOpacity onPress={onDiscard} disabled={Boolean(progress)} accessibilityRole="button" style={styles.link}><Text style={[styles.linkText, { color: colors.red }]}>Discard</Text></TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const card = { borderWidth: 1, borderColor: colors.line, borderBottomWidth: 3, borderBottomColor: colors.edge, backgroundColor: colors.white };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  startMap: { flex: 1 },
  sheet: { marginTop: -24, paddingHorizontal: 20, paddingTop: 22, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: colors.white, gap: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.ink, fontSize: 28, fontFamily: fonts.heading },
  rows: { borderRadius: 16, ...card, overflow: 'hidden' },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowLast: { borderBottomWidth: 0 },
  rowText: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '600' },
  rowValue: { color: colors.muted, fontSize: 14 },
  cleanButton: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 18,
    borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 4, backgroundColor: colors.sweepFill,
  },
  shareButton: { borderColor: colors.reportEdge, backgroundColor: colors.reportSoft },
  cleanButtonText: { color: colors.sweepInk, fontSize: 18, fontFamily: fonts.heading },
  disabled: { opacity: 0.5 },
  error: { color: colors.red, fontSize: 14, fontWeight: '600' },
  stats: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', gap: 8 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 16, ...card },
  statValue: { color: colors.ink, fontSize: 21, fontFamily: fonts.heading, fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  liveBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, gap: 10, backgroundColor: 'rgba(255,255,255,0.96)', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  photoDue: { color: colors.muted, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  photoDueNow: { color: colors.sweepInk, fontWeight: '800' },
  liveButtons: { flexDirection: 'row', gap: 8 },
  bagGroup: {
    flex: 1.35, minHeight: 52, flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden', borderRadius: 16,
    borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 4, backgroundColor: colors.sweepFill,
  },
  bagMinus: { width: 42, alignItems: 'center', justifyContent: 'center' },
  bagDivider: { width: 1.5, marginVertical: 10, backgroundColor: colors.sweepEdge },
  bagPlus: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  liveButton: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 16, borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 4, backgroundColor: colors.sweepFill },
  liveButtonDue: { borderColor: colors.sweepLine },
  liveButtonText: { color: colors.sweepInk, fontSize: 16, fontFamily: fonts.heading },
  finishButton: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 16, backgroundColor: colors.sweepLine, borderBottomWidth: 4, borderBottomColor: colors.sweepDeep },
  finishText: { color: colors.white, fontSize: 16, fontFamily: fonts.heading },
  summary: { paddingHorizontal: 20, gap: 14 },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { color: colors.sweepText, fontSize: 15, fontFamily: fonts.heading },
  streetInput: { color: colors.ink, fontSize: 30, fontFamily: fonts.heading, paddingVertical: 4, borderBottomWidth: 1.5, borderBottomColor: colors.line },
  place: { color: colors.muted, fontSize: 15, marginTop: -6 },
  summaryStats: { flexDirection: 'row', gap: 8 },
  summaryStat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 16, ...card },
  summaryLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  summaryValue: { color: colors.ink, fontSize: 19, fontFamily: fonts.heading },
  summaryMap: { height: 210 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -6 },
  legendLine: { width: 22, height: 5, borderRadius: 3, backgroundColor: '#B8B5C4' },
  legendText: { color: colors.muted, fontSize: 13 },
  strip: { gap: 10, paddingVertical: 2 },
  stripItem: { width: 92 },
  stripNumber: { position: 'absolute', zIndex: 1, top: 5, left: 5, minWidth: 22, height: 22, borderRadius: 11, overflow: 'hidden', paddingHorizontal: 6, textAlign: 'center', lineHeight: 20, borderWidth: 1.5, borderColor: colors.white, backgroundColor: colors.sweepLine, color: colors.white, fontSize: 12, fontWeight: '800' },
  stripPhoto: { width: 92, height: 92, borderRadius: 14, backgroundColor: colors.mist },
  stripLabel: { marginTop: 4, color: colors.ink, fontSize: 13, fontFamily: fonts.heading },
  stripTime: { color: colors.sweepText, fontSize: 12, fontWeight: '700' },
  stripRemove: { position: 'absolute', top: 5, right: 5, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(41,41,50,0.75)' },
  addPhoto: { width: 92, height: 92, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.sweepEdge, backgroundColor: colors.sweepSoft, alignItems: 'center', justifyContent: 'center', gap: 2 },
  addPhotoText: { color: colors.sweepInk, fontSize: 13, fontFamily: fonts.heading },
  summaryLinks: { flexDirection: 'row', justifyContent: 'center', gap: 28 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
});
