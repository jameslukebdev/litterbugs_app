import { reportStatePresentation } from './lib/reportState';
import ReportCardDetails from './components/ReportCardDetails';
import ReportCardMenu from './components/ReportCardMenu';
import ReportPreviewHero from './components/ReportPreviewHero';
import { PhotoBatchGroup, PhotoBatchProvider, usePhotoBatch } from './components/PhotoBatch';
import { isReportShareable, shareReportWithSystemSheet } from './lib/reportSharing';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import {
  FlatList,
  Alert,
  Platform,
  Share,
  StyleSheet,
  View,
} from 'react-native';

import { getDistanceMiles, useReports } from './lib/reports';
import LoadingBee from './components/LoadingBee';
import { EmptyState, PullRefresh } from './components/ui';
import { colors } from './lib/theme';

export function ReportListItem({ report, origin, onPress, selected = false }) {
  const distance = getDistanceMiles(origin, report);
  const { favoriteIds, toggleFavorite, favoritesReady, hiddenIds, toggleHidden, getReportPhotoUrl } = useReports();
  const isFavorite = favoriteIds.includes(report.id);
  const tone = reportStatePresentation(report).tone;
  const completed = tone === 'done';
  const available = tone === 'open';
  const actions = [
    // Existing hidden reports can still be restored; new reports can no longer be hidden.
    ...(favoritesReady && hiddenIds.includes(report.id) ? [{ text: 'Restore report', icon: 'eye-outline', onPress: () => toggleHidden(report.id) }] : []),
    ...(isReportShareable(report) ? [{ text: 'Share report', icon: 'share-outline', onPress: async () => {
      try { await shareReportWithSystemSheet({ report, platform: Platform.OS, share: Share.share }); }
      catch { Alert.alert('Sharing unavailable', 'We couldn’t open the share menu. Please try again.'); }
    } }] : []),
    ...(favoritesReady ? [{ text: isFavorite ? 'Remove favorite' : 'Add to favorites', icon: isFavorite ? 'heart' : 'heart-outline', onPress: () => toggleFavorite(report.id) }] : []),
  ];

  return (
    <View style={[styles.rowShadow, available && styles.availableShadow, completed && styles.completedShadow, completed && selected && styles.completedSelectedShadow]}>
      <View
        style={[
          styles.row,
          available && styles.availableRow,
          completed && styles.completedRow,
          selected && styles.selectedRow,
          selected && available && styles.availableSelectedRow,
          selected && completed && styles.completedSelectedRow,
        ]}
      >
        <ReportPreviewHero
          report={report}
          getPhotoUrl={getReportPhotoUrl}
          onPress={onPress}
          isFavorite={isFavorite}
          onFavorite={toggleFavorite}
          favoritesReady={favoritesReady}
        />

        <ReportCardDetails preview report={report} distance={distance} onPress={onPress} selected={selected} options={<ReportCardMenu actions={actions} />} />
      </View>
    </View>
  );
}

export default function ReportList({
  reports,
  selectedId,
  origin,
  onReportPress,
  contentContainerStyle,
  emptyAction,
  emptyTitle = 'No reports nearby',
  emptyMessage = 'No active reports are visible in this area.',
  refreshing = false,
  initialLoading = false,
  onRefresh,
  scrollEnabled = true,
  style,
}) {
  const listRef = useRef(null);
  // Tapping the current tab again returns the list to the top.
  useScrollToTop(listRef);
  const lastSelected = useRef(null);
  useEffect(() => {
    if (!selectedId) { lastSelected.current = null; return; }
    const index = (reports || []).findIndex(report => report.id === selectedId);
    if (index < 0 || lastSelected.current === selectedId) return;
    lastSelected.current = selectedId;
    listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.3 });
  }, [selectedId, reports]);
  const data = useMemo(() => reports ?? [], [reports]);
  // The cards on screen show their photos together; cards below the fold never hold them back.
  const photoBatch = usePhotoBatch();
  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    photoBatch.setVisibleGroups(viewableItems.map(({ item }) => item?.id));
  }, [photoBatch]);

  return (
    <PhotoBatchProvider batch={photoBatch}>
    <FlatList
      ref={listRef}
      extraData={selectedId}
      onScrollToIndexFailed={({ averageItemLength, index }) => {
        listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
      }}
      data={data}
      keyExtractor={(report) => String(report.id)}
      renderItem={({ item }) => (
        <PhotoBatchGroup id={item.id}>
          <ReportListItem report={item} origin={origin} onPress={onReportPress} selected={item.id === selectedId} />
        </PhotoBatchGroup>
      )}
      onViewableItemsChanged={onViewableItemsChanged}
      ListEmptyComponent={initialLoading ? (
        <LoadingBee label="Loading nearby reports" message="Finding cleanups around you…" />
      ) : (
        <EmptyState bug="ladybug" title={emptyTitle} text={emptyMessage} action={emptyAction} style={styles.emptyState} />
      )}
      contentContainerStyle={[
        data.length === 0 && styles.emptyContent,
        contentContainerStyle,
      ]}
      style={style}
      refreshControl={onRefresh ? <PullRefresh refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      scrollEnabled={scrollEnabled}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    />
    </PhotoBatchProvider>
  );
}

const styles = StyleSheet.create({
  // Website card: white, thin lilac line and a soft 3-point drop edge.
  rowShadow: {
    marginVertical: 9,
    marginHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    shadowColor: colors.edge,
    shadowOpacity: 1,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  row: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.white,
  },
  availableRow: { borderColor: colors.availableCardEdge },
  availableShadow: { shadowColor: colors.availableCardShadow },
  availableSelectedRow: { borderColor: colors.availableSelectedEdge },
  completedRow: { borderColor: colors.doneCardEdge },
  completedShadow: { shadowColor: colors.doneBorder },
  completedSelectedRow: { borderColor: colors.doneSelectedEdge },
  completedSelectedShadow: { shadowColor: colors.doneSelectedEdge },
  selectedRow: { borderColor: colors.primary },
  emptyContent: {
    flexGrow: 1,
  },
  emptyState: { flex: 1, minHeight: 250 },
});
