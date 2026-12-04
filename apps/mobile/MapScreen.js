import { cleanupEstimate, hasPlanAnswers, litterTagQuery, readPlan, reportPlanAnswers } from '@litterbugs/report-contract';
import { userMessage } from './lib/userMessage';
import { finishAppOpen, pendingAppOpenSource, setMapCoveredForReplay, startTiming, trackLaunchToMap, trackParticipation, trackParticipationFailure } from './lib/analytics';
import { requireReportLocation, reportLocationFailureReason } from './lib/reportLocationCheck';
import ReportLocationRecovery from './components/ReportLocationRecovery';
import { publishReportDraft, clearReportSubmission } from './lib/reportSubmissionStore';
import { publishSiteReport, clearSiteReportSubmission } from './lib/siteReportSubmission';
import { saveSiteReportDraft, loadSiteReportDraft, clearSiteReportDraft } from './lib/siteReportDraft';
import { DEFAULT_REPORT_FILTERS } from './lib/reportFilters';
import ReportDetailsSheet from './components/ReportDetailsSheet';
import styles from './styles/MapScreen.styles';
import { cloudDrafts } from './lib/cloudDrafts';
import CloudDraftStatus from './components/CloudDraftStatus';
import ReportWizardModal from './components/ReportWizardModal';
import MapControls from './components/MapControls';

import MapReportPreview from './components/MapReportPreview';
import FirstRunTour from './components/FirstRunTour';
import { FIRST_RUN_START, useFirstRunStage } from './lib/firstRun';
import MapPin, { PinPlaceholder, pinCenterOffset, pinHeight, pinKind } from './components/MapPin';
import AndroidStillMarker from './components/AndroidStillMarker';
import AndroidClusteredMapView from './components/AndroidClusteredMapView';
import PinLanding from './components/PinLanding';
import usePinLandings from './lib/usePinLandings';
import useNearbyReportAlerts from './lib/useNearbyReportAlerts';
import { nearbyAlertRegion } from './lib/notificationPreferences';
import { prefersReducedMotion } from './lib/reduceMotion';
import MapKey, { mapKeyCounts } from './components/MapKey';
import SlideUp from './components/SlideUp';
import { hapticSuccess } from './lib/haptics';
import { showFlowDone } from './components/FlowDone';
import { CALM_MAP_STYLE } from './lib/calmMapStyle';

import { saveReportDraft, loadReportDraft, clearReportDraft } from './lib/savedReportDraft';
import ReportFilters from './components/ReportFilters';
// MapScreen.js
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, Platform, Alert, Animated, Easing, Keyboard, useWindowDimensions } from 'react-native';
import { polygonParts } from './lib/searchGeography';
import { Marker, Polygon, Polyline } from 'react-native-maps';
import { loadRecentSweeps, parseSweepNodes, toLatLng } from './lib/sweeps';
import { readActiveSweep, watchActiveSweep } from './lib/sweepTracking';
import ClusteredMapView from 'react-native-map-clustering';
import { calculateBBox, returnMapZoom } from 'react-native-map-clustering/lib/helpers';
import { regionForGroup } from './lib/clusterZoom';
import { regionWithPointAt, selectedPinPointY } from './lib/mapFraming';
import { useIsFocused } from '@react-navigation/native';
import * as Location from 'expo-location';
import * as Device from 'expo-device';

import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BrandedLoadingState from './BrandedLoadingState';
import { supabase } from './lib/supabase'
import {
  canEditOrDeleteReport,
  canManageReport,
  isPermanentUser,
  permanentUserId,
} from './lib/reportAccess';
import { BOTTOM_NAV_METRICS, getBottomNavClearance } from './lib/navigationLayout';
import { isCleanupAvailable } from './lib/cleanupEligibility';
import { getDistanceMiles as reportDistanceMiles, useReports } from './lib/reports';
import { loadReportPoints, startingRegion } from './lib/startingRegion';
import { useSession } from './lib/session';


import CleanupWaiverModal from './CleanupWaiverModal';

import { canOfferCleanup, cleanupStatusPresentation, isCleanupInProgress, isCurrentCleaner } from './lib/cleanupEligibility';
import { useProfile } from './lib/profile';
import { requestGeminiReview } from './lib/funding';
import { parseContributionAmount } from './lib/fundingMath';
import { savePendingReportFunding } from './lib/pendingReportFunding';
import {
  createPayoutWorkflow,
} from './lib/payoutWorkflowGate';
import { hasRequiredReportPhoto } from './lib/reportDraft';
import { normalizeReportTitle } from './lib/reportTitle';
import { mergeReportPhotoUris, reportCameraPickerOptions, reportPhotoPickerOptions } from './lib/reportPhotoSelection';
import { uploadReportPhotos } from './lib/uploadReportPhotos';
import {
  isPhotoOptimizationAvailable,
  preparePhotoForSafetyScan,
} from './lib/photoSafetyPreparation';
import {
  findResponsiveUserLocation,
  mapRegionsAreEquivalent,
  reportLocationRegion,
  userLocationRegion,
} from './lib/responsiveLocation';
import { mapCenterCoordinate } from './lib/reportLocationPlacement';
import { formatMapFundingLabel } from './lib/mapFundingMarker';
import {
  clusterStatusCounts,
  reportMarkerPresentation,
} from './lib/mapMarkerPresentation';


import { isReportShareable } from './lib/reportSharing';
import useReportSharing from './lib/useReportSharing';
import useCleanupFlow from './lib/useCleanupFlow';
import { useCleanupFeatureFlags, useCleanupNoticePrompt, usePhotoPreparationNotice, useReportFundingFeedback, useReportKeyboard } from './lib/mapScreenHooks';
import useReportWizardNavigation from './lib/useReportWizardNavigation';
import useSelectedReportLoaders from './lib/useSelectedReportLoaders';
import { promptCleanupNavigation } from './lib/promptCleanupNavigation';
import { showLocationSettingsAlert, showPermanentAccountRequired } from './lib/mapAlerts';
import { colors } from './lib/theme';

const DiscoveryMapView = Platform.OS === 'android' ? AndroidClusteredMapView : ClusteredMapView;
const SWEEP_BUG = require('./assets/bugs/centipede.png');


// Map pins: the plain marker on iPhone; on Android one that is drawn a few fixed times and
// then left alone while pin landings are on (see components/AndroidStillMarker.jsx).
const PinMarker = Platform.OS === 'android' ? AndroidStillMarker : Marker;

// State Functions
export default function MapScreen({ route, navigation, onLaunchReady }) {
  const isMapScreenFocused = useIsFocused();
  // Street sweeps from the last 30 days, and whether this phone is recording one now.
  const [sweeps, setSweeps] = useState([]);
  const [sweepActive, setSweepActive] = useState(false);
  useEffect(() => {
    if (!isMapScreenFocused) return undefined;
    let active = true;
    loadRecentSweeps().then((rows) => { if (active) setSweeps(rows); }).catch(() => undefined);
    readActiveSweep().then((sweep) => { if (active) setSweepActive(Boolean(sweep)); });
    const stop = watchActiveSweep((sweep) => { if (active) setSweepActive(Boolean(sweep)); });
    return () => { active = false; stop(); };
  }, [isMapScreenFocused]);
  const reopenReportOnFocus = useRef(false);
  const [reportOpenRevision, setReportOpenRevision] = useState(0);
  useEffect(() => {
    if (isMapScreenFocused && reopenReportOnFocus.current && !route?.params?.editPhotos) {
      reopenReportOnFocus.current = false;
      setDetailsOpen(true);
      setReportOpenRevision(value => value + 1);
    }
  }, [isMapScreenFocused, route?.params?.editPhotos]);
  const [tracksReportMarkers, setTracksReportMarkers] = useState(true);
  const reportMarkerTrackingTimerRef = useRef(null);
  const reportClusterRef = useRef(null);

  const [draftCoord, setDraftCoord] = useState(null);
  const [reportPlacementActive, setReportPlacementActive] = useState(false);
  const editingDraftLocationRef = useRef(false);
  const [placementCoordinate, setPlacementCoordinate] = useState(null);
  const reportControlTransition = useRef(new Animated.Value(0)).current;
  const [formOpen, setFormOpen] = useState(false);
  const [siteReportSource, setSiteReportSource] = useState(null);
  const { reportKeyboardVisible, reportKeyboardHeight } = useReportKeyboard(formOpen);
  const reportWizardScrollRef = useRef(null);
  const [form, setForm] = useState({
    title: '',
    selectedTypes: [],
    types: '',
    photos: [],   // 👈 we'll use this
    severity: '',
    selectedNotes: [],
    notes: '',
    startingFundingChoice: 'none',
    startingFundingOther: '',
  });
  const [mapType, setMapType] = useState('standard');
  const [selectedReport, setSelectedReport] = useState(null);
  // Measurement only (lib/analytics.js): what the launch map's readiness rests on, and the
  // open report-details timer with the report it is waiting for.
  const mapReadySignal = useRef('map_ready_fallback');
  const detailsTiming = useRef(null);
  const requestTiming = useRef(null);
  const submissionTiming = useRef(null);
  const [mapUserLocation, setMapUserLocation] = useState(null);
  const [nearbyIds, setNearbyIds] = useState([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // The report just filed: its pin is carried in by the dragonfly instead of landing.
  const [postedPinId, setPostedPinId] = useState(null);
  // Website pin arrival on both phones. The landing plays in a layer above the map, and the
  // real pin is put on the map, still, once it ends, so Android's still snapshots are fine.
  const pinLandings = !prefersReducedMotion();
  const [reportPhotoUrls, setReportPhotoUrls] = useState([]);
  const [editingReportId, setEditingReportId] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const submissionLock = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [photoReviewAccepted, setPhotoReviewAccepted] = useState(false);
  useEffect(() => { setPhotoReviewAccepted(false); }, [formOpen, form.photos]);
  const [saveStage, setSaveStage] = useState('Saving report…');
  const [photoPreparationStatus, setPhotoPreparationStatus] = useState(null);
  const {
    reportStep,
    setReportStep,
    returnToReview,
    isTransitioning,
    stepTranslateX,
    stepOpacity,
    resetReportWizard,
    canAdvanceFromStep,
    goToNextReportStep,
    goToPreviousReportStep,
    jumpToReportStep,
    reportStepPanResponder,
  } = useReportWizardNavigation({ form, setForm, isEditing, selectedReport, photoPreparationStatus });
  const { showPhotoPreparation, isPreparingPhotos } = usePhotoPreparationNotice(photoPreparationStatus);
  const [isCentering, setIsCentering] = useState(false);
  const [isLocatingReportLocation, setIsLocatingReportLocation] = useState(false);
  const [isCheckingReportLocation, setIsCheckingReportLocation] = useState(false);
  const [locationRecovery, setLocationRecovery] = useState(null);
  const reportLocationCheckRef = useRef(null);
  const mapViewRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapSurfaceLoaded, setMapSurfaceLoaded] = useState(false);
  const [showInitialMapLoading, setShowInitialMapLoading] = useState(true);
  const [initialLocationResolved, setInitialLocationResolved] = useState(false);
  const initialLocationRequestStartedRef = useRef(false);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [cleanupWaiver, setCleanupWaiver] = useState(null);
  const [cleanupWaiverOpen, setCleanupWaiverOpen] = useState(false);
  const [cleanupWaiverQueued, setCleanupWaiverQueued] = useState(false);
  const [reportReopenQueued, setReportReopenQueued] = useState(false);
  const [cleanupActionBusy, setCleanupActionBusy] = useState(false);
  const [selectedCleanupAttempt, setSelectedCleanupAttempt] = useState(null);
  const [cleanupAttemptLoading, setCleanupAttemptLoading] = useState(false);
  const [completedCleanupImpact, setCompletedCleanupImpact] = useState(null);
  const [completedCleanupImpactLoading, setCompletedCleanupImpactLoading] = useState(false);
  const [completedCleanupImpactError, setCompletedCleanupImpactError] = useState(null);
  const [completedCleanupImpactReloadKey, setCompletedCleanupImpactReloadKey] = useState(0);
  const {
    reportShareSheetOpen,
    setReportShareSheetOpen,
    reportShareBusyAction,
    shareMapReport,
    shareSelectedReport,
    shareSelectedReportLink,
    shareSelectedReportToInstagram,
  } = useReportSharing({ selectedReport, detailsOpen, completedCleanupImpact, reportPhotoUrls });
  const [locationPermissionGranted, setLocationPermissionGranted] = useState(false);
  const { paymentsEnabled, geminiReviewEnabled } = useCleanupFeatureFlags();
  const [pendingPayoutWorkflowToken, setPendingPayoutWorkflowToken] = useState(null);
  const [payoutGateBusy, setPayoutGateBusy] = useState(false);
  // Report detail photo carousel

  const { user: currentUser } = useSession();
  const {
    profile: currentProfile,
    blockedIds,
    pendingAction, setPendingAction,
    pendingReportCoordinate,
    setPendingReportCoordinate,
    consumePendingReportCoordinate,
    refreshProfile,
  } = useProfile();
  const {
    favoriteIds, toggleFavorite, favoritesReady, setFilters,
    markers,
    restoredMap, loadedRegion, searchPlace, clearSearchPlace, selectedMapReportId: previewId, setSelectedMapReportId: setPreviewId,
    mapRegion: region,
    setMapRegion: setRegion,
    commitMapRegion,
    loading: reportsLoading,
    error: reportsError,
    refreshReports,
    getReportById,
    getReportPhotoUrl,
    upsertReport,
    removeReport,
  } = useReports();
  // First visit: a three-step tour of the map (lib/firstRun.js). Profile can replay it.
  const [firstRunStage, setFirstRunStage] = useFirstRunStage();
  const [tourReplay, setTourReplay] = useState(false);
  // Android needs longer to draw the real pin under the landing stand-in before it is removed.
  // Android pins play their own landing (components/AndroidStillMarker.jsx); iPhone uses a
  // stand-in above the map (components/PinLanding.jsx).
  const pinsLandInPlace = Platform.OS === 'android';
  // Android: once the selected pin laid over a pin has had time to draw, the pin underneath
  // goes invisible (an opacity change, which redraws nothing). Android does not reliably keep
  // the selected pin on top, so the plain one showed through it.
  const [selectedCovered, setSelectedCovered] = useState(null);
  useEffect(() => {
    setSelectedCovered(null);
    if (Platform.OS !== 'android' || !previewId) return undefined;
    const timer = setTimeout(() => setSelectedCovered(previewId), 160);
    return () => clearTimeout(timer);
  }, [previewId]);
  const pins = usePinLandings({ enabled: pinLandings, mapRef: mapViewRef, region, hidden: showInitialMapLoading, postedPinId, inPlace: pinsLandInPlace, replayOnReentry: pinsLandInPlace });
  const currentUserId = permanentUserId(currentUser);
  // The daily "New litter near you" alert: asked once here, with nothing else on screen.
  useNearbyReportAlerts({
    userId: currentUserId,
    location: locationPermissionGranted ? mapUserLocation : null,
    canAsk: isMapScreenFocused && !showInitialMapLoading && !previewId && !reportPlacementActive && !detailsOpen && !formOpen && !firstRunStage && !tourReplay,
  });
  const reportFundingFeedback = useReportFundingFeedback({ geminiReviewEnabled, currentUserId, selectedReport });
  const [draftSaveError, setDraftSaveError] = useState(false);
  useEffect(() => {
    if (!formOpen || isEditing || !currentUserId || !draftCoord || isSaving || (!siteReportSource && cloudDrafts.status(currentUserId, 'report') === 'submitting')) return undefined;
    const timer = setTimeout(() => {
      (siteReportSource ? saveSiteReportDraft(siteReportSource.id, currentUserId, { form, coordinate: draftCoord, step: reportStep }) : saveReportDraft(currentUserId, { form, coordinate: draftCoord, step: reportStep }))
        .then(() => setDraftSaveError(false)).catch(() => setDraftSaveError(true));
    }, 350);
    return () => clearTimeout(timer);
  }, [form, formOpen, isEditing, currentUserId, draftCoord, reportStep, isSaving, siteReportSource]);

  const fundingEnabled = paymentsEnabled && geminiReviewEnabled;

  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const [mapSearchHeight, setMapSearchHeight] = useState(48);
  const previewReport = markers.find((marker) => marker.id === previewId)?.report;
  const [previewControlsHidden, setPreviewControlsHidden] = useState(Boolean(previewReport));
  useEffect(() => {
    if (previewReport) {
      setPreviewControlsHidden(true);
      return undefined;
    }
    const timer = setTimeout(() => setPreviewControlsHidden(false), 180);
    return () => clearTimeout(timer);
  }, [previewReport]);
  const compactMapPreview = screenHeight < 700 || fontScale >= 1.5;
  const nearbyReports = nearbyIds.map((id) => markers.find((marker) => marker.id === id)?.report).filter(Boolean);
  const chooseMapReport = (report) => {
    setNearbyIds([]);
    setPreviewId(report.id);
    const marker = markers.find((item) => item.id === report.id);
    // Bring the pin into the open map above the report card (which covers the middle of the
    // screen), so it stays in sight next to its card instead of hiding behind it.
    if (marker) mapViewRef.current?.animateToRegion(regionWithPointAt(region, marker.coordinate, selectedPinPointY(screenHeight, insets.top, mapSearchHeight), screenHeight), 240);
  };
  const bottomNavClearance = getBottomNavClearance(insets.bottom);

  const locateAndCenterMap = useCallback(async ({
    showPermissionAlert = true,
    requestPermission = true,
    permissionMessage = 'Allow location access to center the map on your position.',
    regionForPosition = userLocationRegion,
    accuracy = Location.Accuracy.Balanced,
    freshLocationTimeoutMs = 8_000,
    animateOnPosition = true,
  } = {}) => {
    let permission = await Location.getForegroundPermissionsAsync();

    if (requestPermission && permission.status !== 'granted' && permission.canAskAgain !== false) {
      permission = await Location.requestForegroundPermissionsAsync();
    }

    if (permission.status !== 'granted') {
      if (showPermissionAlert) showLocationSettingsAlert(permissionMessage);
      return null;
    }

    setLocationPermissionGranted(true);
    let latestRegion = null;
    const result = await findResponsiveUserLocation({
      locationApi: Location,
      accuracy,
      onPosition: (position) => {
        setMapUserLocation(position.coords);
        const nextRegion = regionForPosition(position);
        latestRegion = nextRegion;
        if (animateOnPosition) {
          if (Platform.OS !== 'android') mapViewRef.current?.animateToRegion?.(nextRegion, 240);
          commitMapRegion(nextRegion);
        }
      },
      freshLocationTimeoutMs,
    });

    return latestRegion ?? regionForPosition(result.location);
  }, [commitMapRegion]);

  useEffect(() => {
    if (initialLocationRequestStartedRef.current) return undefined;
    initialLocationRequestStartedRef.current = true;
    if (restoredMap) {
      setInitialLocationResolved(true);
      Location.getForegroundPermissionsAsync().then(permission => setLocationPermissionGranted(permission.status === 'granted')).catch(() => {});
      return undefined;
    }
    let active = true;

    // No saved map: never open on an empty map. Start where the person is, widened to take in
    // the nearest reports, or (without a location, or with none near) on the busiest area.
    (async () => {
      const points = loadReportPoints().catch(() => []);
      const userRegion = await locateAndCenterMap({ showPermissionAlert: false, requestPermission: false, animateOnPosition: false, freshLocationTimeoutMs: 3_000 })
        .catch((error) => { console.log('Initial map location error:', error); return null; });
      const start = startingRegion({ origin: userRegion, points: await points });
      if (active && (start || userRegion)) commitMapRegion(start || userRegion);
    })().finally(() => {
      if (active) setInitialLocationResolved(true);
    });

    return () => {
      active = false;
    };
  }, [locateAndCenterMap, restoredMap]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
      tabBarStyle: showInitialMapLoading ? { display: 'none' } : undefined,
    });
  }, [navigation, showInitialMapLoading]);

  useEffect(() => {
    const transition = Animated.timing(reportControlTransition, {
      toValue: reportPlacementActive ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    transition.start();
    return () => transition.stop();
  }, [reportControlTransition, reportPlacementActive]);

  useEffect(() => navigation.addListener('blur', () => {
    reportLocationCheckRef.current = null;
    setIsCheckingReportLocation(false);
    setLocationRecovery(null);
    setReportPlacementActive(false);
    setPlacementCoordinate(null);
  }), [navigation]);

  useEffect(() => {
    if (!mapReady || mapSurfaceLoaded) return undefined;

    // Apple Maps does not emit onMapLoaded. Keep the branded transition in
    // place briefly, then use onMapReady as a guarded fallback so startup can
    // never become trapped behind the loading screen.
    const fallback = setTimeout(() => { mapReadySignal.current = 'map_ready_fallback'; setMapSurfaceLoaded(true); }, 4000);
    return () => clearTimeout(fallback);
  }, [mapReady, mapSurfaceLoaded]);

  useEffect(() => {
    if (!mapSurfaceLoaded || reportsLoading || !initialLocationResolved) return undefined;
    // Keep the loading screen until the starting area's pins have loaded (at most six seconds).
    if (!mapRegionsAreEquivalent(loadedRegion, region)) {
      const fallback = setTimeout(() => {
        onLaunchReady?.(); setShowInitialMapLoading(false);
        trackLaunchToMap({ mapSignal: mapReadySignal.current, pins: 'timeout' });
      }, 6000);
      return () => clearTimeout(fallback);
    }

    onLaunchReady?.();
    setShowInitialMapLoading(false);
    trackLaunchToMap({ mapSignal: mapReadySignal.current, pins: 'loaded' });
    return undefined;
  }, [initialLocationResolved, mapSurfaceLoaded, onLaunchReady, reportsLoading, loadedRegion, region]);

  useEffect(() => {
    if (!route?.params?.tourKey) return;
    navigation.setParams({ tourKey: undefined });
    setPreviewId(null);
    setTourReplay(true);
  }, [route?.params?.tourKey]);
  const tourVisible = (firstRunStage === FIRST_RUN_START || tourReplay) && isMapScreenFocused && !showInitialMapLoading
    && !previewId && !reportPlacementActive && !detailsOpen && !formOpen;

  const mapControlsBottom = bottomNavClearance + BOTTOM_NAV_METRICS.mapControlGap;
  const reportControlWidth = fontScale >= 1.5
    ? screenWidth - 32
    : reportPlacementActive || isLocatingReportLocation
      ? Math.min(screenWidth - 100, 194 + 120 * (fontScale - 1))
      : Math.max(168, Math.min(screenWidth - 148, 64 + 112 * fontScale)); // website: min-width 168
  // Leave 20px margin on each side of the main report photo
  const reportHeroWidth = Math.max(screenWidth - 40, 280);

  useCleanupNoticePrompt({ currentUserId, refreshReports, navigation });

  useEffect(() => {
    if (!cleanupWaiverQueued || detailsOpen) return undefined;

    const timer = setTimeout(() => {
      setCleanupWaiverQueued(false);
      setCleanupWaiverOpen(true);
    }, 350);

    return () => clearTimeout(timer);
  }, [cleanupWaiverQueued, detailsOpen]);

  useEffect(() => {
    if (!reportReopenQueued || cleanupWaiverOpen) return undefined;

    const timer = setTimeout(() => {
      setReportReopenQueued(false);
      if (selectedReport) setDetailsOpen(true);
    }, 350);

    return () => clearTimeout(timer);
  }, [cleanupWaiverOpen, reportReopenQueued, selectedReport]);



  // =============================
// Multi-step Report Form
// =============================

const hasAttachedReportPhoto = () => (
  hasRequiredReportPhoto({
    photoUris: form.photos,
    existingPhotoPaths: selectedReport?.photo_paths,
    isEditing,
  })
);

const startingFundingAmount = form.startingFundingChoice === 'other'
  ? form.startingFundingOther
  : form.startingFundingChoice;
const hasStartingFundingChoice = !fundingEnabled
  || isEditing
  || Boolean(form.startingFundingChoice);
const wantsStartingFunding = fundingEnabled
  && !isEditing
  && hasStartingFundingChoice
  && form.startingFundingChoice !== 'none';
const startingContributionCents = wantsStartingFunding
  ? parseContributionAmount(startingFundingAmount)
  : null;

// The pin identifies the litter; fresh device GPS checks that it is nearby.
const beginReportAtCoordinate = (coord, savedForm = null, savedStep = 0, missingPhotoCount = 0) => {
  if (!navigation.isFocused()) return;
  const selectedCoordinate = mapCenterCoordinate(coord);
  if (!selectedCoordinate) {
    Alert.alert('Map location unavailable', 'Choose a report location on the map and try again.');
    return;
  }
  editingDraftLocationRef.current = false;
  setSiteReportSource(null);
  setDraftCoord(selectedCoordinate);
  setForm(savedForm || {
    title: '', selectedTypes: [], types: '', photos: [], severity: '',
    selectedNotes: [], notes: '', startingFundingChoice: 'none', startingFundingOther: '',
  });
  resetReportWizard();
  setReportStep(savedStep);
  if (missingPhotoCount) Alert.alert('Add your photo again', 'A saved photo is no longer on this device. Your other answers have been kept.');
  setFormOpen(true);
};

const beginSiteReport = async source => {
  if (!currentUserId) { showPermanentAccountRequired(); return; }
  try {
    const saved = await loadSiteReportDraft(source.id, currentUserId);
    beginReportAtCoordinate(source.location, saved?.form || { title: source.title || '', selectedTypes: [], types: '', photos: [], severity: '', selectedNotes: [], notes: '', startingFundingChoice: 'none', startingFundingOther: '' }, saved?.step || 0, saved?.missingPhotoCount || 0);
    setSiteReportSource(source);
    setIsEditing(false); setEditingReportId(null); setDetailsOpen(false);
  } catch { Alert.alert('Draft unavailable', 'Your saved report could not be opened. Please try again.'); }
};
const openSiteReport = async id => {
  try {
    const report = await getReportById(id);
    if (!report || blockedIds.includes(report.user_id)) throw new Error('Report unavailable');
    openReportDetails(report, 'site_timeline');
  } catch { Alert.alert('Report unavailable', 'This report could not be opened. Please try again.'); }
};

useEffect(() => {
  if (!route?.params?.resumeDraft || !navigation.isFocused()) return;
  navigation.setParams({ resumeDraft: undefined });
  loadReportDraft(currentUserId).then(saved => {
    if (saved && navigation.isFocused()) beginReportAtCoordinate(saved.coordinate, saved.form, saved.step, saved.missingPhotoCount);
  }).catch(() => Alert.alert('Draft unavailable', 'Please try opening your draft again.'));
}, [route?.params?.resumeDraft, currentUserId, navigation]);

const openReportLocationPicker = async (skipDraft = false) => {
  editingDraftLocationRef.current = false;
  if (skipDraft !== true) trackParticipation('report', 'action_tapped');
  if (skipDraft !== true && currentUserId) {
    try {
      const saved = await loadReportDraft(currentUserId);
      if (saved) {
        Alert.alert('Resume your report?', 'Resume your saved details, photos, and chosen report location. Account sync status is shown inside the draft.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Start new', style: 'destructive', onPress: async () => { try { await clearReportDraft(currentUserId); openReportLocationPicker(true); } catch(error) { Alert.alert('Draft kept', error.message || 'Check your connection and try again.'); } } },
          { text: 'Resume draft', onPress: () => beginReportAtCoordinate(saved.coordinate, saved.form, saved.step, saved.missingPhotoCount) },
        ]);
        return;
      }
    } catch { Alert.alert('Draft unavailable', 'Your saved report could not be loaded. Please try again.'); return; }
  }
  if (!navigation.isFocused()) return;
  const initialCoordinate = mapCenterCoordinate(region);
  if (!initialCoordinate) {
    Alert.alert('Map location unavailable', 'Move the map and try again.');
    return;
  }
  // Guests choose the spot first; sign-in is asked for when they confirm it (confirmReportLocation).
  let placementRegion = mapUserLocation
    ? reportLocationRegion({ coords: mapUserLocation })
    : region;
  if (!mapUserLocation) {
    setIsLocatingReportLocation(true);
    try {
      const locatedRegion = await locateAndCenterMap({
        permissionMessage: 'Allow location access to begin a report near your current position.',
        regionForPosition: reportLocationRegion,
        accuracy: Location.Accuracy.Balanced,
        freshLocationTimeoutMs: 4_000,
        animateOnPosition: false,
      });
      if (locatedRegion) placementRegion = locatedRegion;
    } catch (error) {
      console.log('Report location centering error:', error);
      Alert.alert(
        'Current location unavailable',
        'Move the pin to the litter location. Location access and a fresh GPS reading within 50 miles are required to confirm it.',
      );
    } finally {
      setIsLocatingReportLocation(false);
    }
  }
  if (!navigation.isFocused()) return;
  const coord = mapCenterCoordinate(placementRegion);
  if (!coord) {
    Alert.alert('Map location unavailable', 'Move the map and try again.');
    return;
  }
  setSelectedReport(null);
  setDetailsOpen(false);
  setPreviewId(null);
  if (Platform.OS !== 'android') mapViewRef.current?.animateToRegion?.(placementRegion, 280);
  commitMapRegion(placementRegion);
  setPlacementCoordinate(coord);
  setReportPlacementActive(true);
};

const changeDraftLocation = () => {
  editingDraftLocationRef.current = true;
  setFormOpen(false);
  setPlacementCoordinate(draftCoord);
  setReportPlacementActive(true);
  const nextRegion = { ...region, ...draftCoord };
  commitMapRegion(nextRegion);
  if (Platform.OS !== 'android') mapViewRef.current?.animateToRegion(nextRegion, 240);
};

const cancelReportLocationPicker = () => {
  reportLocationCheckRef.current = null;
  setIsCheckingReportLocation(false);
  setReportPlacementActive(false);
  setPlacementCoordinate(null);
  if (editingDraftLocationRef.current) {
    editingDraftLocationRef.current = false;
    setFormOpen(true);
  }
};

const confirmReportLocation = async () => {
  if (reportLocationCheckRef.current) return;
  const coord = placementCoordinate || mapCenterCoordinate(region);
  if (!coord) {
    Alert.alert('Map location unavailable', 'Move the map and try again.');
    return;
  }

  const request = {};
  reportLocationCheckRef.current = request;
  setIsCheckingReportLocation(true);
  try {
    await requireReportLocation(Location, coord);
    if (reportLocationCheckRef.current !== request || !navigation.isFocused()) return;
    trackParticipation('report', 'location_confirmed');
    if (!isPermanentUser(currentUser)) {
      // The spot is kept through sign-in; the report form opens on it afterwards. Backing
      // out of sign-in returns here with the pin still placed.
      setPendingAction(null);
      setPendingReportCoordinate(coord);
      navigation.getParent()?.navigate('Auth');
      return;
    }
    setReportPlacementActive(false);
    setPlacementCoordinate(null);
    if (editingDraftLocationRef.current) {
      editingDraftLocationRef.current = false;
      setDraftCoord(coord);
      setFormOpen(true);
    } else {
      beginReportAtCoordinate(coord);
    }
  } catch (error) {
    if (reportLocationCheckRef.current === request && navigation.isFocused()) {
      const reason = reportLocationFailureReason(error) || 'location_unavailable';
      trackParticipationFailure('report', 'location_confirmed', reason);
      setLocationRecovery({ reason, context: 'placement' });
    }
  } finally {
    if (reportLocationCheckRef.current === request) {
      reportLocationCheckRef.current = null;
      setIsCheckingReportLocation(false);
    }
  }
};

useEffect(() => {
  if (!isMapScreenFocused || !currentUserId || !pendingReportCoordinate) return;
  const coordinate = consumePendingReportCoordinate();
  // The spot was confirmed before sign-in, so go straight to the report form on it.
  if (coordinate) {
    mapViewRef.current?.animateToRegion?.({
      ...region,
      ...coordinate,
    }, 240);
    beginReportAtCoordinate(coordinate);
  }
}, [currentUserId, isMapScreenFocused, pendingReportCoordinate]);

useEffect(() => navigation.addListener('focus', () => {
  if (!isPermanentUser(currentUser)) { setPendingReportCoordinate(null); setPendingAction(null); }
}), [currentUser, navigation, setPendingReportCoordinate, setPendingAction]);

const reconcileReportAfterBlockedMutation = async (reportId) => {
  try {
    const latestReport = await getReportById(reportId);
    if (latestReport) upsertReport(latestReport);
    else removeReport(reportId);
    return latestReport;
  } catch (error) {
    console.log('Report reconciliation error:', error);
    await refreshReports({ showRefresh: false });
    return null;
  }
};

const refreshReportAfterFundingReview = (reportId, logLabel) => {
  requestGeminiReview({ reportId })
    .then(async () => {
      const reviewedReport = await getReportById(reportId);
      if (reviewedReport) upsertReport(reviewedReport);
    })
    .catch((reviewError) => {
      console.log(logLabel, reviewError);
    });
};

const openPayoutSetupForWorkflow = (action) => {
  const parentNavigation = navigation.getParent();
  if (!parentNavigation) {
    Alert.alert('Payout setup unavailable', 'Please try again from the Profile screen.');
    return false;
  }

  const workflowToken = createPayoutWorkflow(action);
  setPendingPayoutWorkflowToken(workflowToken);

  setDetailsOpen(false);

  parentNavigation.navigate('PayoutSetup', {
    workflowToken,
    workflowKind: action.kind,
  });
  return true;
};


// Save Report Function
  const saveReport = async () => {
    if (!draftCoord && !isEditing) return;

    try {
      const userId = permanentUserId(currentUser);
      setSaveStage(isEditing ? 'Saving report changes…' : 'Saving report details…');

      if (!userId) {
        setDraftCoord(null);
        setFormOpen(false);
        setIsEditing(false);
        setEditingReportId(null);
        showPermanentAccountRequired();
        return;
      }

      const createPayload = {
        title: normalizeReportTitle(form.title),
        litter_types: form.selectedTypes?.length ? form.selectedTypes : null,
        types: form.types?.trim() || null,
        notes_presets: form.selectedNotes?.length ? form.selectedNotes : null,
        notes_other: form.notes?.trim() || null,
        severity: hasPlanAnswers(form.cleanupPlan) ? cleanupEstimate(form.cleanupPlan).severity : form.severity || null,
        ...(hasPlanAnswers(form.cleanupPlan) && {cleanup_plan:reportPlanAnswers(form.cleanupPlan)}),
        latitude: draftCoord.latitude,
        longitude: draftCoord.longitude,
        user_id: userId,
      };

      const updatePayload = {
        title: normalizeReportTitle(form.title),
        litter_types: form.selectedTypes?.length ? form.selectedTypes : null,
        types: form.types?.trim() || null,
        notes_presets: form.selectedNotes?.length ? form.selectedNotes : null,
        notes_other: form.notes?.trim() || null,
        severity: hasPlanAnswers(form.cleanupPlan) ? cleanupEstimate(form.cleanupPlan).severity : form.severity || null,
        // A one-tap size replaces any earlier planner estimate, so the cards follow the new answer.
        cleanup_plan: hasPlanAnswers(form.cleanupPlan) ? reportPlanAnswers(form.cleanupPlan) : null,
      };

      let data, error;

      if (isEditing && editingReportId) {
        let replacementPhotoPaths = [];
        if (form.photos?.length > 0) {
          replacementPhotoPaths = await uploadReportPhotos(
            form.photos,
            editingReportId,
            userId,
            setSaveStage,
          );
        }
        const previousPhotoPaths = selectedReport?.photo_paths ?? [];
        ({ data, error } = await supabase
          .from('reports')
          .update({
            ...updatePayload,
            ...(replacementPhotoPaths.length > 0
              ? { photo_paths: replacementPhotoPaths }
              : {}),
          })
          .eq('id', editingReportId)
          .eq('user_id', userId)
          .select()
          .single());
        if (error && replacementPhotoPaths.length > 0) {
          await supabase.storage.from('report_photos').remove(replacementPhotoPaths);
        }
        if (!error && replacementPhotoPaths.length > 0) {
          const obsoletePaths = previousPhotoPaths.filter(
            (path) => !replacementPhotoPaths.includes(path)
          );
          if (obsoletePaths.length > 0) {
            const { error: cleanupError } = await supabase.storage
              .from('report_photos')
              .remove(obsoletePaths);
            if (cleanupError) console.log('Old report photo cleanup failed:', cleanupError);
          }
          if (geminiReviewEnabled) {
            refreshReportAfterFundingReview(
              editingReportId,
              'Updated report funding photo review deferred:',
            );
          }
        }
      } else if (siteReportSource) {
        const result = await publishSiteReport({ sourceId: siteReportSource.id, userId, payload: createPayload, form, coordinate: draftCoord, upload: uploadReportPhotos, onProgress: setSaveStage });
        data = result.report;
        if (result.alreadyReported) {
          const current = await getReportById(data.id);
          if (!current || blockedIds.includes(current.user_id)) throw new Error('This report is unavailable.');
          await clearSiteReportSubmission(siteReportSource.id, userId);
          setSiteReportSource(null); setDraftCoord(null); setFormOpen(false); resetReportWizard();
          upsertReport(current); openReportDetails(current, 'site_timeline');
          void refreshReports({ showRefresh: false });
          submissionTiming.current?.finish('ready');
          Alert.alert('Already reported', 'New litter has already been reported.');
          return;
        }
      } else {
        data = await publishReportDraft({ userId, payload: createPayload, form, coordinate: draftCoord, upload: uploadReportPhotos, onProgress: setSaveStage });
      }

      if (error) {
        if (
          isEditing
          && (
            error.code === 'PGRST116'
            || /0 rows|no rows|cannot coerce/i.test(error.message ?? '')
          )
        ) {
          const latestReport = await reconcileReportAfterBlockedMutation(editingReportId);
          setFormOpen(false);
          setIsEditing(false);
          setEditingReportId(null);
          setDraftCoord(null);

          if (latestReport) {
            setSelectedReport(latestReport);
            setDetailsOpen(true);
            Alert.alert(
              'Report locked',
              'Cleanup activity has started, so this report can no longer be edited.'
            );
          } else {
            Alert.alert('Report unavailable', 'This report is no longer available.');
          }
          return;
        }

        if (!isEditing) trackParticipationFailure('report', 'review', 'publication_unconfirmed');
        submissionTiming.current?.finish('failed');
        Alert.alert('Couldn’t save report', userMessage(error, 'Your report hasn’t been saved. Please try again.'));
        return;
      }

      if (!isEditing) {
        trackParticipation('report', 'published');
        submissionTiming.current?.finish('ready');
        hapticSuccess();
        showFlowDone({ bug: 'dragonfly', title: 'Report posted', text: 'Thanks for helping keep the community clean!' });
        setPostedPinId(data.id);
        setTimeout(() => setPostedPinId(null), 4000);
        if (geminiReviewEnabled) refreshReportAfterFundingReview(data.id, 'Report photo review deferred:');
        if (siteReportSource) {
          await clearSiteReportDraft(siteReportSource.id, currentUserId).catch(error => console.log('Published site draft cleanup deferred:', error));
          await clearSiteReportSubmission(siteReportSource.id, currentUserId).catch(error => console.log('Published site submission cleanup deferred:', error));
          void refreshReports({ showRefresh: false });
        } else {
          await clearReportDraft(currentUserId).catch(error => console.log('Published draft cleanup deferred:', error));
          await clearReportSubmission(currentUserId).catch(error => console.log('Published submission cleanup deferred:', error));
        }
      }
      upsertReport({ ...data, reporter: data.reporter || currentProfile });
      if (isEditing) await refreshReports({ showRefresh: false });
      else refreshProfile().catch((profileError) => {
        console.log('Profile refresh deferred after report save:', profileError);
      });

      setSiteReportSource(null);
      setDraftCoord(null);
      setFormOpen(false);
        setIsEditing(false);
      setEditingReportId(null);
      resetReportWizard();

      if (!isEditing && startingContributionCents) {
        const initialAmount = (startingContributionCents / 100).toFixed(2);
        await savePendingReportFunding(data.id, initialAmount).catch((error) => {
          console.log('Pending report funding save error:', error);
        });
        navigation.getParent()?.navigate('FundingContribution', {
          reportId: data.id,
          initialAmount,
          fromReportCreation: true,
        });
      } else if (isEditing) {
        // A new report already showed its finish banner above; an edit gets its own.
        showFlowDone({ bug: 'dragonfly', title: 'Report updated', text: 'Your changes are saved.' });
      }
    } catch (e) {
      console.error('Unexpected save error:', e);
      const locationReason = reportLocationFailureReason(e);
      if (!isEditing) {
        trackParticipationFailure('report', 'review', locationReason || (e?.photoStep === 'prepare' ? 'photo_prepare_failed' : e?.photoStep === 'upload' ? 'photo_upload_failed' : 'publication_unconfirmed'));
        submissionTiming.current?.finish('failed');
      }
      if (locationReason) { Keyboard.dismiss(); setLocationRecovery({ reason: locationReason, context: 'submission' }); return; }
      Alert.alert(
        'Couldn’t finish saving report',
        isEditing ? userMessage(e, 'Your changes haven’t been saved. Please try again.') : `${userMessage(e, 'The upload was interrupted.')} Your answers remain here. Try submitting again to continue.`
      );
    }
  };

// Final submit from Review screen
const submitReport = async () => {
  if (isSaving || submissionLock.current || !photoReviewAccepted) return;

  if (!hasAttachedReportPhoto()) {
    Alert.alert(
      'Photo required',
      'Add at least one clear photo so volunteers can identify the cleanup site.'
    );
    jumpToReportStep(0);
    return;
  }

  if (!canAdvanceFromStep(1)) {
    Alert.alert('Litter type required', 'Choose at least one litter type.');
    jumpToReportStep(1);
    return;
  }

  if (!canAdvanceFromStep(2)) {
    Alert.alert('Cleanup estimate', 'Review the time and lifting questions.');
    jumpToReportStep(2);
    return;
  }

  if (!canAdvanceFromStep(3)) {
    jumpToReportStep(3);
    return;
  }

  if (!hasStartingFundingChoice) {
    Alert.alert(
      'Choose cleanup funding',
      'Select No contribution now or choose an amount to add.'
    );
    return;
  }

  if (wantsStartingFunding && !startingContributionCents) {
    Alert.alert(
      'Enter a valid contribution',
      'Choose at least $1 and no more than $1,000, or select No contribution now.'
    );
    return;
  }

  submissionLock.current = true;
  setIsSaving(true);
  setSaveStage('Saving report details…');
  submissionTiming.current = isEditing ? null : startTiming('submission', { flow: 'report' });

  try {
    await saveReport();
  } finally {
    submissionTiming.current?.cancel(); // ended without an outcome (e.g. signed out)
    submissionTiming.current = null;
    submissionLock.current = false;
    setIsSaving(false);
    setSaveStage('Saving report…');
  }
};

  // Cancel Report
  const discardDraft = () => {
    if (!isEditing && currentUserId) {
      const clear = siteReportSource ? Promise.all([clearSiteReportDraft(siteReportSource.id, currentUserId), clearSiteReportSubmission(siteReportSource.id, currentUserId)]) : clearReportDraft(currentUserId);
      clear.catch(() => setDraftSaveError(true));
    }
    setSiteReportSource(null);
    setDraftCoord(null);
    setFormOpen(false);
    setIsEditing(false);
    setEditingReportId(null);
    resetReportWizard();
  };

  const cancelDraft = () => {
    const hasDraftContent = isEditing
      || reportStep > 0
      || Boolean(form.title?.trim())
      || Boolean(form.types?.trim())
      || Boolean(form.notes?.trim())
      || form.selectedTypes.length > 0
      || form.selectedNotes.length > 0
      || form.photos.length > 0
      || Boolean(form.severity)
      || Boolean(form.startingFundingChoice && form.startingFundingChoice !== 'none')
      || Boolean(form.startingFundingOther?.trim());

    if (!hasDraftContent) {
      discardDraft();
      return;
    }

    Alert.alert(
      isEditing ? 'Discard report changes?' : 'Keep your report?',
      isEditing
        ? 'Your unsaved changes will be lost.'
        : 'Save your details and photos to finish later, or discard this draft.',
      [
        { text: 'Keep editing', style: 'cancel' },
        ...(!isEditing ? [{ text: 'Save for later', onPress: async () => {
          try {
            if (siteReportSource) await saveSiteReportDraft(siteReportSource.id, currentUserId, { form, coordinate: draftCoord, step: reportStep });
            else await saveReportDraft(currentUserId, { form, coordinate: draftCoord, step: reportStep });
            setFormOpen(false); setDraftCoord(null); setSiteReportSource(null);
          }
          catch { Alert.alert('Draft not saved', 'Keep this screen open and try again.'); }
        } }] : []),
        { text: 'Discard', style: 'destructive', onPress: discardDraft },
      ],
    );
  };

// User Can Center Back to their Location on Map
  const centerOnUser = async () => {
    if (isCentering) return;
    setIsCentering(true);
    try {
      await locateAndCenterMap();
    } catch (e) {
      console.log('Center error:', e);
      setMapUserLocation(null);
      Alert.alert(
        Device.isDevice ? 'Location unavailable' : 'Simulator location unavailable',
        Device.isDevice
          ? (e?.message || 'Unable to find your location. Please try again.')
          : 'The iOS simulator uses a simulated location, not your physical location. Choose Features → Location in Simulator to set a test location, or use Litterbugs on an iPhone to check your actual location.',
      );
    } finally {
      setIsCentering(false);
    }
  };

// Can Change Map Type - Sattelite, Ect
  const toggleMapType = () => {
    setMapType((prev) => {
      if (prev === 'standard') return 'satellite';
      if (prev === 'satellite') return 'hybrid';
      if (prev === 'hybrid') return Platform.OS === 'android' ? 'terrain' : 'standard';
      if (prev === 'terrain') return 'standard';
      return 'standard';
    });
  };




  // Photo upload function
  const pickImage = async (source = 'library') => {
    if (isSaving || photoPreparationStatus) return;
    setPhotoPreparationStatus(
      source === 'camera' ? 'Opening camera…' : 'Opening photo library…',
    );

    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (permission.status !== 'granted') {
          Alert.alert(
            'Camera permission required',
            'Allow camera access to take litter report photos.',
          );
          return;
        }
      }

      // PHPicker grants access only to the photos the user selects, so requesting
      // full-library permission first is unnecessary and can open a separate
      // limited-access sheet instead of the report photo picker on iOS.
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(reportCameraPickerOptions({
          nativePhotoOptimizationAvailable: isPhotoOptimizationAvailable(),
        }))
        : await ImagePicker.launchImageLibraryAsync(
          reportPhotoPickerOptions(form.photos.length, {
            nativePhotoOptimizationAvailable: isPhotoOptimizationAvailable(),
          }),
        );

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setPhotoPreparationStatus(
          `Preparing ${result.assets.length} selected ${result.assets.length === 1 ? 'photo' : 'photos'}…`,
        );
        const preparedAssets = [];
        for (let index = 0; index < result.assets.length; index += 1) {
          setPhotoPreparationStatus(
            `Preparing photo ${index + 1} of ${result.assets.length}…`,
          );
          const prepared = await preparePhotoForSafetyScan(result.assets[index].uri, { width: result.assets[index].width, height: result.assets[index].height });
          preparedAssets.push({ uri: prepared.uri });
        }
        setForm((prev) => ({
          ...prev,
          photos: mergeReportPhotoUris(prev.photos, preparedAssets),
        }));
      }
    } catch (e) {
      console.log('Image picker error:', e);
      Alert.alert('Couldn’t add photos', e?.message || 'Unable to open the photo library right now.');
    } finally {
      setPhotoPreparationStatus(null);
    }
  };

    // Delete Photos
    const removePhoto = (index) => {
      setForm((prev) => ({
        ...prev,
        photos: prev.photos.filter((_, i) => i !== index),
      }));
    };

const refreshReportMarkerSnapshots = useCallback(() => {
  if (markers.length === 0) return;

  setTracksReportMarkers(true);
  if (reportMarkerTrackingTimerRef.current) {
    clearTimeout(reportMarkerTrackingTimerRef.current);
  }
  reportMarkerTrackingTimerRef.current = setTimeout(() => {
    setTracksReportMarkers(false);
    reportMarkerTrackingTimerRef.current = null;
  }, 1000);
}, [markers.length]);

useEffect(() => {
  refreshReportMarkerSnapshots();
}, [refreshReportMarkerSnapshots]);

useEffect(() => () => {
  if (reportMarkerTrackingTimerRef.current) {
    clearTimeout(reportMarkerTrackingTimerRef.current);
  }
}, []);

const getClusterStatusCounts = (clusterId) => {
  const leaves = reportClusterRef.current?.getLeaves(clusterId, Infinity) || [];
  return clusterStatusCounts(leaves);
};

const openReportDetails = (report, source = 'preview_card', timing = null) => {
  if (!report) return;
  if (detailsTiming.current?.reportId === report.id) {
    if (timing && timing !== detailsTiming.current.timer) timing.cancel(); // already waiting for it
  } else {
    detailsTiming.current?.timer.finish('closed');
    detailsTiming.current = { reportId: report.id, timer: timing ?? startTiming('report_details', { source }, { timeoutMs: 30000 }) };
  }
  setReportOpenRevision(value => value + 1);
  setPreviewId(null);
  setNearbyIds([]);
  const firstPhotoPath = report.photo_paths?.[0];
  const openingCompletedReport = report.cleanup_state === 'completed';
  if (firstPhotoPath) {
    getReportPhotoUrl(firstPhotoPath).catch((error) => {
      console.log('Report photo prefetch error:', error);
    });
  }
  setReportPhotoUrls([]);
  setPhotosLoading(Boolean(firstPhotoPath));
  setSelectedCleanupAttempt(null);
  setCleanupAttemptLoading(Boolean(currentUserId && isCleanupInProgress(report)));
  setCompletedCleanupImpact(null);
  setCompletedCleanupImpactError(null);
  setCompletedCleanupImpactLoading(openingCompletedReport);
  setSelectedReport(report);
  setPreviewId(report.id);
  setDetailsOpen(true);
};

const editReportPhotos = (report) => {
  if (!canEditOrDeleteReport(report, currentUser) || report.funding_locked_at) return false;
  reopenReportOnFocus.current = false;
  setSiteReportSource(null);
  setSelectedReport(report);
  setForm({
    title: report.title || '', selectedTypes: report.litter_types || [],
    types: report.types || '', photos: [], severity: report.severity || '', cleanupPlan: hasPlanAnswers(report.cleanup_plan) ? readPlan(report.cleanup_plan) : undefined,
    selectedNotes: report.notes_presets || [], notes: report.notes_other || '',
    startingFundingChoice: 'none', startingFundingOther: '',
  });
  setEditingReportId(report.id);
  setIsEditing(true);
  setDraftCoord({ latitude: report.latitude, longitude: report.longitude });
  resetReportWizard();
  setDetailsOpen(false);
  setFormOpen(true);
  return true;
};

const openLitterTag = tag => {
  clearSearchPlace();
  if (selectedReport && Number.isFinite(selectedReport.latitude) && Number.isFinite(selectedReport.longitude)) {
    commitMapRegion({ latitude: selectedReport.latitude, longitude: selectedReport.longitude, latitudeDelta: 0.08, longitudeDelta: 0.08 });
  }
  setFilters({ ...DEFAULT_REPORT_FILTERS, query: litterTagQuery(tag) });
  reopenReportOnFocus.current = true;
  setDetailsOpen(false);
  navigation.navigate('Reports');
};

const closeReportDetails = () => {
  detailsTiming.current?.timer.finish('closed');
  detailsTiming.current = null;
  finishAppOpen('closed', 'report');
  setDetailsOpen(false);
  setSelectedReport(null);
  setPreviewId(null);
  if (route?.params?.returnTo === 'Reports') {
    navigation.setParams({ reportId: undefined, returnTo: undefined });
    navigation.navigate('Reports');
  }
};

useEffect(() => {
  if (selectedReport?.user_id && blockedIds.includes(selectedReport.user_id)) {
    detailsTiming.current?.timer.finish('closed');
    detailsTiming.current = null;
    setDetailsOpen(false);
    setSelectedReport(null);
  }
}, [blockedIds, selectedReport?.user_id]);

// Opened from the daily nearby alert: show the whole alert area around where the person is.
useEffect(() => {
  if (!route?.params?.showNearby) return;
  navigation.setParams({ showNearby: undefined });
  setPreviewId(null);
  locateAndCenterMap({
    showPermissionAlert: false,
    requestPermission: false,
    regionForPosition: (position) => nearbyAlertRegion(position.coords),
  }).catch(() => {});
}, [route?.params?.showNearby]);

useEffect(() => {
  const requestedReportId = route?.params?.reportId;
  if (!requestedReportId) return undefined;

  let active = true;
  // Timed from the request (list tap, shared link, notification), including the report fetch.
  // This effect re-runs when pins refresh; the same request keeps its first start time.
  if (!route?.params?.editPhotos && (requestTiming.current?.id !== requestedReportId || !requestTiming.current.timer.active)) {
    requestTiming.current?.timer.cancel();
    const source = pendingAppOpenSource('report') ?? (route?.params?.returnTo === 'Reports' ? 'report_list' : 'in_app');
    requestTiming.current = { id: requestedReportId, source, timer: startTiming('report_details', { source }, { timeoutMs: 30000 }) };
  }
  const timing = route?.params?.editPhotos ? null : requestTiming.current.timer;
  const openSource = route?.params?.editPhotos ? 'in_app' : requestTiming.current.source;

  const openRequestedReport = async () => {
    const requestedMarker = markers.find(
      ({ id }) => String(id) === String(requestedReportId)
    );

    try {
      // Recheck ownership and locks before an edit requested from another page.
      const report = route?.params?.editPhotos
        ? await getReportById(requestedReportId)
        : requestedMarker?.report ?? await getReportById(requestedReportId);

      if (!active) return;

      if (!report) {
        timing?.finish('unavailable');
        finishAppOpen('unavailable', 'report');
        Alert.alert('Report unavailable', 'This cleanup report could not be opened.');
        navigation.setParams({ reportId: undefined });
        return;
      }

      const latitude = Number(report.latitude);
      const longitude = Number(report.longitude);
      if (route?.params?.returnTo !== 'Reports' && Number.isFinite(latitude) && Number.isFinite(longitude)) {
        commitMapRegion({
          latitude,
          longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        });
      }

      if (!route?.params?.editPhotos || !editReportPhotos(report)) openReportDetails(report, openSource, timing);
      else timing?.cancel();
      navigation.setParams({ reportId: undefined, editPhotos: undefined });
    } catch (error) {
      console.log('Requested report load error:', error);
      // A previous fetch can reject after another link has superseded it. It must
      // not finish the newer link's analytics outcome or show its error alert.
      if (!active) return;
      timing?.finish('failed');
      finishAppOpen('failed', 'report');
      if (active) {
        Alert.alert('Report unavailable', 'Check your connection and try again.');
      }
    }
  };

  openRequestedReport();

  return () => {
    active = false;
  };
}, [
  commitMapRegion,
  getReportById,
  markers,
  navigation,
  route?.params?.reportId,
  route?.params?.editPhotos,
]);

  useSelectedReportLoaders({
    selectedReport,
    currentUserId,
    reportOpenRevision,
    completedCleanupImpactReloadKey,
    getReportPhotoUrl,
    setPhotosLoading,
    setReportPhotoUrls,
    setSelectedCleanupAttempt,
    setCleanupAttemptLoading,
    setCompletedCleanupImpact,
    setCompletedCleanupImpactError,
    setCompletedCleanupImpactLoading,
  });

  const userOwnsSelectedReport = canManageReport(selectedReport, currentUser);
  const canEditOrDeleteSelectedReport = canEditOrDeleteReport(
    selectedReport,
    currentUser
  );
  const cleanupEligible = canOfferCleanup(selectedReport, currentUser);
  const cleanupDiscoverable = isCleanupAvailable(selectedReport);
  const currentUserIsCleaner = isCurrentCleaner(
    selectedCleanupAttempt,
    currentUser
  );
  const currentUserIsReporter = Boolean(
    currentUserId
    && selectedCleanupAttempt?.reporter_id === currentUserId
  );
  const selectedReportIsShareable = isReportShareable(selectedReport);
  const selectedReportCanOpenFunding = fundingEnabled
    && isCleanupAvailable(selectedReport)
    && selectedReport?.cleanup_state === 'available'
    && selectedReport?.renewal_status === 'active';
  const selectedReportHasUtilityActions = selectedReportCanOpenFunding
    || selectedReportIsShareable;
  const [cardCleanReportId, setCardCleanReportId] = useState(null);
  const reportDetailsPreparing = photosLoading
    || cleanupAttemptLoading
    || (
      selectedReport?.cleanup_state === 'completed'
      && completedCleanupImpactLoading
    );

  // Session replay stays off while the map itself is in front (lib/analytics.js); it resumes
  // while report details or the report form (except its map placement step) cover the map.
  const mapCoveredBySheet = isMapScreenFocused && (detailsOpen || (formOpen && !reportPlacementActive));
  useEffect(() => { setMapCoveredForReplay(mapCoveredBySheet); }, [mapCoveredBySheet]);
  useEffect(() => () => setMapCoveredForReplay(false), []);

  useEffect(() => {
    const pending = detailsTiming.current;
    if (!pending || !detailsOpen || selectedReport?.id !== pending.reportId || reportDetailsPreparing) return;
    detailsTiming.current = null;
    const photos = !selectedReport.photo_paths?.length ? 'none' : reportPhotoUrls.length ? 'ready' : 'unavailable';
    pending.timer.finish('ready', { photos });
    finishAppOpen('shown', 'report');
  }, [detailsOpen, selectedReport, reportDetailsPreparing, reportPhotoUrls.length]);

  useEffect(() => {
    if (!detailsOpen || !selectedReport?.id) return;
    const latestReport = markers.find(({ id }) => id === selectedReport.id)?.report;
    if (!latestReport) return;

    setSelectedReport((current) => {
      if (!current || current.id !== latestReport.id) return current;
      if (
        current.funded_amount_cents === latestReport.funded_amount_cents
        && current.cleanup_issue_hold === latestReport.cleanup_issue_hold
        && current.cleanup_state === latestReport.cleanup_state
        && current.content_revision === latestReport.content_revision
        && current.funding_locked_at === latestReport.funding_locked_at
        && current.funding_eligibility === latestReport.funding_eligibility
        && current.funding_hold_reason === latestReport.funding_hold_reason
        && current.original_photo_reviewed_at === latestReport.original_photo_reviewed_at
      ) {
        return current;
      }
      return {
        ...current,
        cleanup_issue_hold: latestReport.cleanup_issue_hold,
        cleanup_state: latestReport.cleanup_state,
        content_revision: latestReport.content_revision,
        notes_other: latestReport.notes_other,
        additional_information: latestReport.additional_information,
        photo_paths: latestReport.photo_paths,
        funded_amount_cents: latestReport.funded_amount_cents,
        funding_locked_at: latestReport.funding_locked_at,
        funding_eligibility: latestReport.funding_eligibility,
        funding_hold_reason: latestReport.funding_hold_reason,
        original_photo_reviewed_at: latestReport.original_photo_reviewed_at,
      };
    });
  }, [detailsOpen, markers, selectedReport?.id]);

  const cleanupStatus = cleanupStatusPresentation(
    selectedReport,
    currentUserIsCleaner,
    currentUserIsReporter
  );

  const {
    openFundingContribution,
    beginCleanupClaim,
    acceptWaiverAndContinue,
    openCleanupNavigation,
    openCleanupSubmission,
    openCleanupReview,
    openCleanupFeedback,
    confirmCleanupRelease,
  } = useCleanupFlow({
    cleanupActionBusy,
    cleanupDiscoverable,
    cleanupEligible,
    cleanupWaiver,
    cleanupWaiverOpen,
    currentUserId,
    detailsOpen,
    getReportById,
    isMapScreenFocused,
    navigation,
    openPayoutSetupForWorkflow,
    payoutGateBusy,
    pendingPayoutWorkflowToken,
    refreshReports,
    reopenReportOnFocus,
    selectedCleanupAttempt,
    selectedReport,
    setCleanupActionBusy,
    setCleanupWaiver,
    setCleanupWaiverOpen,
    setCleanupWaiverQueued,
    setDetailsOpen,
    setPendingAction,
    setPendingPayoutWorkflowToken,
    setPendingReportCoordinate,
    setReportReopenQueued,
    setSelectedCleanupAttempt,
    setSelectedReport,
    upsertReport,
  });
  useEffect(() => {
    if (!cardCleanReportId || selectedReport?.id !== cardCleanReportId) return;
    setCardCleanReportId(null);
    beginCleanupClaim();
  }, [cardCleanReportId, selectedReport?.id]);


// =============================
// Report Form Step Content
// =============================

const revealBottomReportField = () => {
  const keyboardAnimationDelay = Platform.OS === 'ios' ? 320 : 120;
  setTimeout(() => {
    reportWizardScrollRef.current?.scrollToEnd({ animated: true });
  }, keyboardAnimationDelay);
};







  // Map View . . .
  return (
    <View style={styles.container}>
        <DiscoveryMapView
          ref={mapViewRef}
          testID="discovery-map"
          style={StyleSheet.absoluteFill}
          onMapReady={() => setMapReady(true)}
          onMapLoaded={() => {
            if (!mapSurfaceLoaded) mapReadySignal.current = 'map_loaded';
            setMapReady(true);
            setMapSurfaceLoaded(true);
          }}
          initialRegion={region}
          region={region}
          onRegionChange={pins.regionChanging}
          onTouchStart={pins.touched}
          onRegionChangeComplete={(nextRegion) => {
            pins.regionSettled(nextRegion);
            if (reportPlacementActive) {
              setPlacementCoordinate(mapCenterCoordinate(nextRegion));
            }
            if (!mapRegionsAreEquivalent(region, nextRegion)) {
              refreshReportMarkerSnapshots();
              setRegion(nextRegion);
            }
          }}
          maxZoom={14}
          // A tapped group zooms in enough to split it and spread its pins over the middle of the
          // screen, never so far that they reach its edges (lib/clusterZoom.js).
          preserveClusterPressBehavior
          onClusterPress={(cluster, leaves) => {
            const clusters = reportClusterRef.current;
            const clusterId = cluster?.properties?.cluster_id ?? cluster?.id;
            if (!clusters || clusterId == null || !leaves?.length) return;
            mapViewRef.current?.animateToRegion?.(regionForGroup({
              leaves,
              splitZoom: clusters.getClusterExpansionZoom(clusterId),
              closestZoom: 15, // one past maxZoom: every report is its own pin
              currentRegion: region,
              zoomOf: (next) => returnMapZoom(next, calculateBBox(next), 1),
            }), 300);
          }}
          // Match the 60-point pins and 96-point cluster status controls.
          radius={80}
          animationEnabled={false}
          // Keep native marker children in one tree; maxZoom reveals individual pins.
          clusteringEnabled={true}
          spiralEnabled={false}
          superClusterRef={reportClusterRef}
          renderCluster={({ id, geometry, properties, onPress }) => {
            const statusCounts = getClusterStatusCounts(id);
            // Like the website, a group shows the bug of its most useful member
            // (litter that still needs a cleanup first) next to the count.
            const clusterKind = statusCounts.available ? 'open' : statusCounts.active ? 'busy' : 'done';
            // A group is known by the reports inside it, so one that only moves while zooming
            // does not land again. Its look is in the key: a changed group is a new pin.
            const groupKey = `group:${(reportClusterRef.current?.getLeaves(id, Infinity) || []).map(leaf => String(leaf?.properties?.identifier || '').split(':').pop()).sort().join(',')}`;
            const groupCoordinate = { latitude: geometry.coordinates[1], longitude: geometry.coordinates[0] };
            const groupShown = pins.isShown(groupKey);
            // Android: the real pin is always on the map, invisible until it lands.
            const groupReal = groupShown || pinsLandInPlace;
            return (
              <PinMarker
                {...(pinsLandInPlace ? { hidden: !groupShown, drop: pins.dropFor(groupKey), dropHeight: pinHeight(clusterKind, `${properties.point_count}`) } : null)}
                key={groupReal ? `${groupKey}:${clusterKind}:${properties.point_count}:${groupCoordinate.latitude.toFixed(6)},${groupCoordinate.longitude.toFixed(6)}` : `${groupKey}:pending`}
                coordinate={{
                  latitude: geometry.coordinates[1],
                  longitude: geometry.coordinates[0],
                }}
                tracksViewChanges={Platform.OS === 'ios' ? true : tracksReportMarkers}
                anchor={{ x: 0.5, y: 1 }}
                centerOffset={groupReal ? pinCenterOffset(clusterKind, `${properties.point_count}`) : undefined}
                accessibilityLabel={`${properties.point_count} reports: ${statusCounts.available} available, ${statusCounts.active} in progress, ${statusCounts.completed} completed`}
                onPress={(event) => {
                  event?.stopPropagation?.();
                  if (reportPlacementActive) return;
                  setPreviewId(null);
                  setNearbyIds([]);
                  onPress();
                }}
              >
                {groupReal ? (
                  <MapPin kind={clusterKind} text={`${properties.point_count}`}
                    onMount={() => pins.track(groupKey, { coordinate: groupCoordinate, kind: clusterKind, text: `${properties.point_count}` })}
                    onUnmount={() => pins.untrack(groupKey)} />
                ) : (
                  <PinPlaceholder
                    onMount={() => pins.track(groupKey, { coordinate: groupCoordinate, kind: clusterKind, text: `${properties.point_count}` })}
                    onUnmount={() => pins.untrack(groupKey)} />
                )}
              </PinMarker>
            );
          }}
          onPress={(event) => {
            if (event.nativeEvent.action !== 'marker-press') {
              setPreviewId(null);
              setNearbyIds([]);
            }
          }}
          {...(locationPermissionGranted ? { showsUserLocation: true } : {})}
          onUserLocationChange={(event) => setMapUserLocation(event.nativeEvent.coordinate)}
          followsUserLocation={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          // Like the website: no business or park names competing with the report pins.
          showsPointsOfInterest={false}
          // The website's calm map: Apple's muted style on iOS, a calm Google style on Android.
          mapType={mapType === 'standard' && Platform.OS === 'ios' ? 'mutedStandard' : mapType}
          {...(mapType === 'standard' && Platform.OS === 'android' ? { customMapStyle: CALM_MAP_STYLE } : {})}
        >

        {polygonParts(searchPlace?.geometry).map(([outer, ...holes], index) => <Polygon key={`${searchPlace.id}:${index}`}
          coordinates={outer.map(([longitude, latitude]) => ({ latitude, longitude }))}
          holes={holes.map(ring => ring.map(([longitude, latitude]) => ({ latitude, longitude })))}
          strokeColor={colors.primary} accessible={false} importantForAccessibility="no" strokeWidth={1.5} fillColor="rgba(81, 70, 237, 0.035)" tappable={false} />)}
        {/* Street sweeps: their shared route in teal, and a small centipede that opens the sweep. */}
        {sweeps.map((sweep) => {
          const line = toLatLng(sweep.route);
          return line.length > 1 ? <Polyline key={`sweep-line:${sweep.id}`} coordinates={line} strokeColor={colors.sweepLine} strokeWidth={4} lineCap="round" tappable onPress={() => navigation.getParent()?.navigate('SweepDetail', { sweepId: sweep.id })} /> : null;
        })}
        {sweeps.map((sweep) => (
          <Marker key={`sweep:${sweep.id}`} cluster={false} coordinate={{ latitude: sweep.latitude, longitude: sweep.longitude }}
            tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }} zIndex={1}
            accessibilityLabel={`${sweep.name} swept ${sweep.street}`}
            onPress={(event) => { event?.stopPropagation?.(); navigation.getParent()?.navigate('SweepDetail', { sweepId: sweep.id }); }}>
            <View style={styles.sweepPin}><Image source={SWEEP_BUG} style={styles.sweepPinBug} /></View>
          </Marker>
        ))}
        {/* Each sweep's photos and cleaned reports as small dots on its route; they open the sweep too. */}
        {sweeps.flatMap((sweep) => parseSweepNodes(sweep.nodes).filter((node) => node.kind !== 'bag').map((node, index) => (
          <Marker key={`sweep-node:${sweep.id}:${index}`} cluster={false} coordinate={{ latitude: node.lat, longitude: node.lng }}
            tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }} zIndex={1}
            onPress={(event) => { event?.stopPropagation?.(); navigation.getParent()?.navigate('SweepDetail', { sweepId: sweep.id }); }}>
            <View style={node.kind === 'report' ? styles.sweepReportDot : styles.sweepPhotoDot} />
          </Marker>
        )))}
        {markers.map((marker) => {
          const tone = reportMarkerPresentation(marker.report);
          const fundingLabel = formatMapFundingLabel(marker.report?.funded_amount_cents);
          const kind = pinKind(marker.report?.cleanup_state);
          // Website pins: the bug alone, plus the amount only when there is money.
          const text = kind === 'open' && marker.report?.funded_amount_cents > 0 ? fundingLabel : null;
          const shown = pins.isShown(marker.id);
          // Android: the real pin is always on the map, invisible until it lands.
          const real = shown || pinsLandInPlace;
          const info = { coordinate: marker.coordinate, kind, text };
          return (
            <PinMarker
              {...(pinsLandInPlace ? { hidden: !shown || selectedCovered === marker.id, drop: pins.dropFor(marker.id), dropHeight: pinHeight(kind, text) } : null)}
              // Never update a pin on the map (iPhone draws it in the wrong place): anything that
              // changes how it looks is in the key, so a change puts a new pin in its place.
              // Selecting a pin never touches it: the selected look is a second pin laid on top.
              key={real ? `${marker.id}:${kind}:${text ?? ''}` : `${marker.id}:pending`}
              coordinate={marker.coordinate}
              identifier={`report:${tone.key}:${marker.id}`}
              tracksViewChanges={Platform.OS === 'ios' ? true : tracksReportMarkers}
              anchor={{ x: 0.5, y: 1 }}
              centerOffset={real ? pinCenterOffset(kind, text) : undefined}
              accessibilityLabel={`${tone.accessibilityLabel}${tone.key === 'available' ? `, ${fundingLabel}` : ''}: ${marker.report?.title || 'Litter report'}`}
              onPress={(event) => {
                event?.stopPropagation?.();
                if (reportPlacementActive) return;
                chooseMapReport(marker.report);
              }}
            >
              {real ? (
                <MapPin kind={kind} text={text}
                  onMount={() => pins.track(marker.id, info)} onUnmount={() => pins.untrack(marker.id)} />
              ) : (
                <PinPlaceholder onMount={() => pins.track(marker.id, info)} onUnmount={() => pins.untrack(marker.id)} />
              )}
            </PinMarker>
          );
        })}

        {/* The selected pin, laid over its pin on the map. Swapping the pin itself for a selected
            one left a frame or two with no pin at all (a blink) while the map drew the new one;
            with the plain pin left in place underneath, there is always a pin showing. */}
        {(() => {
          const marker = previewId ? markers.find(item => item.id === previewId) : null;
          if (!marker || !pins.isOnMap(marker.id)) return null;
          const kind = pinKind(marker.report?.cleanup_state);
          const text = kind === 'open' && marker.report?.funded_amount_cents > 0 ? formatMapFundingLabel(marker.report?.funded_amount_cents) : null;
          return (
            <PinMarker
              key={`selected:${marker.id}:${kind}:${text ?? ''}`}
              cluster={false}
              zIndex={1000}
              coordinate={marker.coordinate}
              tracksViewChanges={Platform.OS === 'ios' ? true : tracksReportMarkers}
              anchor={{ x: 0.5, y: 1 }}
              centerOffset={pinCenterOffset(kind, text)}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              onPress={(event) => { event?.stopPropagation?.(); }}
            >
              <MapPin kind={kind} text={text} selected />
            </PinMarker>
          );
        })()}

      </DiscoveryMapView>

      {/* Pins and groups land here, above the map, then a new real pin appears underneath. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {pins.ghosts.map((pin) => (
          <PinLanding key={pin.key} x={pin.x} y={pin.y} kind={pin.kind} text={pin.text} order={pin.order} posted={pin.posted} handover={pin.handover} onDone={() => pins.ghostDone(pin.key)} />
        ))}
      </View>

      {showInitialMapLoading ? (
        <View style={styles.initialMapLoading} pointerEvents="auto">
          <BrandedLoadingState logoOnly />
        </View>
      ) : null}

      {!showInitialMapLoading ? (
        <View
          style={[styles.floatingMapHeaderArea, { top: insets.top + 10 }]}
          pointerEvents="box-none"
          accessible={false}
        >
          {!reportPlacementActive ? <View onLayout={(event) => setMapSearchHeight(event.nativeEvent.layout.height)}><ReportFilters map /></View> : null}
          {reportsError && !reportPlacementActive ? <TouchableOpacity
            accessibilityRole="button" onPress={() => refreshReports({ showRefresh: true })}
            style={{ backgroundColor: colors.white, borderRadius: 14, padding: 12, marginTop: 8 }}>
            <Text style={{ color: colors.ink, fontWeight: '600' }}>Reports couldn’t refresh. Tap to try again.</Text>
          </TouchableOpacity> : null}
          {/* The legend keeps its place: Re-center sits beside it on the right, never above it. */}
          {!reportPlacementActive && !(previewReport && compactMapPreview) ? <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <View pointerEvents="none" style={{ flexShrink: 1 }}><MapKey counts={mapKeyCounts(markers, region, sweeps)} /></View>
            {searchPlace && !mapRegionsAreEquivalent(region, searchPlace.region) ? <TouchableOpacity onPress={() => { setPreviewId(null); commitMapRegion(searchPlace.region); }} accessibilityRole="button" accessibilityLabel="Re-center selected search area" style={{ marginTop: 8, marginRight: 16, backgroundColor: colors.white, borderRadius: 18, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.primaryDark, fontWeight: '600' }}>Re-center</Text></TouchableOpacity> : null}
          </View> : null}

          <Animated.View
            pointerEvents="none"
            style={[
              styles.floatingMapHeaderCard,
              styles.floatingMapInstructionCard,
              {
                opacity: reportControlTransition.interpolate({
                  inputRange: [0.54, 1],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                }),
                transform: [
                  {
                    translateY: reportControlTransition.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-4, 0],
                    }),
                  },
                  {
                    scale: reportControlTransition.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Text style={styles.floatingMapInstructionTitle}>Where is the litter?</Text>
          </Animated.View>
        </View>
      ) : null}

      <MapControls
        cancelReportLocationPicker={cancelReportLocationPicker}
        centerOnUser={centerOnUser}
        clearSearchPlace={clearSearchPlace}
        confirmReportLocation={confirmReportLocation}
        detailsOpen={detailsOpen}
        fontScale={fontScale}
        formOpen={formOpen}
        isCentering={isCentering}
        isCheckingReportLocation={isCheckingReportLocation}
        isLocatingReportLocation={isLocatingReportLocation}
        isSaving={isSaving}
        mapControlsBottom={mapControlsBottom}
        mapType={mapType}
        openReportLocationPicker={openReportLocationPicker}
        openSweep={() => navigation.getParent()?.navigate('Sweep')}
        sweepActive={sweepActive}
        previewControlsHidden={previewControlsHidden}
        reportControlTransition={reportControlTransition}
        reportControlWidth={reportControlWidth}
        reportPlacementActive={reportPlacementActive}
        showInitialMapLoading={showInitialMapLoading}
        toggleMapType={toggleMapType}
      />

{!reportPlacementActive && !detailsOpen && !showInitialMapLoading ? <MapReportPreview
        report={previewReport} nearby={nearbyReports} bottom={mapControlsBottom}
        minimumTop={compactMapPreview ? selectedPinPointY(screenHeight, insets.top, mapSearchHeight) + 12 : 0}
        insetBottom={insets.bottom} insetTop={insets.top} getPhotoUrl={getReportPhotoUrl}
        isFavorite={favoriteIds.includes(previewReport?.id)} onFavorite={toggleFavorite} favoritesReady={favoritesReady}
        distance={reportDistanceMiles(mapUserLocation, previewReport)}
        onClose={() => setPreviewId(null)} onCloseNearby={() => setNearbyIds([])}
        onChoose={chooseMapReport} onDetails={openReportDetails}
        canFund={fundingEnabled && isCleanupAvailable(previewReport) && previewReport?.renewal_status === 'active' && previewReport?.funding_eligibility === 'eligible'}
        canShare={isReportShareable(previewReport)}
        onShare={shareMapReport}
        onFund={(report) => { setSelectedReport(report); openFundingContribution({ reportId: report.id }); }}
        canClean={isCleanupAvailable(previewReport)} cleanBusy={cleanupActionBusy}
        onClean={(report) => { setSelectedCleanupAttempt(null); setSelectedReport(report); setCardCleanReportId(report.id); }}
      /> : null}

      <FirstRunTour
        visible={tourVisible}
        replay={tourReplay}
        reportButton={{ right: 16, bottom: mapControlsBottom, width: reportControlWidth, height: BOTTOM_NAV_METRICS.mapControlSize }}
        onDone={() => { setTourReplay(false); if (firstRunStage) setFirstRunStage(null); }}
      />

{/* Multi-step Report Form */}
<ReportLocationRecovery
  reason={locationRecovery?.context === 'placement' ? locationRecovery.reason : null}
  onDismiss={() => setLocationRecovery(null)}
  onRetry={() => { setLocationRecovery(null); void confirmReportLocation(); }}
/>
<ReportWizardModal
  locationRecovery={locationRecovery?.context === 'submission' ? locationRecovery.reason : null}
  dismissLocationRecovery={() => setLocationRecovery(null)}
  retryLocationRecovery={() => { setLocationRecovery(null); void submitReport(); }}
  beginReportAtCoordinate={beginReportAtCoordinate}
  canAdvanceFromStep={canAdvanceFromStep}
  cancelDraft={cancelDraft}
  changeDraftLocation={siteReportSource ? undefined : changeDraftLocation}
  siteReport={Boolean(siteReportSource)}
  currentUserId={currentUserId}
  draftCoord={draftCoord}
  draftSaveError={draftSaveError}
  form={form}
  formOpen={formOpen}
  fundingEnabled={fundingEnabled}
  goToNextReportStep={goToNextReportStep}
  goToPreviousReportStep={goToPreviousReportStep}
  hasAttachedReportPhoto={hasAttachedReportPhoto}
  hasStartingFundingChoice={hasStartingFundingChoice}
  isEditing={isEditing}
  isPreparingPhotos={isPreparingPhotos}
  isSaving={isSaving}
  isTransitioning={isTransitioning}
  jumpToReportStep={jumpToReportStep}
  photoPreparationStatus={photoPreparationStatus}
  pickImage={pickImage}
  removePhoto={removePhoto}
  reportKeyboardHeight={reportKeyboardHeight}
  reportKeyboardVisible={reportKeyboardVisible}
  reportPhotoUrls={reportPhotoUrls}
  reportStep={reportStep}
  reportStepPanResponder={reportStepPanResponder}
  reportWizardScrollRef={reportWizardScrollRef}
  returnToReview={returnToReview}
  revealBottomReportField={revealBottomReportField}
  saveStage={saveStage}
  selectedReport={selectedReport}
  setForm={setForm}
  showPhotoPreparation={showPhotoPreparation}
  startingContributionCents={startingContributionCents}
  stepOpacity={stepOpacity}
  stepTranslateX={stepTranslateX}
  submitReport={submitReport}
  photoReviewAccepted={photoReviewAccepted}
  setPhotoReviewAccepted={setPhotoReviewAccepted}
  wantsStartingFunding={wantsStartingFunding}
/>

{/* ============================= */}
{/* Redesigned Report Detail View */}
{/* ============================= */}

<ReportDetailsSheet state={{ detailsOpen, reportShareSheetOpen, reportShareBusyAction, selectedReport, insets, region, reportDetailsPreparing, selectedReportHasUtilityActions, completedCleanupImpact, completedCleanupImpactLoading, completedCleanupImpactError, reportHeroWidth, currentUserId, reportPhotoUrls, photosLoading, geminiReviewEnabled, userOwnsSelectedReport, reportFundingFeedback, cleanupDiscoverable, cleanupStatus, currentUserIsCleaner, selectedCleanupAttempt, cleanupAttemptLoading, cleanupActionBusy, canEditOrDeleteSelectedReport, selectedReportCanOpenFunding, payoutGateBusy, selectedReportIsShareable, isFavorite: favoriteIds.includes(selectedReport?.id), favoritesReady, blockedIds }}
  actions={{ openLitterTag, setReportShareSheetOpen, closeReportDetails, setDetailsOpen, setSelectedReport, setPreviewId, navigation, commitMapRegion, setCompletedCleanupImpact, setCompletedCleanupImpactError, setCompletedCleanupImpactLoading, setCompletedCleanupImpactReloadKey, openCleanupNavigation, openCleanupSubmission, confirmCleanupRelease, openCleanupFeedback, openCleanupReview, beginCleanupClaim, openFundingContribution, removeReport, setForm, setEditingReportId, setIsEditing, setDraftCoord, resetReportWizard, setFormOpen, shareSelectedReport, shareSelectedReportLink, shareSelectedReportToInstagram, editReportPhotos, toggleFavorite, beginSiteReport, openSiteReport }} />

<CleanupWaiverModal
  visible={cleanupWaiverOpen}
  waiver={cleanupWaiver}
  report={selectedReport}
  accepting={cleanupActionBusy}
  onAccept={acceptWaiverAndContinue}
  onClose={() => {
    if (cleanupActionBusy) return;
    setCleanupWaiverOpen(false);
    setReportReopenQueued(true);
  }}
/>

    </View>
  );
}
