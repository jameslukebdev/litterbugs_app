import { useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker, Polyline } from 'react-native-maps';

import BrandBug from './BrandBug';
import { colors } from '../lib/theme';

const ROUTE = colors.sweepLine;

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

/** A photo node: the picture in a small round frame with its number. Redraws until the picture loads. */
function PhotoNode({ node }) {
  const [loaded, setLoaded] = useState(!node.uri);
  return (
    <Marker coordinate={node.coordinate} tracksViewChanges={!loaded} anchor={{ x: 0.5, y: 0.5 }} zIndex={30}>
      <View style={styles.photoNode}>
        {node.uri ? <Image source={{ uri: node.uri }} style={styles.photoImage} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} /> : null}
        <View style={styles.photoBadge}><Text style={styles.photoNumber}>{node.number}</Text></View>
      </View>
    </Marker>
  );
}

/** A route's nodes as map markers (also used on the live sweep map). */
export function RouteNodes({ nodes = [] }) {
  return nodes.map((node) => (node.kind === 'photo' ? <PhotoNode key={node.key} node={node} /> : (
    <Marker key={node.key} coordinate={node.coordinate} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}
      // Photos sit above reports, reports above bags.
      zIndex={node.kind === 'report' ? 20 : 10}>
      {node.kind === 'bag'
        ? <View style={styles.bagNode}><Ionicons name="bag-handle" size={12} color={colors.sweepInk} /></View>
        : <View style={styles.reportNode}><BrandBug kind="flower" size={18} /></View>}
    </Marker>
  )));
}

/**
 * A still map of a sweep's whole route in teal, with its nodes on it: each photo as a small round picture,
 * each bag added and each report cleaned along the way. A sweep logged without a route shows its centipede
 * at the street it was logged on.
 * `nodes`: [{ key, kind: 'photo' | 'bag' | 'report', coordinate, uri?, number? }].
 */
export default function SweepRouteMap({ points = [], pin, nodes = [], style }) {
  const all = points.length ? points : pin ? [pin] : [];
  if (!all.length) return null;
  return (
    <View style={[styles.frame, style]} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={regionFor(all)}
        scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
        toolbarEnabled={false} showsPointsOfInterest={false}
        // Lite mode draws markers once, so pictures on the route need the full map.
        liteMode={Platform.OS === 'android' && !nodes.length}
        mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
      >
        {points.length > 1 ? <Polyline coordinates={points} strokeColor={ROUTE} strokeWidth={5} lineCap="round" lineJoin="round" /> : null}
        <RouteNodes nodes={nodes} />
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
  frame: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.primarySoft },
  pin: {
    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.sweepEdge, backgroundColor: colors.sweepFill,
  },
  photoNode: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 3, borderColor: colors.white, backgroundColor: colors.sweepSoft,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 3,
  },
  photoImage: { width: '100%', height: '100%', borderRadius: 19 },
  photoBadge: {
    position: 'absolute', top: -7, right: -7, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white, backgroundColor: ROUTE,
  },
  photoNumber: { color: colors.white, fontSize: 11, fontWeight: '800' },
  bagNode: {
    width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.white, backgroundColor: colors.sweepFill,
  },
  reportNode: {
    width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.white, backgroundColor: colors.doneSoft,
  },
});
