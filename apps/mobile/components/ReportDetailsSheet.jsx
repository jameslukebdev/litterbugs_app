import LitterTagLink from './LitterTagLink';
import { CleanupSizePanel } from './CleanupSize';
import { useEffect, useState } from 'react';
import PrivateView from './PrivateView';
import ContributionSupporters from './ContributionSupporters';
import ReportIssueActions from './ReportIssueActions';
import { canEditReportContent } from '../lib/cleanupIssues';
import ReportSiteActivity from './ReportSiteActivity';
import { Modal, View, Text, TouchableOpacity, ActivityIndicator, ScrollView, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import CompletedCleanupStory from '../CompletedCleanupStory';
import LeaveTipButton from './LeaveTipButton';
import ReportPhotoGallery from './ReportPhotoGallery';
import { FlowDoneHost, showFlowDone } from './FlowDone';
import HopOnTrue from './HopOnTrue';
import FundAmount, { rememberFundBefore } from './FundAmount';
import BrandBug from './BrandBug';
import LoadingBee from './LoadingBee';
import SlideUp from './SlideUp';
import CrashGuard from './CrashGuard';
import CompactRankBadge from '../CompactRankBadge';
import ProfileAvatar from '../ProfileAvatar';
import { reportStatePresentation } from '../lib/reportState';
import ReportShareSheet from '../ReportShareSheet';
import { LoadingButtonContent } from '../BrandedLoadingState';
import { formatUsd } from '../lib/funding';
import { withdrawOwnReport, reportWithdrawalErrorMessage } from '../lib/reportWithdrawal';
import styles from '../styles/MapScreen.styles';
import { hapticTap } from '../lib/haptics';
import { colors } from '../lib/theme';
const formatShortDate = value => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// The map owns report operations; this component owns the detail presentation.
// If the sheet ever fails to render, the guard drops it (closing the modal) and the
// person stays on the map instead of the app closing. On iOS the sheet keeps
// rendering while it fades out, so errors during that frame are silent.
export default function ReportDetailsSheet(props) {
  const { detailsOpen, selectedReport } = props.state ?? {};
  const onCatch = () => {
    if (!detailsOpen) return;
    props.actions?.closeReportDetails?.();
    Alert.alert('This report couldn’t open', 'Please try again in a moment.');
  };
  return (
    <CrashGuard name="report_details" resetKey={`${detailsOpen ? 'open' : 'closed'}:${selectedReport?.id ?? ''}`} onCatch={onCatch}>
      <ReportDetailsSheetContent {...props} />
    </CrashGuard>
  );
}

function ReportDetailsSheetContent({ state, actions }) {
  const { detailsOpen, reportShareSheetOpen, reportShareBusyAction, selectedReport, insets, reportDetailsPreparing, selectedReportHasUtilityActions, completedCleanupImpact, completedCleanupImpactLoading, completedCleanupImpactError, reportHeroWidth, currentUserId, reportPhotoUrls, photosLoading, geminiReviewEnabled, userOwnsSelectedReport, reportFundingFeedback, cleanupDiscoverable, cleanupStatus, currentUserIsCleaner, selectedCleanupAttempt, cleanupAttemptLoading, cleanupActionBusy, canEditOrDeleteSelectedReport, selectedReportCanOpenFunding, payoutGateBusy, selectedReportIsShareable, isFavorite, favoritesReady, blockedIds } = state;
  const { setReportShareSheetOpen, closeReportDetails, setDetailsOpen, setSelectedReport, navigation, setCompletedCleanupImpact, setCompletedCleanupImpactError, setCompletedCleanupImpactLoading, setCompletedCleanupImpactReloadKey, openCleanupNavigation, openCleanupSubmission, confirmCleanupRelease, openCleanupFeedback, openCleanupReview, beginCleanupClaim, openFundingContribution, removeReport, setForm, setEditingReportId, setIsEditing, setDraftCoord, resetReportWizard, setFormOpen, shareSelectedReport, shareSelectedReportLink, shareSelectedReportToInstagram, editReportPhotos, toggleFavorite, beginSiteReport, openSiteReport } = actions;
  const openIssue = params => { setDetailsOpen(false); navigation.getParent()?.navigate('CleanupIssue', params); };
  const openContentEdit = () => { setDetailsOpen(false); navigation.getParent()?.navigate('ReportContentEdit', { reportId: selectedReport.id }); };
  const contentEditable = canEditReportContent(selectedReport, currentUserId);
  const issueHeld = Boolean(selectedReport?.cleanup_issue_hold || selectedCleanupAttempt?.issue_paused_at);
  const editSelectedReport = () => editReportPhotos(selectedReport);
  const displayedReport = selectedReport?.cleanup_state === 'completed' && completedCleanupImpact?.beforePhotoPaths
    ? { ...selectedReport, photo_paths: completedCleanupImpact.beforePhotoPaths } : selectedReport;
  const displayedPhotoUrls = completedCleanupImpact?.beforePhotoUrls || reportPhotoUrls;
  const confirmDeleteReport = () => {

              Alert.alert(
                'Delete report?',
                'This removes the report from the map and report lists. It cannot be undone.',
                [
                  {
                    text: 'Cancel',
                    style: 'cancel',
                  },
                  {
                    text: 'Delete',
                    style: 'destructive',

                    onPress: async () => {

                      try {
                        await withdrawOwnReport(selectedReport.id);
                        removeReport(selectedReport.id);
                        setDetailsOpen(false);
                        setSelectedReport(null);
                        showFlowDone({ bug: 'dragonfly', title: 'Report deleted', text: 'It’s off the map and report lists.' });
                      } catch (error) {
                        Alert.alert(
                          'Couldn’t delete report',
                          reportWithdrawalErrorMessage(error)
                        );
                      }
                    },
                  },
                ]
              );
  };
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);
  // Active Android reports start the photo at 72dp; inset its controls by 12dp.
  const reportControlsTop = Platform.OS === 'android' && selectedReport?.cleanup_state !== 'completed'
    ? Math.max(insets.top + 20, 84)
    : insets.top + 20;
  useEffect(() => { setOwnerMenuOpen(false); }, [detailsOpen, selectedReport?.id]);
  const showOwnerActions = () => {
    if (!canEditOrDeleteSelectedReport || selectedReport?.funding_locked_at) return;
    setOwnerMenuOpen(value => !value);
  };
  const [feedbackExpanded, setFeedbackExpanded] = useState(false);
  // Bumped on press so the bee buzzes and the butterfly flaps, as on the website.
  const [fundTaps, setFundTaps] = useState(0);
  const [cleanTaps, setCleanTaps] = useState(0);
  useEffect(() => { setFeedbackExpanded(false); }, [detailsOpen, selectedReport?.id, reportFundingFeedback?.user_summary, selectedReport?.funding_eligibility]);
  const [showClaimSpinner, setShowClaimSpinner] = useState(false);
  useEffect(() => {
    if (!cleanupActionBusy || !detailsOpen) {
      setShowClaimSpinner(false);
      return;
    }
    const timer = setTimeout(() => setShowClaimSpinner(true), 400);
    return () => clearTimeout(timer);
  }, [cleanupActionBusy, detailsOpen]);
  // The cleanup status card. For the member doing the cleanup it is the next step,
  // so it sits right under the title; for everyone else it stays lower down.
  const cleanupCard = !issueHeld && cleanupStatus && selectedReport?.cleanup_state !== 'completed' ? (
            <View
              style={[
                styles.cleanupProgressCard,
                cleanupStatus.tone === 'completed' && styles.cleanupCompleteStatusCard,
              ]}
            >
              <View style={styles.cleanupProgressHeader}>
                <View
                  style={[
                    styles.cleanupProgressIcon,
                    cleanupStatus.tone === 'completed' && styles.cleanupCompleteStatusIcon,
                  ]}
                >
                  {selectedReport?.cleanup_state === 'claimed' ? <BrandBug kind="cocoon" size={34} /> : (
                    <Ionicons
                      name={cleanupStatus.icon}
                      size={24}
                      color={cleanupStatus.tone === 'completed' ? colors.primary : colors.yellow}
                    />
                  )}
                </View>
                <View style={styles.cleanupProgressCopy}>
                  <Text
                    style={[
                      styles.cleanupProgressTitle,
                      cleanupStatus.tone === 'completed' && styles.cleanupCompleteStatusTitle,
                    ]}
                  >
                    {selectedReport?.cleanup_state === 'claimed' && currentUserIsCleaner ? 'You’re cleaning this one' : cleanupStatus.title}
                  </Text>
                  <Text
                    style={[
                      styles.cleanupProgressText,
                      cleanupStatus.tone === 'completed' && styles.cleanupCompleteStatusText,
                    ]}
                  >
                    {selectedReport?.cleanup_state === 'claimed'
                      && currentUserIsCleaner
                      && selectedCleanupAttempt?.claim_expires_at
                      ? `Clean it and send your after photos by ${new Date(selectedCleanupAttempt.claim_expires_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`
                      : cleanupStatus.description}
                  </Text>
                </View>
              </View>

              {selectedReport?.cleanup_state === 'claimed' && cleanupAttemptLoading ? (
                <View style={styles.cleanupProgressLoading}>
                  <ActivityIndicator color={colors.yellow} />
                  <Text style={styles.cleanupProgressLoadingText}>Checking cleanup details…</Text>
                </View>
              ) : cleanupStatus.showClaimActions ? (
                <View style={styles.cleanupActionStack}>
                  {/* One clear next step first; directions second; giving up is a quiet link. */}
                  <TouchableOpacity
                    style={[styles.cleanupActionButton, styles.cleanupNavigateButton]}
                    onPress={openCleanupSubmission}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="I cleaned it, add after photos"
                  >
                    <Ionicons name="camera-outline" size={20} color={colors.white} />
                    <Text style={styles.cleanupPrimaryActionText}>I cleaned it – add after photos</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.cleanupActionButton, styles.cleanupCompleteButton]}
                    onPress={openCleanupNavigation}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Get directions to this cleanup"
                  >
                    <Ionicons name="navigate-outline" size={20} color={colors.primary} />
                    <Text style={styles.cleanupSecondaryActionText}>Get directions</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.cleanupGiveUpLink}
                    onPress={confirmCleanupRelease}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Can’t do it? Give this cleanup back"
                  >
                    {cleanupActionBusy ? (
                      <LoadingButtonContent label="Giving it back…" color={colors.red} />
                    ) : (
                      <Text style={styles.cleanupGiveUpText}>Can’t do it? <Text style={styles.cleanupGiveUpAction}>Give this cleanup back</Text></Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : cleanupStatus.showSubmissionAction ? (
                <View style={styles.cleanupActionStack}>
                  <TouchableOpacity
                    style={[styles.cleanupActionButton, styles.cleanupFeedbackButton]}
                    onPress={openCleanupFeedback}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Review Cleanup Feedback"
                  >
                    <Ionicons name="document-text-outline" size={20} color={colors.yellow} />
                    <Text style={styles.cleanupFeedbackActionText}>Review Feedback</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cleanupActionButton, styles.cleanupCompleteButton]}
                    onPress={openCleanupSubmission}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Update Submission"
                  >
                    <Ionicons name="camera-outline" size={20} color={colors.primary} />
                    <Text style={styles.cleanupSecondaryActionText}>Update Submission</Text>
                  </TouchableOpacity>
                </View>
              ) : cleanupStatus.showReviewAction ? (
                <View style={styles.cleanupActionStack}>
                  <TouchableOpacity
                    style={[styles.cleanupActionButton, styles.cleanupCompleteButton]}
                    onPress={openCleanupReview}
                    disabled={cleanupActionBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Review Cleanup"
                  >
                    <Ionicons name="images-outline" size={20} color={colors.primary} />
                    <Text style={styles.cleanupSecondaryActionText}>Review Cleanup</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
  ) : null;
  const cleanupCardFirst = selectedReport?.cleanup_state === 'claimed' && currentUserIsCleaner;

  return (<Modal
  visible={detailsOpen}
  animationType="fade"
  transparent
  onRequestClose={() => {
    if (ownerMenuOpen) { setOwnerMenuOpen(false); return; }
    if (reportShareSheetOpen && !reportShareBusyAction) {
      setReportShareSheetOpen(false);
      return;
    }
    if (!reportShareBusyAction) closeReportDetails();
  }}
>
  <View style={styles.modalBackdrop}>
    <SlideUp open={Boolean(detailsOpen)} style={styles.reportSheet} distance={80}>
      {/* This sheet covers the app's banner host, so it carries its own. */}
      <FlowDoneHost />

      {/* A solid bar behind the top buttons, so the report scrolls under it instead of through them. */}
      <View pointerEvents="none" style={[styles.reportTopBar, { height: reportControlsTop + 62 }]} />
      {/* Back to map on the left; large favorite and share controls on the right. */}
      <TouchableOpacity onPress={closeReportDetails} accessibilityRole="button" accessibilityLabel="Back to map" style={[styles.reportBackControl, { top: reportControlsTop }]}>
        <Ionicons name="chevron-back" size={20} color={colors.ink} />
        <Text style={styles.reportBackText} numberOfLines={1}>Back to map</Text>
      </TouchableOpacity>
      {selectedReportIsShareable ? (
        <TouchableOpacity
          onPress={() => setReportShareSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={selectedReport?.cleanup_state === 'completed' ? 'Share completed cleanup' : 'Share litter report'}
          style={[styles.reportPhotoControl, styles.reportPhotoShareControl, { top: reportControlsTop }]}
        >
          <Ionicons name="share-social-outline" size={32} color={colors.ink} />
        </TouchableOpacity>
      ) : null}

      {favoritesReady && selectedReport?.id ? (
        <TouchableOpacity
          onPress={() => { hapticTap(); toggleFavorite(selectedReport.id); }}
          accessibilityRole="button"
          accessibilityLabel={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          accessibilityState={{ selected: Boolean(isFavorite) }}
          style={[styles.reportPhotoControl, styles.reportPhotoFavoriteControl, { top: reportControlsTop }, !selectedReportIsShareable && styles.reportPhotoShareControl]}
        >
          <HopOnTrue active={Boolean(isFavorite)}><Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={32} color={isFavorite ? colors.severityHigh : colors.ink} /></HopOnTrue>
        </TouchableOpacity>
      ) : null}

      {reportDetailsPreparing && !selectedReport ? (
        <View
          style={styles.reportDetailsLoadingOverlay}
          accessibilityRole="progressbar"
          accessibilityLabel="Loading report"
          accessibilityLiveRegion="polite"
        >
          <TouchableOpacity
            style={[styles.reportDetailsLoadingClose, { top: insets.top + 12 }]}
            onPress={closeReportDetails}
            accessibilityRole="button"
            accessibilityLabel="Close report"
          >
            <Ionicons name="close-outline" size={24} color={colors.ink} />
          </TouchableOpacity>
          <LoadingBee label="Loading report" message={selectedReport?.cleanup_state === 'completed' ? 'Loading completed report…' : 'Loading report…'} />
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1, minHeight: 0 }}
        showsVerticalScrollIndicator={false}
        bounces
        contentContainerStyle={[
          styles.reportPostScrollContent,
          selectedReportHasUtilityActions && styles.reportPostScrollContentWithActions,
        ]}
      >
        {selectedReport?.cleanup_state === 'completed' && completedCleanupImpactLoading && !completedCleanupImpact ? (
          <LoadingBee label="Loading cleanup" message="Loading cleanup…" />
        ) : <>

        {/* ============================= */}
        {/* Report Header                 */}
        {/* ============================= */}

        {/* Website report sheet header (apps/web components/report-detail.tsx): title, then the
            state's bug and words, the bee's fund line, and the report dates and cleanup size. */}
        {(() => {
          const state = reportStatePresentation(selectedReport);
          const closed = Boolean(selectedReport?.cancelled_at || selectedReport?.expired_at);
          const cleanupState = selectedReport?.cleanup_state;
          const statusText = closed ? 'Report closed'
            : selectedReport?.cleanup_issue_hold ? 'Update requested'
            : cleanupState === 'claimed' ? 'Cleanup in progress'
            : cleanupState === 'completion_submitted' ? 'Cleanup photos under review'
            : cleanupState === 'changes_requested' ? 'Cleaner is updating photos'
            : cleanupState === 'completed' ? 'Cleanup complete'
            : 'Available to clean';
          const funded = Number(selectedReport?.funded_amount_cents) > 0;
          return (
            <View style={[styles.reportPostHeader, styles.websiteReportHeader, cleanupState === 'completed' && { borderBottomWidth: 0, paddingBottom: 10 }]}>
              <Text style={[styles.reportPostTitle, styles.websiteReportTitle]} accessibilityRole="header">{selectedReport?.title || 'Litter Report'}</Text>
              <View style={[styles.websiteReportState, !closed && cleanupState === 'completed' && styles.cleanedUpPill]}>
                {!closed && state.bug ? <BrandBug kind={state.bug} size={18} /> : null}
                <Text style={[styles.websiteReportStateText, { color: closed ? colors.muted : state.ink }]}>{statusText}</Text>
              </View>
              {!closed && cleanupState !== 'completed' && funded ? (
                <FundAmount reportId={selectedReport.id} cents={Number(selectedReport.funded_amount_cents)} rowStyle={styles.websiteReportState} textStyle={[styles.websiteReportStateText, { color: colors.yellow }]} />
              ) : null}
              {!issueHeld && cleanupCardFirst && selectedCleanupAttempt?.claim_expires_at ? (
                <Text style={styles.cleanerDeadline}>You’re cleaning this one. Send your after photos by {new Date(selectedCleanupAttempt.claim_expires_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.</Text>
              ) : null}
              <View style={styles.websiteReportMeta}>
                {selectedReport?.created_at ? <Text style={styles.websiteReportFacts}>Reported {formatShortDate(selectedReport.created_at)}</Text> : null}
                {!closed && cleanupState === 'available' && selectedReport?.expires_at ? <Text style={styles.websiteReportFacts}>Open until {formatShortDate(selectedReport.expires_at)}</Text> : null}
              </View>
              {!closed && cleanupState !== 'completed' && !(cleanupState === 'available' && Date.parse(selectedReport.expires_at) <= Date.now()) && <CleanupSizePanel report={selectedReport} />}
            </View>
          );
        })()}

        {selectedReport?.cleanup_state === 'completed' ? (
          <>
            <CompletedCleanupStory
              impact={completedCleanupImpact}
              loading={completedCleanupImpactLoading}
              error={completedCleanupImpactError}
              photoWidth={reportHeroWidth}
              beforePhotos={<ReportPhotoGallery report={displayedReport} urls={displayedPhotoUrls} loading={photosLoading} width={reportHeroWidth} aspect={4 / 3} />}
              onRetry={() => {
                setCompletedCleanupImpact(null);
                setCompletedCleanupImpactError(null);
                setCompletedCleanupImpactLoading(true);
                setCompletedCleanupImpactReloadKey((current) => current + 1);
              }}
              onCleanerPress={completedCleanupImpact?.cleaner?.id ? () => {
                setDetailsOpen(false);
                if (completedCleanupImpact.cleaner.id === currentUserId) {
                  navigation.navigate('Profile');
                } else {
                  navigation.getParent()?.navigate('PublicProfile', {
                    profileId: completedCleanupImpact.cleaner.id,
                    sourceReportId: selectedReport.id,
                  });
                }
              } : undefined}
            />
            <LeaveTipButton
              reportId={selectedReport.id}
              cleaner={completedCleanupImpact?.cleaner}
              reporter={selectedReport?.reporter}
              currentUserId={currentUserId}
              visible={Boolean(detailsOpen)}
              style={{ marginHorizontal: 22, marginTop: 4, marginBottom: 8 }}
              onTip={(person) => {
                setDetailsOpen(false);
                navigation.getParent()?.navigate('Tip', { profileId: person.id, name: person.name, role: person.role, reportId: selectedReport.id });
              }}
            />
          </>
        ) : null}

        {cleanupCardFirst ? <View style={{ paddingHorizontal: 22 }}><ReportIssueActions report={selectedReport} attempt={selectedCleanupAttempt} userId={currentUserId} visible={detailsOpen} onIssue={openIssue} onEdit={openContentEdit} onRelease={confirmCleanupRelease} /></View> : null}

        {selectedReport?.cleanup_state !== 'completed' ? (
          <ReportPhotoGallery report={displayedReport} urls={displayedPhotoUrls} loading={photosLoading} width={reportHeroWidth} />
        ) : null}

        {/* Website report sheet: directions sit right under the photos. */}
        {selectedReport?.cleanup_state !== 'completed' && !selectedReport?.cancelled_at && !selectedReport?.expired_at && !(selectedReport?.cleanup_state === 'claimed' && currentUserIsCleaner) ? (
          <TouchableOpacity style={styles.reportDirectionsButton} onPress={openCleanupNavigation} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Get directions to this report">
            <Ionicons name="locate-outline" size={19} color={colors.primaryDark} />
            <Text style={styles.reportDirectionsText}>Get directions</Text>
          </TouchableOpacity>
        ) : null}

        <ContributionSupporters reportId={selectedReport?.id} visible={Boolean(detailsOpen)} style={{ marginHorizontal: 22 }} />

        {geminiReviewEnabled
          && userOwnsSelectedReport
          && selectedReport?.cleanup_state === 'available'
          && selectedReport?.renewal_status === 'active'
          && selectedReport?.funding_eligibility !== 'eligible' ? (
          <View style={[styles.fundingFeedbackCard, styles.reportFeedbackBelowPhoto]}>
            <Ionicons
              name={selectedReport?.funding_eligibility === 'better_photos'
                ? 'camera-outline'
                : selectedReport?.funding_eligibility === 'ineligible'
                  ? 'alert-circle-outline'
                  : 'time-outline'}
              size={23}
              color={colors.yellow}
            />
            <View style={styles.fundingCopy}>
              <Text style={styles.fundingFeedbackTitle}>
                {selectedReport?.funding_eligibility === 'better_photos'
                  ? 'Better photos needed for funding'
                  : selectedReport?.funding_eligibility === 'safety_hold'
                    ? 'Funding review needs attention'
                    : selectedReport?.funding_eligibility === 'ineligible'
                      ? 'Funding unavailable'
                      : 'Checking funding eligibility'}
              </Text>
              {selectedReport?.funding_eligibility === 'better_photos' ? <Text style={styles.fundingFeedbackText}>Add clear photos showing the reported litter.</Text> : null}
              {selectedReport?.funding_eligibility !== 'better_photos' || feedbackExpanded ? <Text style={styles.fundingFeedbackText}>
                {reportFundingFeedback?.user_summary
                  || selectedReport?.funding_hold_reason
                  || (selectedReport?.funding_eligibility === 'better_photos'
                    ? 'Edit this report to replace its original photos.'
                    : 'Report saved. Volunteers can still help while this check finishes. Return to this report to see the latest review status.')}
              </Text> : null}
              {selectedReport?.funding_eligibility === 'better_photos' ? (
                <View style={styles.fundingFeedbackActions}>
                  <TouchableOpacity style={styles.fundingFeedbackAction} onPress={() => setFeedbackExpanded(value => !value)} accessibilityRole="button" accessibilityState={{ expanded: feedbackExpanded }}>
                    <Text style={styles.fundingFeedbackActionText}>{feedbackExpanded ? 'Hide details' : 'View details'}</Text>
                    <Ionicons name={feedbackExpanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.yellow} />
                  </TouchableOpacity>
                  {canEditOrDeleteSelectedReport && !selectedReport?.funding_locked_at ? <TouchableOpacity style={styles.fundingFeedbackAction} onPress={editSelectedReport} accessibilityRole="button" accessibilityLabel="Edit report photos">
                    <Ionicons name="camera-outline" size={16} color={colors.yellow} />
                    <Text style={styles.fundingFeedbackActionText}>Edit photos</Text>
                  </TouchableOpacity> : null}
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* The story above carries the After cleanup / Before switch. Only when it has no
            after photos to switch with do the original photos sit here on their own. */}
        {selectedReport?.cleanup_state === 'completed' && !(completedCleanupImpact?.afterPhotoUrls?.length > 0) ? (
          <>
            <View style={styles.beforePhotoHeading}>
              <Ionicons name="images-outline" size={20} color={colors.muted} />
              <Text style={styles.beforePhotoHeadingText}>Before cleanup</Text>
            </View>
            <ReportPhotoGallery report={displayedReport} urls={displayedPhotoUrls} loading={photosLoading} width={reportHeroWidth} />
          </>
        ) : null}


        {/* ============================= */}
        {/* Main Report Information       */}
        {/* ============================= */}

        <View style={[
          styles.reportPostBody,
          (selectedReport?.cleanup_state !== 'completed' || completedCleanupImpact?.afterPhotoUrls?.length > 0) && styles.reportPostBodyRegular,
        ]}>

          {/* Website report sheet body: Litter, Notes and Details as label-over-value facts,
              then "Reported by" with the reporter's card. */}
          {(() => {
            const tagGroups = [
              { label: 'Litter', values: [...(selectedReport?.litter_types ?? []), selectedReport?.types], panel: styles.litterPanel, tag: styles.litterTag, ink: styles.litterInk },
              { label: 'Notes', values: selectedReport?.notes_presets ?? [], panel: styles.notesPanel, tag: styles.notesTag, ink: styles.notesInk },
            ];
            const reporter = selectedReport?.reporter;
            const openReporter = reporter?.id ? () => {
              setDetailsOpen(false);
              if (reporter.id === currentUserId) navigation.navigate('Profile');
              else navigation.getParent()?.navigate('PublicProfile', { profileId: reporter.id, sourceReportId: selectedReport.id });
            } : undefined;
            return (
              // Notes and the reporter's name stay out of session replay.
              <PrivateView style={styles.websiteAbout}>
                {tagGroups.map(({ label, values, panel, tag, ink }) => {
                  const labels = [...new Set(values.map(value => value?.trim()).filter(Boolean))];
                  if (!labels.length) return null;
                  return (
                    <View key={label} style={[styles.websiteFact, panel]}>
                      <Text accessibilityRole="header" style={styles.websiteFactLabel}>{label}</Text>
                      <View style={styles.factTags}>
                        {labels.map(value => label === 'Litter' ? (
                          <LitterTagLink key={value} label={value} onPress={actions.openLitterTag} />
                        ) : (
                          <View key={value} style={[styles.factTag, tag]}>
                            <Text style={[styles.factTagText, ink]}>{value}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  );
                })}
                {[['Details', selectedReport?.notes_other], ['Additional information', selectedReport?.additional_information]].filter(([, value]) => value?.trim()).map(([label, value]) => (
                  <View key={label} style={[styles.websiteFact, styles.descriptionPanel]}>
                    <Text accessibilityRole="header" style={styles.websiteFactLabel}>{label}</Text>
                    <Text style={styles.websiteAboutText}>{value}</Text>
                  </View>
                ))}
                {reporter?.id ? (
                  <View style={styles.websiteByline}>
                    <Text style={styles.websiteBylineLabel}>Reported by</Text>
                    <TouchableOpacity
                      style={styles.websiteReporterRow}
                      onPress={openReporter}
                      activeOpacity={0.72}
                      accessibilityRole="button"
                      accessibilityLabel={`Reported by ${reporter.display_name || 'a member'}. View profile`}
                    >
                      <ProfileAvatar profile={reporter} size={36} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.websiteReporterName} numberOfLines={1}>{reporter.display_name || 'Community member'}</Text>
                        <CompactRankBadge userId={reporter.id} appearance="plain" />
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              </PrivateView>
            );
          })()}


          {!cleanupCardFirst ? <ReportIssueActions report={selectedReport} attempt={selectedCleanupAttempt} userId={currentUserId} visible={detailsOpen} onIssue={openIssue} onEdit={openContentEdit} onRelease={confirmCleanupRelease} /> : null}

          <ReportSiteActivity key={selectedReport?.id} report={selectedReport} visible={Boolean(detailsOpen && selectedReport)} blockedIds={blockedIds} onReportAgain={beginSiteReport} onOpenReport={openSiteReport} />

          {cleanupCardFirst ? null : cleanupCard}

          {userOwnsSelectedReport && (
            !contentEditable && (selectedReport?.funding_locked_at || !canEditOrDeleteSelectedReport)
          ) ? (
            <View style={styles.ownerReportLockCard}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.muted} />
              <View style={styles.ownerReportLockCopy}>
                <Text style={styles.ownerReportLockTitle}>Report history is locked</Text>
                <Text style={styles.ownerReportLockText}>
                  {selectedReport?.funding_locked_at
                    || !['available', 'expired', 'cancelled'].includes(selectedReport?.cleanup_state)
                    ? 'Funding or cleanup activity has started, so this report can no longer be edited or deleted.'
                    : 'Expired and cancelled reports stay in your history and can no longer be edited or deleted.'}
                </Text>
              </View>
            </View>
          ) : null}

        </View>

        </>}
      </ScrollView>

      {!issueHeld && (cleanupDiscoverable || selectedReportCanOpenFunding) ? <View style={[styles.reportDetailActionFooter, { paddingBottom: canEditOrDeleteSelectedReport && !selectedReport?.funding_locked_at ? 4 : Math.max(insets.bottom, 12) }]}>
      {/* Website footer: Fund (bee, yellow) then Clean (butterfly, lilac), side by side. */}
      <View style={styles.reportActionRow}>
          {selectedReportCanOpenFunding ? (
            <TouchableOpacity
              style={[styles.reportActionButton, styles.reportFundButton]}
              onPress={() => { setFundTaps(value => value + 1); rememberFundBefore(selectedReport.id, selectedReport.funded_amount_cents); openFundingContribution({ reportId: selectedReport.id }); }}
              disabled={payoutGateBusy}
              accessibilityRole="button"
              accessibilityLabel="Fund cleanup"
            >
              {payoutGateBusy ? (
                <LoadingButtonContent label="Checking Stripe…" color={colors.fundInk} />
              ) : (
                <>
                  <BrandBug kind="bee" size={21} playKey={fundTaps} />
                  <Text style={styles.reportFundButtonText}>Fund</Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}
          {cleanupDiscoverable ? (
            <TouchableOpacity
              style={[styles.reportActionButton, styles.reportCleanButton]}
              activeOpacity={1}
              onPress={() => { setCleanTaps(value => value + 1); beginCleanupClaim(); }}
              disabled={cleanupActionBusy}
              accessibilityRole="button"
              accessibilityLabel="Clean up this report"
              accessibilityState={{ busy: cleanupActionBusy, disabled: cleanupActionBusy }}
            >
              <BrandBug kind="butterfly" size={21} playKey={cleanTaps} />
              <Text style={styles.reportCleanButtonText}>Clean</Text>
              {cleanupActionBusy && showClaimSpinner ? (
                <View style={styles.reportDetailClaimSpinner} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <ActivityIndicator size="small" color={colors.cleanInk} />
                </View>
              ) : null}
            </TouchableOpacity>
          ) : null}
      </View>
      </View> : null}

      {/* The cleaner's next steps live in the pinned bar, like Fund and Clean do. */}
      {!issueHeld && cleanupCardFirst && cleanupStatus?.showClaimActions && !cleanupAttemptLoading ? (
        <View style={[styles.reportDetailActionFooter, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.reportActionRow}>
            <TouchableOpacity
              style={[styles.reportActionButton, styles.cleanerDirectionsButton]}
              onPress={openCleanupNavigation}
              disabled={cleanupActionBusy}
              accessibilityRole="button"
              accessibilityLabel="Get directions to this cleanup"
            >
              <Ionicons name="navigate-outline" size={19} color={colors.primaryDark} />
              <Text style={styles.cleanerDirectionsText}>Directions</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.reportActionButton, styles.cleanerDoneButton]}
              onPress={openCleanupSubmission}
              disabled={cleanupActionBusy}
              accessibilityRole="button"
              accessibilityLabel="I cleaned it, add after photos"
            >
              <Ionicons name="camera-outline" size={20} color={colors.white} />
              <Text style={styles.cleanerDoneText}>I cleaned it</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.cleanupGiveUpLink}
            onPress={confirmCleanupRelease}
            disabled={cleanupActionBusy}
            accessibilityRole="button"
            accessibilityLabel="Can’t do it? Give this cleanup back"
          >
            {cleanupActionBusy ? (
              <LoadingButtonContent label="Giving it back…" color={colors.red} />
            ) : (
              <Text style={styles.cleanupGiveUpText}>Can’t do it? <Text style={styles.cleanupGiveUpAction}>Give this cleanup back</Text></Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* ============================= */}
      {/* Persistent Footer             */}
      {/* ============================= */}

      {canEditOrDeleteSelectedReport && !selectedReport?.funding_locked_at && !issueHeld ? (
        <View style={[styles.reportOwnerFooter, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity style={styles.reportManageButton} onPress={showOwnerActions} accessibilityRole="button" accessibilityLabel="Manage your report" accessibilityState={{ expanded: ownerMenuOpen }}>
            <Ionicons name="options-outline" size={18} color={colors.muted} />
            <Text style={styles.reportManageText}>Manage report</Text>
            <Ionicons name="chevron-up" size={15} color={colors.muted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {ownerMenuOpen && canEditOrDeleteSelectedReport && !selectedReport?.funding_locked_at ? (
        <View style={styles.reportOwnerMenuOverlay} accessibilityViewIsModal onAccessibilityEscape={() => setOwnerMenuOpen(false)}>
          <TouchableOpacity style={styles.reportOwnerMenuBackdrop} activeOpacity={1} onPress={() => setOwnerMenuOpen(false)} accessibilityRole="button" accessibilityLabel="Dismiss report menu" />
          <View style={[styles.reportOwnerMenu, { bottom: Math.max(insets.bottom, 12) + 52 }]}>
            <TouchableOpacity style={styles.reportOwnerMenuItem} onPress={() => { setOwnerMenuOpen(false); editSelectedReport(); }} accessibilityRole="button" accessibilityLabel="Edit report">
              <Ionicons name="create-outline" size={20} color={colors.primary} />
              <Text style={styles.reportOwnerMenuText}>Edit report</Text>
            </TouchableOpacity>
            <View style={styles.reportOwnerMenuDivider} />
            <TouchableOpacity style={styles.reportOwnerMenuItem} onPress={() => { setOwnerMenuOpen(false); confirmDeleteReport(); }} accessibilityRole="button" accessibilityLabel="Delete report">
              <Ionicons name="trash-outline" size={20} color={colors.red} />
              <Text style={[styles.reportOwnerMenuText, { color: colors.red }]}>Delete report</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </SlideUp>

    <ReportShareSheet
      visible={reportShareSheetOpen && detailsOpen && selectedReportIsShareable}
      report={selectedReport}
      previewPhotoUrl={reportPhotoUrls[0] ?? null}
      busyAction={reportShareBusyAction}
      onSystemShare={shareSelectedReport}
      onLinkShare={shareSelectedReportLink}
      onInstagramStory={shareSelectedReportToInstagram}
      onClose={() => {
        if (!reportShareBusyAction) setReportShareSheetOpen(false);
      }}
    />
  </View>
</Modal>);
}
