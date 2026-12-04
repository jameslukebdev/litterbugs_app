// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const alert = vi.fn();
const captureGuardedError = vi.fn();
vi.mock('react-native', () => {
  const Box = ({ children, accessibilityLabel }) => <div aria-label={accessibilityLabel}>{children}</div>;
  return { StyleSheet: { create: value => value }, Modal: Box, View: Box, Text: Box, TouchableOpacity: Box, ScrollView: Box, ActivityIndicator: () => null, Image: () => null, Linking: {}, Alert: { alert: (...args) => alert(...args) }, Platform: { OS: 'ios' } };
});
vi.mock('../lib/analytics', () => ({ captureGuardedError: (...args) => captureGuardedError(...args) }));
// Stand-in for any future render bug inside the sheet.
vi.mock('./CleanupSize', () => ({ CleanupSizePanel: () => { throw new TypeError("Cannot read property 'cleanup_plan' of null"); }, CleanupPlanLine: () => null }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../styles/MapScreen.styles', () => ({ default: {} }));
vi.mock('../CompletedCleanupStory', () => ({ default: () => null }));
vi.mock('./ReportPhotoGallery', () => ({ default: () => null }));
vi.mock('./ReportIssueActions', () => ({ default: () => null }));
vi.mock('../lib/cleanupIssues', () => ({ canEditReportContent: () => false }));
vi.mock('./ReportSiteActivity', () => ({ default: () => null }));
vi.mock('./ContributionSupporters', () => ({ default: () => null }));
vi.mock('./LeaveTipButton', () => ({ default: () => null }));
vi.mock('../ReporterIdentity', () => ({ default: () => null }));
vi.mock('./LoadingBee', () => ({ default: () => null }));
vi.mock('./FlowDone', () => ({ FlowDoneHost: () => null, showFlowDone: vi.fn() }));
vi.mock('./SlideUp', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../CompactRankBadge', () => ({ default: () => null }));
vi.mock('../ProfileAvatar', () => ({ default: () => null }));
vi.mock('../ReportShareSheet', () => ({ default: () => null }));
vi.mock('../BrandedLoadingState', () => ({ default: () => null, LoadingButtonContent: () => null }));
vi.mock('../lib/funding', () => ({ formatUsd: () => '$0.00' }));
vi.mock('../lib/reportSharing', () => ({ reportShareActionLabel: () => 'Share report' }));
vi.mock('../lib/reportWithdrawal', () => ({ withdrawOwnReport: vi.fn(), reportWithdrawalErrorMessage: vi.fn() }));
import ReportDetailsSheet from './ReportDetailsSheet';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let container;
let root;
beforeEach(() => {
  alert.mockClear();
  captureGuardedError.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container, { onCaughtError: () => {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const baseState = { insets: { top: 20, bottom: 0 }, reportPhotoUrls: [] };

describe('report sheet crash guard', () => {
  it('closes the sheet and tells the person when an open report fails to render', () => {
    const closeReportDetails = vi.fn();
    const state = { ...baseState, detailsOpen: true, selectedReport: { id: 'r1', cleanup_state: 'available' } };
    act(() => root.render(<ReportDetailsSheet state={state} actions={{ closeReportDetails }} />));
    expect(container.textContent).not.toContain('Back to map');
    expect(closeReportDetails).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('This report couldn’t open', expect.any(String));
    expect(captureGuardedError).toHaveBeenCalledWith(expect.any(TypeError), expect.objectContaining({ guard: 'report_details' }));
  });

  it('stays silent when the failure happens while the sheet is closing', () => {
    const closeReportDetails = vi.fn();
    const state = { ...baseState, detailsOpen: false, selectedReport: { id: 'r1', cleanup_state: 'available' } };
    act(() => root.render(<ReportDetailsSheet state={state} actions={{ closeReportDetails }} />));
    expect(closeReportDetails).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    expect(captureGuardedError).toHaveBeenCalledTimes(1);
  });
});
