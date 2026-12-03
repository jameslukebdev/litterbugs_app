import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('react-native', () => {
  const Box = ({ children, accessibilityLabel }) => <div aria-label={accessibilityLabel}>{children}</div>;
  // iOS keeps the native modal's children mounted while visible changes to false.
  return { StyleSheet: { create: value => value }, Modal: Box, View: Box, Text: Box, TouchableOpacity: Box, ScrollView: Box, ActivityIndicator: () => null, Image: () => null, Linking: {}, Alert: {}, Platform: { OS: 'ios' } };
});
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../styles/MapScreen.styles', () => ({ default: {} }));
vi.mock('../CompletedCleanupStory', () => ({ default: () => <div>Cleanup story</div> }));
vi.mock('./ReportPhotoGallery', () => ({ default: () => <div>Original photos</div> }));
vi.mock('./ReportIssueActions', () => ({ default: () => null }));
vi.mock('../lib/cleanupIssues', () => ({ canEditReportContent: () => false }));
vi.mock('./ReportSiteActivity', () => ({ default: () => null }));
vi.mock('./ContributionSupporters', () => ({ default: () => null }));
vi.mock('./LeaveTipButton', () => ({ default: () => null }));
vi.mock('../ReporterIdentity', () => ({ default: () => null }));
vi.mock('./LoadingBee', () => ({ default: ({ message }) => <div>{message}</div> }));
vi.mock('./FlowDone', () => ({ FlowDoneHost: () => null, showFlowDone: vi.fn() }));
vi.mock('./SlideUp', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../CompactRankBadge', () => ({ default: () => null }));
vi.mock('../ProfileAvatar', () => ({ default: () => null }));
vi.mock('../ReportShareSheet', () => ({ default: () => null }));
vi.mock('../BrandedLoadingState', () => ({ default: ({ title }) => <div>{title}</div>, LoadingButtonContent: () => null }));
vi.mock('../lib/funding', () => ({ formatUsd: () => '$0.00' }));
vi.mock('../lib/reportSharing', () => ({ reportShareActionLabel: () => 'Share report' }));
vi.mock('../lib/reportWithdrawal', () => ({ withdrawOwnReport: vi.fn(), reportWithdrawalErrorMessage: vi.fn() }));
import ReportDetailsSheet from './ReportDetailsSheet';

describe('iOS report sheet dismissal', () => {
  it('finishes rendering the dismissal frame after the selected report is cleared', () => {
    const state = {
      detailsOpen: false,
      selectedReport: null,
      insets: { top: 20, bottom: 0 },
      reportPhotoUrls: [],
    };
    const html = renderToStaticMarkup(<ReportDetailsSheet state={state} actions={{}} />);
    expect(html).toContain('Back to map');
    expect(html).not.toContain('1 person');
  });
});
