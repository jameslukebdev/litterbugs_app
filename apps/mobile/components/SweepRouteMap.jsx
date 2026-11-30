import { useMemo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import BrandBug from './BrandBug';
import { splitHiddenEnds } from '../lib/sweeps';
import { colors } from '../lib/theme';

const ROUTE = colors.sweepLine;
const HIDDEN = '#B8B5C4';

function regionFor(points) {
  const lats = points.map((point) => point.latitude);
  const lngs = points.map((point) => point.longitude);
  const minLat = Math.min(...lats); const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs); const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.004, (maxLat - minLat) * 1.5),
    longitudeDelta: Math.max(0.004, (maxLng - minLng) * 1.5),
  };
}

/**
 * A still map of a sweep's route in teal. `showHiddenEnds` (the owner only) draws the private first
 * and last stretch in grey; everyone else is only ever sent the middle part. A sweep logged without a
 * route shows its centipede at the street it was logged on. `photos` (the owner's finished sweep) are
 * numbered dots on the route where each photo was taken, matching the numbers on the photo strip.
 */
export default function SweepRouteMap({ points = [], pin, showHiddenEnds = false, photos = [], style }) {
  const parts = useMemo(() => (showHiddenEnds ? splitHiddenEnds(points) : { start: [], middle: points, end: [] }), [points, showHiddenEnds]);
  const all = points.length ? points : pin ? [pin] : [];
  if (!all.length) return null;
  return (
    <View style={[styles.frame, style]} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={regionFor(all)}
        scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
        toolbarEnabled={false} showsPointsOfInterest={false}
        liteMode={Platform.OS === 'android'}
        mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
      >
        {parts.start.length > 1 ? <Polyline coordinates={parts.start} strokeColor={HIDDEN} strokeWidth={5} lineCap="round" /> : null}
        {parts.end.length > 1 ? <Polyline coordinates={parts.end} strokeColor={HIDDEN} strokeWidth={5} lineCap="round" /> : null}
        {parts.middle.length > 1 ? <Polyline coordinates={parts.middle} strokeColor={ROUTE} strokeWidth={5} lineCap="round" /> : null}
        {photos.map((photo) => (
          <Marker key={photo.key} coordinate={photo.coordinate} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.photoDot}><Text style={styles.photoNumber}>{photo.number}</Text></View>
          </Marker>
        ))}
        {!points.length && pin ? (
          <Marker coordinate={pin} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.pin}><BrandBug kind="centipede" size={20} /></View>
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  photoDot: {
    minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.white, backgroundColor: ROUTE,
  },
  photoNumber: { color: colors.white, fontSize: 12, fontWeight: '800' },
  frame: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.primarySoft },
  pin: {
    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.sweepEdge, backgroundColor: colors.sweepFill,
  },
});
