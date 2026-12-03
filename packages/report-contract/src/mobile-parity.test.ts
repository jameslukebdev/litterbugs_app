import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  FALLBACK_MAP_CENTER,
  LITTER_OPTIONS,
  MAX_REPORT_NOTES_LENGTH,
  MAX_REPORT_PHOTOS,
  MAX_REPORT_TITLE_LENGTH,
  NOTE_OPTIONS,
  REPORT_STEPS,
  SEVERITY_LEVELS,
} from './report';

const mobileSource = readFileSync(
  new URL('../../../apps/mobile/MapScreen.js', import.meta.url),
  'utf8',
);
const mobileReportsSource = readFileSync(
  new URL('../../../apps/mobile/lib/reports.js', import.meta.url),
  'utf8',
);
const mobileReportPhotoSource = readFileSync(
  new URL('../../../apps/mobile/lib/reportPhotoSelection.js', import.meta.url),
  'utf8',
);
const mobileWizardSource = readFileSync(
  new URL('../../../apps/mobile/components/ReportWizardSteps.jsx', import.meta.url),
  'utf8',
);

// The mobile form options were extracted from MapScreen.
const mobileOptions = await import(new URL('../../../apps/mobile/lib/reportOptions.js', import.meta.url).href);

describe('mobile report parity', () => {
  it('keeps the five report stages aligned with Luke’s mobile flow', () => {
    expect(mobileOptions.REPORT_STEPS).toEqual(REPORT_STEPS);
  });
  it('keeps the web fallback map center aligned with mobile', () => {
    const fallbackMatch = mobileReportsSource.match(
      /export const DEFAULT_MAP_REGION = Object\.freeze\(\{([\s\S]*?)\}\);/,
    );
    expect(fallbackMatch).not.toBeNull();
    const fallbackBlock = fallbackMatch?.[1] ?? '';
    const latitude = Number(fallbackBlock.match(/latitude:\s*(-?\d+(?:\.\d+)?)/)?.[1]);
    const longitude = Number(fallbackBlock.match(/longitude:\s*(-?\d+(?:\.\d+)?)/)?.[1]);

    expect(FALLBACK_MAP_CENTER).toEqual({ latitude, longitude });
  });

  it('keeps persisted option sets aligned across the separate web and mobile wizards', () => {
    expect(mobileOptions.LITTER_OPTIONS.map((item: { label: string }) => item.label)).toEqual(LITTER_OPTIONS);
    expect(mobileOptions.NOTES_OPTIONS.map((item: { label: string }) => item.label)).toEqual(NOTE_OPTIONS);
    expect(mobileWizardSource).toContain('SEVERITY_LEVELS.map(');
    expect(SEVERITY_LEVELS).toEqual(['Low', 'Medium', 'High']);
  });

  it('keeps mobile limits aligned and supports bounded report-photo replacement', () => {
    // Both clients keep the same report evidence limits.
    expect(MAX_REPORT_PHOTOS).toBe(3);
    expect(mobileReportPhotoSource).toContain('export const MAX_REPORT_PHOTOS = 3;');
    expect(mobileReportPhotoSource).toContain(
      'const allowsMultipleSelection = nativePhotoOptimizationAvailable && remainingSlots > 1'
    );
    expect(mobileReportPhotoSource).toContain(
      'selectionLimit: allowsMultipleSelection ? remainingSlots : 1'
    );
    expect(mobileReportPhotoSource).toContain('.slice(0, MAX_REPORT_PHOTOS)');
    expect(mobileSource).toContain('mergeReportPhotoUris(prev.photos, preparedAssets)');
    expect(MAX_REPORT_TITLE_LENGTH).toBe(80);
    expect(mobileWizardSource).toContain('maxLength={80}');
    expect(MAX_REPORT_NOTES_LENGTH).toBe(500);
    expect(mobileWizardSource).toContain('maxLength={500}');
    expect(mobileWizardSource).toContain('accessibilityLabel="Choose replacement report photos"');
    expect(mobileSource).toContain('{ photo_paths: replacementPhotoPaths }');
    const uploadSource = readFileSync(new URL('../../../apps/mobile/lib/uploadReportPhotos.js', import.meta.url), 'utf8');
    expect(uploadSource).toContain('photoBytes.byteLength > 5 * 1024 * 1024');
  });
});
