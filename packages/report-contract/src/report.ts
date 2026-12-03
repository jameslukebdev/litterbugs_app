import type { Report, ReportInsert, ReportUpdate } from './database.types';

export const REPORT_STEPS = [
  'Photos',
  'Type of litter',
  'Size',
  'Site conditions',
  'Review',
] as const;

export const NEARBY_REPORT_DISTANCE_MILES = 10;
export const MAX_REPORT_DISTANCE_MILES = 50;
export const MAX_REPORT_PHOTOS = 3;
export const MAX_REPORT_TITLE_LENGTH = 80;
export const MAX_REPORT_NOTES_LENGTH = 500;
export const FALLBACK_MAP_CENTER = { latitude: 39.8283, longitude: -98.5795 } as const;

export const LITTER_OPTIONS = [
  'Takeout cups',
  'Bottles',
  'Cans',
  'Paper products',
  'Food wrappers',
  'Fast food bags',
  'Plastic bags',
  'Trash bags',
  'PPE',
  'Construction debris',
  'Furniture',
  'Strewn plastic',
  'Textiles',
  'Pet waste',
  'Tires',
  'Vehicular debris',
] as const;

export const NOTE_OPTIONS = [
  'Scattered',
  'In a pile',
  'Bagged but left',
  'Near roadside',
  'In Public Park',
  'In ditch',
  'Along trail',
  'Near waterway',
  'Blocking path',
  'Broken glass',
  'Hard to access',
  'Use Caution',
] as const;

export const SEVERITY_LEVELS = ['Low', 'Medium', 'High'] as const;

export type Severity = (typeof SEVERITY_LEVELS)[number];
export const CLEANUP_SIZES = {
  Low: { level: 'Low', name: 'Solo', icon: 'person-outline', time: '~20 min', spokenTime: 'about 20 minutes', range: 'under 30 min', people: '1', bags: '1–2' },
  Medium: { level: 'Medium', name: 'Pair', icon: 'people-outline', time: '~1 hr', spokenTime: 'about 1 hour', range: '30 min–2 hrs', people: '2', bags: '3–5' },
  High: { level: 'High', name: 'Crew', icon: 'people', time: '2+ hrs', spokenTime: '2 or more hours', range: '2 hrs or more', people: '3+', bags: '6+' },
} as const;

export function cleanupSize(severity?: string | null) {
  const level = SEVERITY_LEVELS.find(value => value.toLowerCase() === severity?.trim().toLowerCase()) ?? 'Medium';
  const size = CLEANUP_SIZES[level];
  const peopleLabel = size.people + (size.people === '1' ? ' person' : ' people');
  const label = size.name + ' · ' + size.time;
  const accessibleLabel = size.name + ': ' + size.spokenTime + ', ' + peopleLabel.replace('+', ' or more')
    + ', ' + size.bags.replace('–', ' to ').replace('+', ' or more') + ' bags';
  return { ...size, peopleLabel, label, accessibleLabel };
}

export const HEAVY_LITTER = ['Furniture', 'Tires', 'Construction debris'] as const;
export function heavyLitterTypes(types?: readonly string[] | null) {
  return HEAVY_LITTER.filter(item => types?.some(type => type.trim().toLowerCase() === item.toLowerCase()));
}
export function needsTruck(report: { litter_types?: readonly string[] | null }) {
  return heavyLitterTypes(report.litter_types).length > 0;
}

export type Coordinates = { latitude: number; longitude: number };
export type MappableReport = Report & { latitude: number; longitude: number; completedRewardCents?: number | null };

export function hasReportCoordinates(report: Report): report is MappableReport {
  return typeof report.latitude === 'number' && typeof report.longitude === 'number';
}

export type ReportDraft = {
  title: string;
  selectedTypes: string[];
  types: string;
  photos: File[];
  severity: Severity | '';
  selectedNotes: string[];
  notes: string;
};

export const EMPTY_REPORT_DRAFT: ReportDraft = {
  title: '',
  selectedTypes: [],
  types: '',
  photos: [],
  severity: '',
  selectedNotes: [],
  notes: '',
};

export type ReportDraftErrors = Partial<Record<'types' | 'severity' | 'title' | 'notes', string>>;

export function validateReportDraft(draft: ReportDraft): ReportDraftErrors {
  const errors: ReportDraftErrors = {};

  if (!draft.selectedTypes.length && !draft.types.trim()) {
    errors.types = 'Select at least one litter type to continue.';
  }
  if (!draft.severity) {
    errors.severity = 'Choose a cleanup size to continue.';
  }
  if (draft.title.trim().length > MAX_REPORT_TITLE_LENGTH) {
    errors.title = `Use ${MAX_REPORT_TITLE_LENGTH} characters or fewer.`;
  }
  if (draft.notes.trim().length > MAX_REPORT_NOTES_LENGTH) {
    errors.notes = `Use ${MAX_REPORT_NOTES_LENGTH} characters or fewer.`;
  }

  return errors;
}

export function reportInsertFromDraft(
  draft: ReportDraft,
  coordinates: Coordinates,
  userId: string,
): ReportInsert {
  return {
    title: draft.title.trim() || 'Litter Report',
    litter_types: draft.selectedTypes.length ? draft.selectedTypes : null,
    types: draft.types.trim() || null,
    notes_presets: draft.selectedNotes.length ? draft.selectedNotes : null,
    notes_other: draft.notes.trim() || null,
    severity: draft.severity || null,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    user_id: userId,
  };
}

export function reportUpdateFromDraft(draft: ReportDraft): ReportUpdate {
  return {
    title: draft.title.trim() || 'Litter Report',
    litter_types: draft.selectedTypes.length ? draft.selectedTypes : null,
    types: draft.types.trim() || null,
    notes_presets: draft.selectedNotes.length ? draft.selectedNotes : null,
    notes_other: draft.notes.trim() || null,
    severity: draft.severity || null,
  };
}

export function getDistanceMiles(pointA: Coordinates, pointB: Coordinates): number {
  const earthRadiusMiles = 3958.8;
  const toRadians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeA = toRadians(pointA.latitude);
  const latitudeB = toRadians(pointB.latitude);
  const deltaLatitude = latitudeB - latitudeA;
  const deltaLongitude = toRadians(pointB.longitude) - toRadians(pointA.longitude);
  const haversine =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(deltaLongitude / 2) ** 2;

  return earthRadiusMiles * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function isWithinReportDistance(user: Coordinates, report: Coordinates): boolean {
  if (![user, report].every(point => Number.isFinite(point.latitude)
    && Number.isFinite(point.longitude) && Math.abs(point.latitude) <= 90
    && Math.abs(point.longitude) <= 180)) return false;
  return getDistanceMiles(user, report) <= MAX_REPORT_DISTANCE_MILES;
}

export function requiresRemoteReportConfirmation(user: Coordinates, report: Coordinates): boolean {
  const distanceMiles = getDistanceMiles(user, report);
  return distanceMiles > NEARBY_REPORT_DISTANCE_MILES
    && distanceMiles <= MAX_REPORT_DISTANCE_MILES;
}
