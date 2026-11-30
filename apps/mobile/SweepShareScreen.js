import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Platform, Share as NativeShare, StyleSheet, Text, TouchableOpacity, TurboModuleRegistry,
  View, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import SweepShareCard, { CARD_HEIGHT, CARD_WIDTH } from './components/SweepShareCard';
import { showFlowDone } from './components/FlowDone';
import { LoadFailure } from './components/ui';
import { loadTipEligible } from './lib/community';
import { hapticSuccess, hapticTap } from './lib/haptics';
import { LITTERBUGS_META_APP_ID, isInstagramStoriesAvailable } from './lib/reportSharing';
import {
  firstName, loadSweep, splitHiddenEnds, sweepMinutes, sweepUrl, toLatLng,
} from './lib/sweeps';
import { colors, fonts } from './lib/theme';

function loadInstalledRNShare() {
  if (!TurboModuleRegistry.get('RNShare')) return null;
  try { return require('react-native-share').default; } catch { return null; }
}
const RNShare = loadInstalledRNShare();

/** Share a street sweep: the story card, then Story (Instagram), More (the phone's share sheet) or Copy link. */
export default function SweepShareScreen({ route, navigation }) {
  const sweepId = route?.params?.sweepId;
  const justPosted = Boolean(route?.params?.justPosted);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const cardRef = useRef(null);
  const [sweep, setSweep] = useState(undefined);
  const [tippable, setTippable] = useState(false);
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    setSweep(undefined);
    loadSweep(sweepId).then((loaded) => {
      setSweep(loaded);
      if (loaded) loadTipEligible([loaded.profile_id]).then((eligible) => setTippable(eligible.has(loaded.profile_id))).catch(() => undefined);
    }).catch(() => setSweep(false));
  }, [sweepId]);
  useEffect(load, [load]);

  const celebrated = useRef(false);
  useEffect(() => {
    if (!justPosted || !sweep || celebrated.current) return;
    // The finish line, like a sent cleanup: the bug banner once, as soon as the card is up.
    celebrated.current = true;
    hapticSuccess();
    showFlowDone({ bug: 'centipede', title: 'Sweep shared!', text: `Thanks for cleaning up ${sweep.street}.` });
  }, [justPosted, sweep]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity onPress={() => navigation.replace('SweepDetail', { sweepId })} accessibilityRole="button" style={styles.done}>
          <Text style={styles.doneText}>Done</Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, sweepId]);

  // Everyone else only ever sees the middle of the route, so the card does too.
  const points = useMemo(() => {
    const all = toLatLng(sweep?.route);
    return sweep?.is_owner ? splitHiddenEnds(all).middle : all;
  }, [sweep]);

  if (sweep === undefined) return <View style={styles.center}><ActivityIndicator color={colors.sweepLine} /></View>;
  if (sweep === false) return <LoadFailure title="Couldn’t load this sweep" onRetry={load} />;
  if (!sweep) return <LoadFailure title="This sweep isn’t available" text="It may have been removed." />;

  const first = firstName(sweep.name);
  const url = sweepUrl(sweep.id);
  const message = sweep.is_owner ? `I swept ${sweep.street} with Litterbugs` : `${first} swept ${sweep.street} with Litterbugs`;
  const ask = tippable ? { tip: true, text: `Tip ${first} on Litterbugs` } : { tip: false, text: `Cheer ${first} on` };

  // Fit the card between the header and the three buttons.
  const scale = Math.min((width - 64) / CARD_WIDTH, (height - insets.top - insets.bottom - 230) / CARD_HEIGHT, 1);

  const capture = async () => {
    for (let tries = 0; tries < 20 && !cardRef.current?.ready; tries += 1) {
      await new Promise((resolve) => { setTimeout(resolve, 150); });
    }
    return cardRef.current.capture();
  };

  const run = async (action, work) => {
    if (busy) return;
    hapticTap();
    setBusy(action);
    try { await work(); } catch (error) {
      if (!/cancel|dismiss/i.test(error?.message || '')) Alert.alert('Sharing didn’t work', 'Please try again.');
    } finally { setBusy(null); }
  };

  const story = () => run('story', async () => {
    const available = RNShare?.shareSingle && await isInstagramStoriesAvailable({
      platform: Platform.OS, isPackageInstalled: RNShare.isPackageInstalled, canOpenURL: (link) => Linking.canOpenURL(link),
    }).catch(() => false);
    if (!available) { Alert.alert('Instagram isn’t on this phone', 'Tap More to share it another way.'); return; }
    const image = await capture();
    await RNShare.shareSingle({
      social: RNShare.Social.INSTAGRAM_STORIES, appId: LITTERBUGS_META_APP_ID, backgroundImage: image,
      attributionURL: url, linkUrl: url, linkText: 'See the sweep',
      backgroundTopColor: '#ECF9F5', backgroundBottomColor: '#ECF9F5',
    });
  });

  const more = () => run('more', async () => {
    const image = await capture().catch(() => null);
    if (RNShare?.open && image) {
      await RNShare.open({ url: image, type: 'image/png', message: `${message} ${url}`, failOnCancel: false });
    } else {
      await NativeShare.share({ message: `${message} ${url}`, url });
    }
  });

  const copy = () => run('copy', async () => {
    await Clipboard.setStringAsync(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  });

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.stage}>
        <View style={[styles.frame, { width: CARD_WIDTH * scale, height: CARD_HEIGHT * scale }]}>
          <View style={{ width: CARD_WIDTH, height: CARD_HEIGHT, transform: [{ scale }], transformOrigin: 'top left' }}>
            <SweepShareCard
              ref={cardRef}
              points={points}
              pin={points.length ? null : { latitude: sweep.latitude, longitude: sweep.longitude }}
              street={sweep.street}
              place={sweep.place_label}
              bags={sweep.bags}
              minutes={sweepMinutes(sweep.started_at, sweep.ended_at)}
              metres={points.length > 1 ? sweep.distance_m : null}
              ask={ask}
            />
          </View>
        </View>
      </View>
      <View style={styles.targets}>
        <Target icon="logo-instagram" label="Story" busy={busy === 'story'} onPress={story} />
        <Target icon="share-outline" label="More" busy={busy === 'more'} onPress={more} />
        <Target icon={copied ? 'checkmark' : 'link-outline'} label={copied ? 'Copied' : 'Copy link'} busy={busy === 'copy'} onPress={copy} />
      </View>
    </View>
  );
}

function Target({ icon, label, busy, onPress }) {
  return (
    <TouchableOpacity style={styles.target} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator color={colors.reportInk} /> : <Ionicons name={icon} size={22} color={colors.reportInk} />}
      <Text style={styles.targetText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  frame: { overflow: 'hidden', borderRadius: 22, borderWidth: 1, borderColor: colors.line, borderBottomWidth: 4, borderBottomColor: colors.edge, backgroundColor: colors.sweepSoft },
  targets: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
  target: {
    flex: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 18,
    borderWidth: 2, borderColor: colors.reportEdge, borderBottomWidth: 4, backgroundColor: colors.reportSoft,
  },
  targetText: { color: colors.reportInk, fontSize: 15, fontFamily: fonts.heading },
  done: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  doneText: { color: colors.sweepText, fontSize: 17, fontFamily: fonts.heading },
});
