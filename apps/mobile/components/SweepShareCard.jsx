import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { captureRef } from 'react-native-view-shot';

import BrandBug from './BrandBug';
import { milesLabel, sweepDuration } from '../lib/sweeps';
import { colors, fonts } from '../lib/theme';

// The story card is drawn at this size and saved at 1080 x 1920.
export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 640;
const PANEL_HEIGHT = 250;
const LOGO = require('../assets/LB_Logo_PNG.png');

/**
 * A street sweep's story card, like the website mock-up: the route on the real map, the Litterbugs
 * logo, the street, bags / time / miles, a tip line and the link. Only the shared middle of the route
 * is drawn, so the start and end stay private. The map is turned into a still picture once it has
 * loaded, so saving the card always includes it.
 */
const SweepShareCard = forwardRef(function SweepShareCard({ points = [], pin, street, place, bags, minutes, metres, ask }, ref) {
  const cardRef = useRef(null);
  const mapRef = useRef(null);
  const [mapImage, setMapImage] = useState(null);
  const all = useMemo(() => (points.length ? points : pin ? [pin] : []), [points, pin]);

  useImperativeHandle(ref, () => ({
    ready: Boolean(mapImage) || !all.length,
    capture: () => captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 }),
  }), [mapImage, all.length]);

  const snap = useCallback(() => {
    // Frame the route in the space above the panel, then keep a still picture of it.
    if (points.length > 1) {
      mapRef.current?.fitToCoordinates(points, { edgePadding: { top: 90, right: 46, bottom: PANEL_HEIGHT + 40, left: 46 }, animated: false });
    }
    setTimeout(() => {
      mapRef.current?.takeSnapshot?.({ format: 'png', quality: 1, result: 'file' })
        .then((uri) => uri && setMapImage(uri))
        .catch(() => undefined);
    }, Platform.OS === 'ios' ? 700 : 400);
  }, [points]);

  useEffect(() => { setMapImage(null); }, [points, pin]);

  const centre = all.length ? {
    latitude: all.reduce((sum, point) => sum + point.latitude, 0) / all.length,
    longitude: all.reduce((sum, point) => sum + point.longitude, 0) / all.length,
  } : null;

  return (
    <View ref={cardRef} collapsable={false} style={styles.card}>
      {mapImage ? <Image source={{ uri: mapImage }} style={StyleSheet.absoluteFill} /> : centre ? (
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={{ ...centre, latitudeDelta: 0.012, longitudeDelta: 0.012 }}
          scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
          toolbarEnabled={false} showsPointsOfInterest={false}
          mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
          onMapReady={Platform.OS === 'ios' ? snap : undefined}
          onMapLoaded={Platform.OS === 'android' ? snap : undefined}
        >
          {points.length > 1 ? <Polyline coordinates={points} strokeColor={colors.sweepLine} strokeWidth={6} lineCap="round" lineJoin="round" /> : null}
          {points.length < 2 && pin ? (
            <Marker coordinate={pin} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
              <View style={styles.pin}><BrandBug kind="centipede" size={22} /></View>
            </Marker>
          ) : null}
        </MapView>
      ) : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.sweepSoft }]} />}

      <View style={styles.logo}><Image source={LOGO} style={styles.logoImage} resizeMode="contain" /></View>

      <View style={styles.panel}>
        <Text style={styles.where} numberOfLines={2}>{[street, place].filter(Boolean).join(' · ')}</Text>
        <View style={styles.stats}>
          <View style={styles.stat}><Text style={styles.value}>{bags}</Text><Text style={styles.label}>{bags === 1 ? 'bag' : 'bags'}</Text></View>
          <View style={styles.stat}><Text style={styles.value}>{sweepDuration(minutes)}</Text><Text style={styles.label}>swept</Text></View>
          {metres ? <View style={styles.stat}><Text style={styles.value}>{milesLabel(metres).replace(' mi', '')}</Text><Text style={styles.label}>miles</Text></View> : null}
        </View>
        {ask ? <View style={styles.ask}>
          <Ionicons name={ask.tip ? 'heart' : 'heart-outline'} size={14} color={ask.tip ? colors.needsCleanup : colors.sweepText} />
          <Text style={[styles.askText, !ask.tip && { color: colors.sweepText }]}>{ask.text}</Text>
        </View> : null}
        <View style={styles.link}>
          <BrandBug kind="centipede" size={16} />
          <Text style={styles.linkText}>litterbugs.app</Text>
        </View>
      </View>
    </View>
  );
});

export default SweepShareCard;

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH, height: CARD_HEIGHT, overflow: 'hidden', backgroundColor: colors.sweepSoft },
  pin: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.sweepEdge, backgroundColor: colors.sweepFill },
  logo: {
    position: 'absolute', top: 22, left: 22, width: 78, height: 62, borderRadius: 16, padding: 8,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderBottomWidth: 3, borderBottomColor: colors.edge,
  },
  logoImage: { width: '100%', height: '100%' },
  panel: {
    position: 'absolute', left: 18, right: 18, bottom: 22, minHeight: PANEL_HEIGHT - 40, padding: 18, gap: 12, borderRadius: 22,
    backgroundColor: colors.white, borderWidth: 2, borderColor: colors.sweepEdge, borderBottomWidth: 5,
  },
  where: { color: colors.ink, fontSize: 18, lineHeight: 23, fontFamily: fonts.heading },
  stats: { flexDirection: 'row', gap: 18 },
  stat: { alignItems: 'flex-start' },
  value: { color: colors.sweepText, fontSize: 30, lineHeight: 34, fontFamily: fonts.heading },
  label: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  askText: { color: colors.needsCleanup, fontSize: 15, fontFamily: fonts.heading },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linkText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
});
