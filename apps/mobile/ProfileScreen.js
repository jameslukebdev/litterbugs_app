import { reportDraftSummary as loadReportDraft } from './lib/savedReportDraft';
import ActionRow from './components/NavigationRow';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import useFocusedResource from './lib/useFocusedResource';
import PointsExplanation from './components/PointsExplanation';
import RankCard from './components/RankCard';
import MemberSweeps from './components/MemberSweeps';
import { loadMemberSweeps } from './lib/sweeps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ProfileAvatar from './ProfileAvatar';
import { CompletedCleanupRow, ContributionRow, CurrentCleanupRow, ReportActivityRow, TipRow } from './components/ActivityRows';
import { deleteCurrentAccount, sendPasswordRecovery, signOut } from './lib/auth';
import { openSupport } from './lib/support';
import * as WebBrowser from 'expo-web-browser';
import { loadCurrentUserCleanupSummary } from './lib/cleanup';
import { ReporterEarnings } from './components/ReporterEarnings';
import { paymentTotals, shouldPromptReporterPayout } from './lib/paymentTotals';
import { formatUsd, loadCleanupFeatureFlags, loadMyContributionAmounts, loadMyContributions, loadPayoutStatus, loadReceivedTips, loadReporterRewards } from './lib/funding';
import { emptyCleanupSummary } from './lib/cleanupProfile';
import { getBottomNavClearance } from './lib/navigationLayout';
import { payoutConnectionPresentation } from './lib/payoutConnectionPresentation';
import { useProfile } from './lib/profile';
import { loadRanking } from './lib/rankingService';
import { isPermanentUser } from './lib/reportAccess';
import useAccountReports from './lib/useAccountReports';
import { groupAccountReports } from './lib/accountReports';
import { useSession } from './lib/session';
import { colors, fonts } from './lib/theme';
import BrandBug from './components/BrandBug';
import { useUnreadUpdates } from './lib/unreadUpdates';
import LoadingBee from './components/LoadingBee';
import { EmptyState, LoadFailure, PillTabs, PrimaryButton, PullRefresh, TextLink } from './components/ui';

const TERMS_URL = 'https://litterbugs.app/terms';
const PRIVACY_URL = 'https://litterbugs.app/privacy';
const CLEANUP_POLICY_URL = 'https://litterbugs.app/cleanup-policy';
const CLEANUP_SAFETY_URL = 'https://litterbugs.app/cleanup-safety';

const openLitterbugsLink = async (url) => {
  try {
    await WebBrowser.openBrowserAsync(url, { toolbarColor: colors.white, controlsColor: colors.primary, presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
  } catch (error) {
    Alert.alert('Can’t open link', 'Unable to open this Litterbugs page on your device.');
  }
};

// One row: the payout status, and a tap opens payout settings (or retries on error).
function StripeConnectionStatus({ status, loading, error, onRetry, onOpen }) {
  const presentation = payoutConnectionPresentation({ status, loading, error });
  if (loading && !status) return <View style={styles.stripeConnectionRow} />;

  return (
    <TouchableOpacity
      style={[
        styles.stripeConnectionRow,
      ]}
      onPress={error ? onRetry : onOpen}
      disabled={!error && !onOpen}
      activeOpacity={0.72}
      accessible
      accessibilityRole={error || onOpen ? 'button' : undefined}
      accessibilityLabel={presentation.label}
      accessibilityHint={error ? 'Retries checking your Stripe payout connection' : onOpen ? 'Opens payout settings' : undefined}
    >
      {loading && !status ? (
        <Ionicons name="wallet-outline" size={23} color={colors.muted} />
      ) : (
        <Ionicons name={presentation.icon} size={23} color={presentation.color} />
      )}
      <Text style={[styles.stripeConnectionText, { color: presentation.color }]}>
        {presentation.label}
      </Text>
      {presentation.detail ? (
        <Text style={[styles.stripeConnectionDetail, { color: presentation.color }]}>
          {presentation.detail}
        </Text>
      ) : null}
      {!error && onOpen ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
    </TouchableOpacity>
  );
}

function SignedOutProfile({ navigation, bottomPadding }) {
  return (
    <ScrollView contentContainerStyle={[styles.signedOutContent, { paddingBottom: bottomPadding }]}>
      {/* No tinted icon circle; the ladybug labels reporting, as on the website. */}
      <BrandBug kind="ladybug" size={44} />
      <Text style={styles.signedOutTitle}>Make your reports yours</Text>
      <Text style={styles.signedOutText}>
        Sign in to submit litter reports, build your public profile, and keep your activity connected across devices.
      </Text>
      <PrimaryButton label="Sign in or create account" onPress={() => navigation.navigate('Auth')} style={styles.primaryButton} />
      <View style={styles.signedOutSupport}>
        <ActionRow appearance="profile" divided={true} label="Analytics choices" icon="options-outline" onPress={() => navigation.navigate('SettingsInfo', { topic: 'analytics' })} />
        <ActionRow appearance="profile" divided={true} label="Get help" icon="help-circle-outline" onPress={() => navigation.navigate('SettingsInfo', { topic: 'help' })} />
        <ActionRow appearance="profile" divided={true} label="Terms of use" icon="document-text-outline" onPress={() => openLitterbugsLink(TERMS_URL)} />
        <ActionRow appearance="profile" divided={false} label="Privacy policy" icon="shield-checkmark-outline" onPress={() => openLitterbugsLink(PRIVACY_URL)} />
      </View>
    </ScrollView>
  );
}

// Shown when a reporter reward cannot be sent because payouts are not set up yet.
function ReporterPayoutPrompt({ cents, onPress, style }) {
  const amount = formatUsd(cents);
  return (
    <TouchableOpacity style={[styles.payoutPrompt, style]} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`A ${amount} reporter payout is waiting. Set up payouts to receive it.`}>
      <BrandBug kind="dragonfly" size={34} playOnMount />
      <View style={styles.payoutPromptCopy}>
        <Text style={styles.payoutPromptTitle}>A {amount} reporter payout is waiting</Text>
        <Text style={styles.payoutPromptLine}>Set up payouts to receive it.</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.fundInk} />
    </TouchableOpacity>
  );
}

export default function ProfileScreen({ navigation, route }) {
  const { fontScale } = useWindowDimensions();
  const section = route?.params?.section || 'overview';
  const [activityView, setActivityView] = useState('current');
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const openScreen = (name, params) => navigation.navigate(name, params);
  const openAppTab = (screen, params) => section === 'overview' ? navigation.navigate(screen, params) : navigation.popTo('App', { screen, params });
  const openReport = reportId => openAppTab('Map', { reportId });
  const { user } = useSession();
  const permanent = isPermanentUser(user);
  const { profile, refreshProfile, loading } = useProfile();
  const { reports, loading: reportsLoading, error: reportsError, hasLoaded: reportsHaveLoaded, refresh: refreshReports } = useAccountReports(permanent ? user.id : null);
  const insets = useSafeAreaInsets();
  // Tapping the Profile tab again returns the page to the top.
  const scrollRef = useRef(null);
  useScrollToTop(scrollRef);
  const unreadUpdates = useUnreadUpdates(permanent ? user.id : null);
  const [signingOut, setSigningOut] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const cleanups = useFocusedResource(useCallback(() => loadCurrentUserCleanupSummary(user.id), [user?.id]), { enabled: permanent && section !== 'settings', cacheKey: `cleanups:${user?.id}` });
  const mySweeps = useFocusedResource(useCallback(() => loadMemberSweeps(user.id), [user?.id]), { enabled: permanent && section === 'overview', cacheKey: `sweeps:${user?.id}` });
  const rankingResource = useFocusedResource(useCallback(() => loadRanking(user.id), [user?.id]), { enabled: permanent && section === 'overview', cacheKey: `rank:${user?.id}` });
  const flags = useFocusedResource(useCallback(() => loadCleanupFeatureFlags(), [user?.id]), { enabled: permanent, cacheKey: `funding-flags:${user?.id}` });
  const fundingSchemaReady = flags.hasLoaded;
  const fundingEnabled = fundingSchemaReady && Boolean(flags.data?.payments_enabled && flags.data?.gemini_financial_review_enabled);
  // Reporter rewards load on Profile too, so someone who is owed money is told before they
  // ever open Payments. The payout account is only checked there when a reward is waiting.
  const reporterRewards = useFocusedResource(useCallback(() => loadReporterRewards(user.id), [user?.id]), { enabled: permanent && (section === 'overview' || section === 'payments'), cacheKey: `reporter-rewards:${user?.id}` });
  const reporterWaiting = (reporterRewards.data ?? []).some(reward => reward.status === 'pending');
  const receivedTips = useFocusedResource(useCallback(() => loadReceivedTips(user.id), [user?.id]), { enabled: permanent && section === 'payments', cacheKey: `received-tips:${user?.id}` });
  // Every tip, for a report or a cleanup, lists under Cleanup & tips.
  const tips = receivedTips.data ?? [];
  const payout = useFocusedResource(useCallback(() => loadPayoutStatus(), [user?.id]), { enabled: permanent && fundingEnabled && (section === 'payments' || (section === 'overview' && reporterWaiting)), cacheKey: `payout:${user?.id}` });
  const cleanupSummary = cleanups.data ?? emptyCleanupSummary();
  const { loading: cleanupsLoading, error: cleanupsError, refresh: refreshCleanups } = cleanups;
  const { data: ranking, loading: rankingLoading, error: rankingError, refresh: refreshRanking } = rankingResource;
  const { data: payoutStatus, loading: payoutStatusLoading, error: payoutStatusError, refresh: refreshPayoutStatus } = payout;
  // Payments shows once its first loads have all answered (or failed), so the page
  // appears in one piece.
  const contributions = useFocusedResource(useCallback(() => loadMyContributions({ userId: user?.id }), [user?.id]), { enabled: permanent && section === 'payments', cacheKey: `payments-preview:${user?.id}` });
  const contributionItems = contributions.data?.items ?? [];
  const contributionAmounts = useFocusedResource(useCallback(() => loadMyContributionAmounts(user?.id), [user?.id]), { enabled: permanent && section === 'payments', cacheKey: `payment-amounts:${user?.id}` });
  const [paymentsView, setPaymentsView] = useState('donations');
  const settled = resource => resource.hasLoaded || Boolean(resource.error);
  const totals = paymentTotals({ contributions: contributionAmounts.data ?? [], reporterRewards: reporterRewards.data ?? [], cleanups: cleanupSummary.completed, tips });
  const promptReporterPayout = fundingEnabled && shouldPromptReporterPayout(totals, payoutStatus);
  const openPayoutSetup = () => navigation.navigate('PayoutSetup', payoutStatus ? { initialStatus: payoutStatus } : undefined);
  const paymentsReady = settled(contributions) && settled(flags) && settled(cleanups) && settled(contributionAmounts) && settled(reporterRewards) && settled(receivedTips)
    && (!fundingEnabled || Boolean(payoutStatus) || Boolean(payoutStatusError));
  const savedDraft = useFocusedResource(useCallback(() => loadReportDraft(user.id), [user?.id]), { enabled: permanent && section === 'activity' });
  const accountBusy = signingOut || deletingAccount;
  const bottomPadding = section === 'overview' ? getBottomNavClearance(insets.bottom) + 18 : insets.bottom + 24;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: permanent && section === 'overview' ? () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {/* The website's bell: opens Updates and shows how many are unread. */}
        <TouchableOpacity
          style={styles.headerEditButton}
          hitSlop={6}
          onPress={() => navigation.navigate('Updates')}
          accessibilityRole="button"
          accessibilityLabel={unreadUpdates > 0 ? `Updates, ${unreadUpdates} unread` : 'Updates'}
        >
          <Ionicons name="notifications-outline" size={23} color={colors.primary} />
          {unreadUpdates > 0 ? <View style={styles.bellBadge}><Text style={styles.bellBadgeText}>{unreadUpdates > 9 ? '9+' : unreadUpdates}</Text></View> : null}
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerEditButton}
          hitSlop={6}
          onPress={() => navigation.navigate('EditProfile')}
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
        >
          <Ionicons name="create-outline" size={22} color={colors.primary} />
        </TouchableOpacity>
        </View>
      ) : undefined,
      headerRightContainerStyle: styles.headerEditButtonContainer,
    });
  }, [navigation, permanent, section, unreadUpdates]);

  // Website My reports: one list, each row labelled with its state.
  const closedReportIds = useMemo(() => new Set(groupAccountReports(reports).closed.map(({ id }) => id)), [reports]);

  if (!permanent) {
    return <SignedOutProfile navigation={navigation} bottomPadding={bottomPadding} />;
  }

  // Website settings: "Reset password" emails a link, after one confirmation.
  const handleResetPassword = () => {
    if (accountBusy || sendingReset) return;
    Alert.alert('Reset password?', `We’ll email a reset link to ${user.email}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send link',
        onPress: async () => {
          setSendingReset(true);
          try {
            const { error } = await sendPasswordRecovery(user.email);
            if (error) throw error;
            Alert.alert('Check your email', 'We sent a link to reset your password.');
          } catch {
            Alert.alert('Couldn’t send the link', 'Check your connection and try again.');
          } finally {
            setSendingReset(false);
          }
        },
      },
    ]);
  };

  const handleSignOut = () => {
    if (accountBusy) return;
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          setSigningOut(true);
          try {
            const { error } = await signOut();
            if (error) throw error;
          } catch {
            Alert.alert('Couldn’t sign out', 'Check your connection and try again.');
          } finally {
            setSigningOut(false);
          }
        },
      },
    ]);
  };

  const handleDeleteAccount = () => {
    if (accountBusy) return;
    Alert.alert(
      'Delete Account',
      'This permanently deletes your account and uploaded photos. Community report information remains without your identity. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: async () => {
            try {
              setDeletingAccount(true);
              const result = await deleteCurrentAccount();
              if (result.appleManualRevocationRequired) {
                Alert.alert('Your account has been deleted',
                  'You can also remove Litterbugs from Sign in with Apple in your Apple Account settings.'
                  + (result.localCleanupPending ? ' Some saved drafts still need to be cleared; reopen Litterbugs to try again.' : ''), [
                    { text: 'Done', style: 'cancel' },
                    { text: 'Apple Account', onPress: () => WebBrowser.openBrowserAsync('https://account.apple.com/account/manage').catch(() => null) },
                  ]);
              } else if (result.localCleanupPending) {
                Alert.alert('Your account has been deleted', 'Some saved drafts could not be removed from this phone. Reopen Litterbugs to try again, or contact us for help.');
              }
            } catch (error) {
              if (error?.code === 'PAYOUT_PENDING') {
                Alert.alert('A payout is still being sent', 'Contact us for help completing your account deletion.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Get help', onPress: () => openSupport() },
                ]);
              } else {
                Alert.alert('Couldn’t delete account', 'Please try again or contact support for help.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Get help', onPress: () => openSupport() },
                ]);
              }
            } finally {
              setDeletingAccount(false);
            }
          },
        },
      ]
    );
  };

  const refresh = async () => {
    setPullRefreshing(true);
    await Promise.allSettled([
      refreshProfile(),
      refreshReports(),
      refreshCleanups(),
      refreshRanking(),
      flags.refresh(),
      ...(fundingEnabled ? [refreshPayoutStatus()] : []),
      ...(section === 'payments' ? [contributions.refresh(), contributionAmounts.refresh(), receivedTips.refresh()] : []),
      ...(section === 'payments' || section === 'overview' ? [reporterRewards.refresh()] : []),
    ]);
    setPullRefreshing(false);
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.container, (section === 'overview' || section === 'activity' || section === 'payments' || section === 'settings') && styles.overviewContainer]}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
      showsVerticalScrollIndicator={false}
      refreshControl={<PullRefresh refreshing={pullRefreshing} onRefresh={refresh} />}
    >
      {section === 'overview' ? <>
      <View style={styles.identity}>
        <View style={[styles.identityTop, fontScale > 1.5 && { flexDirection: 'column', alignItems: 'stretch', gap: 12 }]}>
          <View style={styles.identityAvatar}><ProfileAvatar profile={profile} size={64} /></View>
          <View style={[styles.identityCopy, fontScale > 1.5 && { marginLeft: 0 }]}>
            <Text style={styles.name}>{profile?.display_name || 'Profile unavailable'}</Text>
            {profile?.username ? <Text style={styles.username}>@{profile.username}</Text> : null}
            {profile?.location ? (
              <View style={styles.locationRow}>
                <Ionicons name="location-outline" size={15} color={colors.muted} />
                <Text style={styles.location}>{profile.location}</Text>
              </View>
            ) : null}
            <View style={styles.joinedRow}>
              <Text style={styles.joined}>
              Joined {new Date(profile?.created_at || Date.now()).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </Text>
            </View>
          </View>
        </View>
        {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
        {/* Website profile header: the counts sit with the name, not in a separate box. */}
        <Text style={styles.identityCounts} accessibilityLabel={`${reportsHaveLoaded ? reports.length : 'Loading'} reports, ${cleanups.hasLoaded ? cleanupSummary.counts.completed : 'loading'} cleanups completed`}>
          <Text style={styles.identityCountValue}>{reportsError && !reportsHaveLoaded ? '—' : !reportsHaveLoaded ? '…' : reports.length}</Text>
          {` ${reportsHaveLoaded && reports.length === 1 ? 'report' : 'reports'}     `}
          <Text style={styles.identityCountValue}>{cleanups.hasLoaded ? cleanupSummary.counts.completed : cleanupsError ? '—' : '…'}</Text>
          {` ${cleanups.hasLoaded && cleanupSummary.counts.completed === 1 ? 'cleanup' : 'cleanups'}`}
        </Text>
      </View>

      <View style={styles.rankPanel}>
      <RankCard
        ranking={ranking}
        loading={rankingLoading}
        error={rankingError}
        onRetry={refreshRanking}
      />

      <PointsExplanation ranking={ranking} appearance="row" />
      {/* Replays the map tour (components/FirstRunTour.jsx). Same look as "How points work" above it. */}
      <TouchableOpacity style={styles.howRow} onPress={() => openAppTab('Map', { tourKey: Date.now() })} accessibilityRole="button" accessibilityLabel="How Litterbugs works">
        <Text style={styles.howText}>How Litterbugs works</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.muted} />
      </TouchableOpacity>
      </View>

      <MemberSweeps sweeps={mySweeps.data} onOpen={(sweepId) => openScreen('SweepDetail', { sweepId })} />

      {promptReporterPayout ? <ReporterPayoutPrompt cents={totals.reporterWaitingCents} onPress={openPayoutSetup} style={styles.overviewPrompt} /> : null}

      {cleanupSummary.current.length > 0 ? <View style={[styles.card, styles.continueCleanupCard]}>
        <ActionRow label="Continue cleanup" icon="leaf-outline" onPress={() => openReport(cleanupSummary.current[0].report_id)} />
      </View> : null}
      <View style={[styles.card, styles.overviewActions]}>
        <ActionRow appearance="profile" divided label="My activity" icon="leaf-outline" onPress={() => openScreen('MyActivity')} />
        <ActionRow appearance="profile" divided label="Payments" icon="wallet-outline" onPress={() => openScreen('Payments')} />
        <ActionRow appearance="profile" divided label={unreadUpdates > 0 ? `Updates (${unreadUpdates} unread)` : 'Updates'} icon="notifications-outline" onPress={() => openScreen('Updates')} />
        {/* What reaches the phone, kept apart from the Updates inbox itself. */}
        <ActionRow appearance="profile" divided label="Notifications" icon="options-outline" onPress={() => openScreen('NotificationSettings')} />
        <ActionRow appearance="profile" label="Settings" icon="settings-outline" onPress={() => openScreen('Settings')} />
      </View>
      </> : null}

      {section === 'payments' ? (
        <>
          {/* One loader for the whole page, then everything at once: sections no longer
              arrive one by one and push each other around. */}
          {!paymentsReady ? <LoadingBee label="Loading payments" style={{ marginTop: 80 }} /> : <>
          {/* The whole picture first: what you have given and what you have been paid. */}
          <View style={[styles.card, styles.paymentCard, styles.totals]} accessible accessibilityLabel={`Donated ${formatUsd(totals.donatedCents)}. Earned ${formatUsd(totals.earnedCents)}${totals.onTheWayCents > 0 ? `, with ${formatUsd(totals.onTheWayCents)} on the way` : ''}.`}>
            <View style={styles.total}>
              <View style={styles.totalLabelRow}><BrandBug kind="bee" size={16} /><Text style={styles.totalLabel}>Donated</Text></View>
              <Text style={styles.totalAmount}>{contributionAmounts.error && !contributionAmounts.hasLoaded ? '—' : formatUsd(totals.donatedCents)}</Text>
            </View>
            <View style={styles.totalDivider} />
            <View style={styles.total}>
              <View style={styles.totalLabelRow}><BrandBug kind="butterfly" size={16} /><Text style={styles.totalLabel}>Earned</Text></View>
              <Text style={styles.totalAmount}>{reporterRewards.error && !reporterRewards.hasLoaded ? '—' : formatUsd(totals.earnedCents)}</Text>
              {totals.onTheWayCents > 0 ? <Text style={styles.totalNote}>+ {formatUsd(totals.onTheWayCents)} on the way</Text> : null}
            </View>
          </View>
          {promptReporterPayout ? <ReporterPayoutPrompt cents={totals.reporterWaitingCents} onPress={openPayoutSetup} style={styles.paymentsPrompt} /> : null}
          <View style={{ height: 12 }} />
          <View style={[styles.card, styles.paymentCard]}>
            {flags.error ? <ActionRow label="Retry payout availability" icon="refresh-outline" onPress={flags.refresh} /> : fundingEnabled ? <>
            {<StripeConnectionStatus
              status={payoutStatus}
              loading={payoutStatusLoading && !payoutStatus}
              error={payoutStatusError}
              onRetry={refreshPayoutStatus}
              onOpen={openPayoutSetup}
            />}
            </> : <Text style={{ padding: 17, color: colors.muted }}>Payout setup is currently unavailable. Your payment history is still available above.</Text>}
          </View>
          {/* Who holds the money, said once and plainly. */}
          <View style={styles.paymentsTrust}>
            <Ionicons name="lock-closed-outline" size={15} color={colors.muted} />
            <Text style={styles.paymentsTrustText}>Payments and payouts run through Stripe. Litterbugs never sees your full card or bank number.</Text>
          </View>
          {/* Same three-tab pattern as My activity; the payout connection stays above
              the tabs because it applies to both kinds of earnings. */}
          <PillTabs style={styles.activityTabs} stacked={fontScale > 1.5} value={paymentsView} onChange={setPaymentsView} options={[['donations', 'Donations'], ['reporter', 'Reporter earnings'], ['cleanup', 'Cleanup & tips']]} />
          {paymentsView === 'donations' ? <View style={[styles.card, styles.paymentCard]}>
            {contributions.error && !contributions.hasLoaded ? <LoadFailure title="Couldn’t load donations" onRetry={contributions.refresh} />
              : !contributions.hasLoaded ? <LoadingBee label="Loading donations" size={48} />
              : contributionItems.length > 0 ? <>
                {contributionItems.slice(0, 5).map((item, index) => (
                  <ContributionRow key={item.id} item={item} divided={index > 0} onPress={() => navigation.navigate('PaymentDetail', { contributionId: item.id })} />
                ))}
                {contributionItems.length > 5 || contributions.data?.nextCursor ? <TextLink label="Show all donations" onPress={() => navigation.navigate('ContributionHistory')} style={styles.showAll} /> : null}
              </>
              : <EmptyState style={styles.quietEmpty} bug="bee" title="No donations yet" />}
          </View> : null}
          {paymentsView === 'reporter' ? <ReporterEarnings userId={user.id} onOpenReport={openReport} heading={false} /> : null}
          {paymentsView === 'cleanup' ? <View style={[styles.card, styles.paymentCard]}>
            {cleanupsError && !cleanups.hasLoaded ? <LoadFailure title="Couldn’t load earnings" onRetry={refreshCleanups} /> : cleanupsLoading && !cleanups.hasLoaded ? <LoadingBee label="Loading earnings" size={48} /> : cleanupSummary.completed.filter(attempt => attempt.is_paid).length || tips.length ? <>
              {tips.map((tip, index) => <TipRow key={tip.id} tip={tip} divided={index > 0} onPress={tip.report_id ? () => openReport(tip.report_id) : undefined} />)}
              {cleanupSummary.completed.filter(attempt => attempt.is_paid).map((attempt, index) => <CompletedCleanupRow key={attempt.id} attempt={attempt} divided={index > 0 || tips.length > 0} onPress={() => openReport(attempt.report_id)} />)}
            </> : <EmptyState style={styles.quietEmpty} bug="caterpillar" title="No cleanup earnings yet" />}
          </View> : null}
          </>}
        </>
      ) : null}

      {section === 'activity' ? <>
      {savedDraft.data ? <View style={styles.card}><ActionRow label="Continue draft" icon="create-outline" onPress={() => openAppTab('Map', { resumeDraft: Date.now() })} /><Text style={{ padding: 16, color: colors.muted }}>Saved {new Date(savedDraft.data.savedAt).toLocaleString()}</Text></View> : null}
      {savedDraft.error ? <ActionRow label="Retry loading your draft" icon="refresh-outline" onPress={savedDraft.refresh} /> : null}
      <PillTabs style={styles.activityTabs} stacked={fontScale > 1.5} value={activityView} onChange={setActivityView} options={[['current', 'Current cleanups'], ['history', 'Cleanup history'], ['reports', 'My reports']]} />
      {cleanupsError && cleanups.hasLoaded ? <ActionRow label="Couldn’t update cleanups. Try again" icon="refresh-outline" onPress={refreshCleanups} /> : null}
      {activityView === 'current' ? <>
      <View style={[styles.card, styles.activityList]}>
        {cleanupsLoading && cleanupSummary.current.length === 0 ? (
          <LoadingBee label="Checking your cleanups" size={48} />
        ) : cleanupsError && !cleanups.hasLoaded ? (
          <LoadFailure title="Couldn’t load cleanups" onRetry={refreshCleanups} />
        ) : cleanupSummary.current.length > 0 ? (
          cleanupSummary.current.map((attempt, index) => (
            <CurrentCleanupRow
              key={attempt.id}
              attempt={attempt}
              divided={index > 0}
              onPress={() => openReport(attempt.report_id)}
            />
          ))
        ) : (
          <EmptyState style={styles.quietEmpty} bug="ladybug" title="No current cleanups" />
        )}
      </View>

      </> : null}
      {activityView === 'history' ? <>
      <View style={[styles.card, styles.activityList]}>
        {cleanupsLoading && !cleanups.hasLoaded ? <LoadingBee label="Loading completed cleanups" size={48} /> : cleanupsError && !cleanups.hasLoaded ? <LoadFailure title="Couldn’t load cleanups" onRetry={refreshCleanups} /> : cleanupSummary.completed.length > 0 ? (
          cleanupSummary.completed.map((attempt, index) => (
            <CompletedCleanupRow
              key={attempt.id}
              attempt={attempt}
              divided={index > 0}
              onPress={() => openReport(attempt.report_id)}
            />
          ))
        ) : (
          <EmptyState style={styles.quietEmpty} bug="flower" title="No completed cleanups yet" />
        )}
      </View>

      </> : null}
      {activityView === 'reports' ? <>
      {reportsError && reportsHaveLoaded ? <ActionRow label="Couldn’t update reports. Try again" icon="refresh-outline" onPress={refreshReports} /> : null}
      <View style={[styles.card, styles.activityList]}>
        {reportsLoading && !reportsHaveLoaded ? <LoadingBee label="Loading your reports" size={48} /> : reportsError && !reportsHaveLoaded ? <LoadFailure title="Couldn’t load your reports" onRetry={refreshReports} /> : reports.length > 0 ? (
          reports.map((report, index) => (
            <ReportActivityRow
              key={report.id}
              report={report}
              closed={closedReportIds.has(report.id)}
              divided={index > 0}
              onPress={() => openReport(report.id)}
            />
          ))
        ) : (
          <EmptyState style={styles.quietEmpty} bug="ladybug" title="No reports yet" />
        )}
      </View>

      {fundingSchemaReady ? <View style={[styles.settingsGroup, { marginTop: 16 }]}><ActionRow appearance="profile" label="Expired reports" icon="calendar-outline" onPress={() => openScreen('ExpiredReports')} /></View> : null}
      </> : null}
      </> : null}

      {section === 'settings' ? <>
        {/* Website settings: two plain groups in the same order, with no section headings. */}
        <View style={[styles.settingsGroup, { marginTop: 20 }]}>
          <View style={styles.settingsEmailRow}>
            <Text style={styles.emailLabel}>Email</Text>
            <Text style={styles.emailText} selectable numberOfLines={1}>{user.email || 'Not shared'}</Text>
          </View>
          <ActionRow appearance="profile" divided label="Edit profile" icon="person-outline" onPress={() => openScreen('EditProfile')} />
          <ActionRow appearance="profile" divided label="Email preferences" icon="mail-outline" onPress={() => openScreen('EmailPreferences')} />
          <ActionRow appearance="profile" divided label="Sign-in methods" icon="key-outline" onPress={() => openScreen('SignInMethods')} />
          <ActionRow appearance="profile" label="Blocked accounts" icon="ban-outline" onPress={() => openScreen('BlockedAccounts')} />
        </View>
        <View style={[styles.settingsGroup, { marginTop: 16 }]}>
          <ActionRow appearance="profile" divided label="Get help" icon="help-circle-outline" onPress={() => openScreen('SettingsInfo', { topic: 'help' })} />
          <ActionRow appearance="profile" divided label="Cleanup safety" icon="shield-outline" onPress={() => openLitterbugsLink(CLEANUP_SAFETY_URL)} />
          <ActionRow appearance="profile" divided label="Terms of use" icon="document-text-outline" onPress={() => openLitterbugsLink(TERMS_URL)} />
          <ActionRow appearance="profile" divided label="Privacy policy" icon="shield-checkmark-outline" onPress={() => openLitterbugsLink(PRIVACY_URL)} />
          <ActionRow appearance="profile" divided label="Analytics choices" icon="options-outline" onPress={() => openScreen('SettingsInfo', { topic: 'analytics' })} />
          <ActionRow appearance="profile" divided label="Cleanup & reward policy" icon="leaf-outline" onPress={() => openLitterbugsLink(CLEANUP_POLICY_URL)} />
          <ActionRow appearance="profile" label="About photo review" icon="images-outline" onPress={() => openScreen('SettingsInfo', { topic: 'photos' })} />
        </View>
        {user.email ? (
          <View style={[styles.settingsGroup, { marginTop: 24 }]}>
            <ActionRow appearance="profile" label="Reset password" icon="key-outline" onPress={handleResetPassword} busy={accountBusy || sendingReset} />
          </View>
        ) : null}
        <View style={[styles.settingsGroup, { marginTop: 12 }]}>
          <ActionRow appearance="profile" label="Sign out" icon="log-out-outline" onPress={handleSignOut} busy={accountBusy} />
        </View>
        <View style={[styles.settingsGroup, { marginTop: 12 }]}>
          <ActionRow appearance="profile" label="Delete account" icon="trash-outline" onPress={handleDeleteAccount} destructive busy={accountBusy} />
        </View>
        <Text style={styles.settingsFootnote}>Account deletion is permanent. You’ll review what happens before confirming.</Text>
      </> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  settingsEmailRow: { minHeight: 56, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, backgroundColor: colors.white },
  settingsGroup: { marginHorizontal: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', backgroundColor: colors.white },
  settingsFootnote: { marginHorizontal: 24, marginTop: 12, fontSize: 12, lineHeight: 18, color: colors.muted },
  container: { flex: 1, backgroundColor: colors.mist },
  activityTabs: { marginHorizontal: 20, marginTop: 16, marginBottom: 8 },
  activityHeading: { marginHorizontal: 20, marginTop: 16, marginBottom: 12, color: colors.ink, fontSize: 20, lineHeight: 25, fontFamily: fonts.heading },
  overviewContainer: { backgroundColor: colors.white },
  overviewActions: { marginHorizontal: 20, marginTop: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.line },
  continueCleanupCard: {
    marginHorizontal: 20,
    marginTop: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.white,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  // Website account page: the profile and the rank read as one page, not two boxed cards.
  identity: { marginHorizontal: 20, marginTop: 20, marginBottom: 24, backgroundColor: colors.white },
  identityAvatar: { alignSelf: 'flex-start' },
  identityCounts: { marginTop: 14, color: colors.body, fontSize: 15 },
  identityCountValue: { color: colors.ink, fontSize: 17, fontWeight: '900' },
  identityTop: { flexDirection: 'row', alignItems: 'center' },
  identityCopy: { flex: 1, minWidth: 0, marginLeft: 16 },
  name: { color: colors.ink, fontSize: 22, lineHeight: 27, fontFamily: fonts.heading },
  username: { marginTop: 2, color: colors.muted, fontSize: 14 },
  locationRow: { marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 4 },
  location: { color: colors.muted, fontSize: 14 },
  bio: { marginTop: 16, color: colors.body, fontSize: 14, lineHeight: 21 },
  joinedRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  joined: { flexShrink: 1, color: colors.muted, fontSize: 14, lineHeight: 19 },
  headerEditButtonContainer: { paddingRight: 16, justifyContent: 'flex-end' },
  bellBadge: { position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white, backgroundColor: colors.severityHigh },
  bellBadgeText: { color: colors.white, fontSize: 10, fontWeight: '800' },
  headerEditButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  rankPanel: { marginHorizontal: 20, backgroundColor: colors.white },
  howRow: { alignSelf: 'stretch', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white },
  howText: { flex: 1, color: colors.primaryDark, fontSize: 14, fontWeight: '800' },
  card: { marginHorizontal: 20, overflow: 'hidden', borderRadius: 18, backgroundColor: colors.white },
  activityList: { marginTop: 16, borderWidth: 1, borderColor: colors.line },
  showAll: { borderTopWidth: 1, borderTopColor: colors.edge },
  paymentCard: { borderWidth: 1, borderColor: colors.line, borderRadius: 18 },
  totals: { marginTop: 16, flexDirection: 'row', alignItems: 'stretch', paddingVertical: 14 },
  total: { flex: 1, alignItems: 'center', gap: 4, paddingHorizontal: 10 },
  totalLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  totalLabel: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  totalAmount: { color: colors.ink, fontSize: 26, lineHeight: 31, fontFamily: fonts.heading },
  totalNote: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  totalDivider: { width: 1, backgroundColor: colors.line },
  paymentsPrompt: { marginTop: 12 },
  overviewPrompt: { marginTop: 4, marginBottom: 12 },
  // Money is waiting: the yellow of the fund, with the reporter's dragonfly.
  payoutPrompt: { marginHorizontal: 20, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12, borderRadius: 18, borderWidth: 1, borderBottomWidth: 4, borderColor: colors.yellowBorder, backgroundColor: colors.yellowPale },
  payoutPromptCopy: { flex: 1, minWidth: 0, gap: 2 },
  payoutPromptTitle: { color: colors.fundInk, fontSize: 16, lineHeight: 21, fontFamily: fonts.heading },
  payoutPromptLine: { color: colors.body, fontSize: 14, lineHeight: 19 },
  // Payout status: coloured icon and words on white, as on the website.
  stripeConnectionRow: { minHeight: 60, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.white },
  stripeConnectionText: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  stripeConnectionDetail: { fontSize: 12, fontWeight: '800' },
  emailLabel: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  emailText: { flexShrink: 1, color: colors.muted, fontSize: 15, fontWeight: '700' },
  // Nothing-yet cards: a bug and a heading, no explanation.
  quietEmpty: { minHeight: 0, paddingVertical: 26 },
  paymentsTrust: { marginTop: 12, marginBottom: 4, marginHorizontal: 24, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  paymentsTrustText: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 19 },
  signedOutContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: colors.white },
  signedOutTitle: { marginTop: 20, color: colors.ink, fontSize: 24, fontFamily: fonts.heading, textAlign: 'center' },
  signedOutText: { maxWidth: 360, marginTop: 10, color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  primaryButton: { width: '100%', maxWidth: 390, marginTop: 24 },
  signedOutSupport: { alignSelf: 'stretch', marginTop: 28, borderRadius: 18, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', backgroundColor: colors.white },
});
