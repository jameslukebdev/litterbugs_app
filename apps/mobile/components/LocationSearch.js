import { cleanupSuggestions, communitySearchOrigin, resultRegion, distanceRegion, searchDropdown, reportCount, reportTownPlaces, parseCleanupSearch, searchReportSubtitle } from '@litterbugs/report-contract';
import { useDistanceOrigin } from '@litterbugs/report-contract/use-distance-origin';
import { useSearchReports } from '@litterbugs/report-contract/use-search-reports';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/profile';
import { useSession } from '../lib/session';
import BrandBug from './BrandBug';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchPlaces, resolvePlace } from '../lib/placeSearch';
import { matchesReportFilters } from '../lib/reportFilters';
import { useReports } from '../lib/reports';
import { locationSearchSession, trackMapDiscovery } from '../lib/analytics';
import { colors } from '../lib/theme';

const searchClient = () => supabase;

export default function LocationSearch({ map }) {
  const { fontScale } = useWindowDimensions();
  const { searchPlace, selectSearchPlace, clearSearchPlace, mapRegion, commitMapRegion, filters, applyFilters, hiddenIds, favoriteIds } = useReports();
  const navigation = useNavigation();
  const { blockedIds } = useProfile();
  const { user } = useSession();
  const [open, setOpen] = useState(false), [text, setText] = useState('');
  const [results, setResults] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const { reports, loaded, failed, ready } = useSearchReports(open && text.trim().length >= 2, searchClient, user?.id);
  const eligible = r => !hiddenIds.includes(r.id) && !blockedIds.includes(r.user_id) &&
    matchesReportFilters(r,{...filters,query:''},mapRegion,favoriteIds,hiddenIds);
  const visible = reports.filter(eligible);
  const geo = useDistanceOrigin(open ? text : '', mapRegion, async place => {
    const community = await communitySearchOrigin(supabase, place);
    if (community) return community;
    const [point] = await Location.geocodeAsync(place);
    return point ? {...point,label:place} : null;
  }, async () => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Permission denied');
    return (await Location.getCurrentPositionAsync({accuracy: Location.Accuracy.Balanced})).coords;
  });
  const localPlaces = reportTownPlaces(visible, text).filter(local => !results.some(place => place.label === local.label));
  const places = [...localPlaces, ...results].sort((a,b) => {
    const distance = p => Number.isFinite(p.latitude) ? Math.abs(p.latitude-mapRegion.latitude)+Math.abs(p.longitude-mapRegion.longitude) : Infinity;
    return distance(a)-distance(b);
  });
  const dropdown = searchDropdown(visible,text,places,mapRegion,geo.origin,loaded,geo.status,failed);
  const rows = text.trim().length >= 2 ? dropdown.rows : [];
  const sequence = useRef(0), selecting = useRef(false);
  // One measured search per opening of this screen (lib/analytics.js); never the text typed.
  const session = useRef(null);
  const insets = useSafeAreaInsets();
  const close = () => { session.current?.closed(); sequence.current += 1; selecting.current = false; setBusy(false); setOpen(false); };
  useEffect(() => {
    const seq = ++sequence.current;
    setResults([]); setError(null); setBusy(false); selecting.current = false;
    if (!open || text.trim().length < 2) return;
    const intent = parseCleanupSearch(text);
    if (intent.tag || intent.distance || intent.people !== undefined || intent.minutes !== undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      session.current?.started();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const places = await searchPlaces(text, { signal: controller.signal });
        if (seq === sequence.current) { setResults(places); session.current?.results(places.length); }
      } catch { if (seq === sequence.current) { setError('City search could not load. Retry or search the address.'); session.current?.failed(); } }
      finally { clearTimeout(timeout); if (seq === sequence.current) setBusy(false); }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [text, open]);
  const choose = async place => {
    if (selecting.current) return;
    selecting.current = true;
    const seq = ++sequence.current;
    setBusy(true); setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try { const resolved = await resolvePlace(place, { signal: controller.signal }); if (seq === sequence.current) { session.current?.selected('city', results.length || 1); selectSearchPlace(resolved); close(); } }
    catch { if (seq === sequence.current) { setError('Boundary could not load. Tap the city to try again.'); session.current?.failed(); } }
    finally { clearTimeout(timeout); if (seq === sequence.current) { selecting.current = false; setBusy(false); } }
  };
  const findAddress = async () => {
    if (!text.trim() || selecting.current) return;
    selecting.current = true;
    const seq = ++sequence.current; setBusy(true); setError(null);
    try {
      const points = await Location.geocodeAsync(text.trim());
      if (seq !== sequence.current) return;
      session.current?.started();
      session.current?.results(points.length);
      if (!points.length) { setError('No location found. Try a city and state or a full address.'); return; }
      // Address results are centers, never presented as a city boundary.
      setResults(points.slice(0, 5).map((p, i) => ({ id: `address:${i}`, label: text.trim(), subtitle: 'Address / area center · no boundary', region: { latitude: p.latitude, longitude: p.longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 } })));
    } catch { if (seq === sequence.current) { setError('Address search is unavailable. Please try again.'); session.current?.failed(); } }
    finally { if (seq === sequence.current) { selecting.current = false; setBusy(false); } }
  };
  const submitSearch = async (value = text) => {
    if (geo.distance && !geo.origin) {
      if (geo.distance.kind === 'device') await geo.requestLocation();
      return;
    }
    if (failed) return;
    if (text.trim().length < 2) return;
    const seq = sequence.current;
    const catalog = await ready();
    if (!catalog || sequence.current !== seq) return;
    const matches = cleanupSuggestions(catalog.filter(eligible), value, mapRegion, geo.origin);
    const region = geo.distance && geo.origin
      ? distanceRegion(geo.origin, parseCleanupSearch(value).distance.miles)
      : resultRegion(matches);
    clearSearchPlace();
    if (region && !filters.radius) commitMapRegion(region);
    applyFilters({ ...filters, query: value.trim(), searchOrigin:geo.origin }); close();
  };
  function selectRow(row) {
    if (row.kind === 'alternative') return submitSearch(row.suggestion.text);
    if (row.kind === 'query') return submitSearch();
    if (row.kind === 'report') { close(); navigation.navigate('Map', { reportId: row.report.id }); return; }
    if (row.place.region) { session.current?.selected(row.place.id.startsWith('address:') ? 'address' : 'city',results.length); selectSearchPlace(row.place); close(); }
    else void choose(row.place);
  }
  return <>
    <TouchableOpacity style={[styles.trigger, map && { backgroundColor: 'transparent' }]} accessibilityRole="button" accessibilityLabel={searchPlace ? `Search location: ${searchPlace.label}` : 'Search reports or places'} onPress={() => { session.current = locationSearchSession(); setText(filters.query || ''); setOpen(true); }}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <Text numberOfLines={1} style={[styles.triggerText, !searchPlace && { color: colors.muted }]}>{filters.query || searchPlace?.label || (fontScale > 1.5 ? 'Search' : 'Search reports or places')}</Text>
    </TouchableOpacity>
    {(filters.query || searchPlace) ? <TouchableOpacity style={styles.clear} onPress={() => { trackMapDiscovery('search_cleared'); if (filters.query) applyFilters({...filters, query:'',searchOrigin:null}); else clearSearchPlace(); }} accessibilityRole="button" accessibilityLabel={filters.query ? "Clear report search" : "Clear location boundary"}><Ionicons name="close-circle" size={21} color={colors.muted} /></TouchableOpacity> : null}
    <Modal visible={open} animationType="slide" onRequestClose={close}>
      <View style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom }]}>
        <View style={styles.row}>
          <View style={styles.field}><Ionicons name="search" size={20} color={colors.muted} /><TextInput autoFocus value={text} onChangeText={setText} placeholder="Search reports or places" accessibilityLabel="Search reports or places" style={styles.input} clearButtonMode="while-editing" returnKeyType="search" onSubmitEditing={() => submitSearch()} /></View>
          <TouchableOpacity onPress={close} style={styles.clear} accessibilityRole="button"><Text style={styles.green}>Cancel</Text></TouchableOpacity>
        </View>
        {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled">
          {rows.map(row => <TouchableOpacity key={row.kind === 'alternative' ? row.suggestion.text : row.kind === 'query' ? 'query' : row.kind === 'report' ? 'report-'+row.report.id : 'place-'+row.place.id}
            accessibilityRole="button" style={styles.result} onPress={() => selectRow(row)}>
            {row.kind === 'report' ? <BrandBug kind={row.report.cleanup_state==='completed'?'flower':row.report.cleanup_state==='available'?'ladybug':'cocoon'} size={21} /> :
              <Ionicons name={row.kind!=='place'?'search':'location-outline'} size={21} color={colors.primary} />}
            <View style={{ flex: 1 }}><Text style={styles.name}>{row.kind === 'alternative' ? row.suggestion.label + ' “' + row.suggestion.text + '”' : row.kind === 'place' ? row.place.label : row.kind === 'report' ? row.report.title || 'Litter report' : `Find cleanups matching “${text.trim()}”`}</Text>
              <Text style={styles.subtitle}>{row.kind === 'alternative' ? reportCount(row.suggestion.count) : row.kind === 'report' ? searchReportSubtitle(row.report,geo.origin) : row.kind==='place' ? row.place.subtitle : dropdown.subtitle}</Text></View>
          </TouchableOpacity>)}
          {dropdown.hint && !!rows.length ? <Text style={styles.subtitle}>{dropdown.hint}</Text> : null}
          {busy && <ActivityIndicator style={{ margin: 12 }} color={colors.primary} accessibilityLabel="Finding places" />}
          {failed && <Text style={styles.error}>Report suggestions could not load.</Text>}
          {text.trim().length >= 2 && !busy && !parseCleanupSearch(text).detail && rows.length < 5 && !results.some(p => p.region) ? <TouchableOpacity style={styles.result} accessibilityRole="button" onPress={findAddress}><Ionicons name="search" size={22} color={colors.primary} /><Text style={styles.green}>Search this address</Text></TouchableOpacity> : null}
        </ScrollView>
      </View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  trigger: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white, borderRadius: 12 },
  triggerText: { flex: 1, fontSize: 15, color: colors.ink }, clear: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: colors.white, paddingHorizontal: 16 }, row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.line, borderRadius: 14 }, input: { flex: 1, minHeight: 52, fontSize: 16, color: colors.ink },
  result: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line }, name: { fontSize: 17, fontWeight: '600', color: colors.ink }, subtitle: { fontSize: 13, marginTop: 4, color: colors.muted }, green: { fontSize: 16, fontWeight: '600', color: colors.primary }, error: { color: colors.red, marginVertical: 16 },
});
