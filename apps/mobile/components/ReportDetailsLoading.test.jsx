import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('react-native', () => {
  const Box = ({ children, accessibilityLabel }) => <div aria-label={accessibilityLabel}>{children}</div>;
  return { StyleSheet: { create: value => value }, Modal: Box, View: Box, Text: Box, TouchableOpacity: Box, ScrollView: Box, ActivityIndicator: () => null, Image: () => null, Linking: {}, Alert: {}, Platform: { OS: 'android' } };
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

describe('completed report loading layout', () => {
  const state = {
    detailsOpen: true, selectedReport: { id: 'a', title: 'Clean road', cleanup_state: 'completed', litter_types: [] },
    insets: { top: 20, bottom: 0 }, reportPhotoUrls: [], completedCleanupImpactLoading: true,
  };
  it('keeps Back to map available without showing content that the arriving story would push down', () => {
    const html = renderToStaticMarkup(<ReportDetailsSheet state={state} actions={{}} />);
    expect(html).toContain('Back to map');
    expect(html).toContain('Loading cleanup…');
    expect(html).not.toContain('Original photos');
    expect(html).not.toContain('Clean road');
  });
  it('renders custom and preset litter, site conditions, and the full written description', () => {
    const selectedReport = { ...state.selectedReport, litter_types: ['Cans'], types: 'Fishing line', notes_presets: ['Scattered'], notes_other: 'Along the path, near the trees.' };
    const html = renderToStaticMarkup(<ReportDetailsSheet state={{ ...state, selectedReport, completedCleanupImpactLoading: false, completedCleanupImpact: {} }} actions={{}} />);
    for (const text of ['Litter', 'Cans', 'Fishing line', 'Notes', 'Scattered', 'Details', selectedReport.notes_other]) {
      expect(html).toContain('>' + text + '<');
    }
    expect(html).toContain('Find reports tagged Fishing line');
    expect(html).toContain('Find reports tagged Cans');
    expect(html).not.toContain('Find reports tagged Scattered');
    expect(html).not.toContain('Additional information');
  });
  it('reveals the cleanup story before the original photos when ready', () => {
    const html = renderToStaticMarkup(<ReportDetailsSheet state={{ ...state, completedCleanupImpactLoading: false, completedCleanupImpact: {} }} actions={{}} />);
    expect(html.indexOf('Cleanup story')).toBeGreaterThan(-1);
    expect(html.indexOf('Original photos')).toBeGreaterThan(html.indexOf('Cleanup story'));
    expect(html).toContain('Clean road');
    expect(html).not.toContain('Loading cleanup…');
  });
});
