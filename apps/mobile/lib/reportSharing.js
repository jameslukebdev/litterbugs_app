import { reportEstimate } from '@litterbugs/report-contract';
const PUBLIC_REPORT_BASE_URL = 'https://litterbugs.app/reports';
export const LITTERBUGS_META_APP_ID = '1477683410862512';
const REPORT_SHARE_IMAGE_MIME_TYPE = 'image/png';
const PNG_SIGNATURE_BASE64 = 'iVBORw0KGgo=';
const SHARE_IMAGE_CACHE_MAX_AGE_MS = 5 * 60 * 1000;

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function truncateText(value, maximumLength = 220) {
  const text = cleanText(value);
  if (text.length <= maximumLength) return text;
  return `${text.slice(0, maximumLength - 1).trimEnd()}…`;
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function cleanerDisplayName(profile) {
  return cleanText(profile?.display_name)
    || (cleanText(profile?.username) ? `@${cleanText(profile.username)}` : '')
    || 'a Litterbugs volunteer';
}

function reportNotes(report) {
  const details = [
    ...(Array.isArray(report?.notes_presets) ? report.notes_presets : []),
    report?.notes_other,
  ].map(cleanText).filter(Boolean);

  return truncateText(details.join(' · '));
}

export function isReportShareable(report, now = new Date()) {
  if (report?.is_sample || report?.cancelled_at || report?.expired_at) return false;
  if (report?.cleanup_state === 'completed') return true;
  // As on the website: a report someone is cleaning can still be shared.
  if (['claimed', 'completion_submitted', 'changes_requested'].includes(report?.cleanup_state)) return true;
  if (report?.cleanup_state !== 'available') return false;
  if (!report?.expires_at) return true;

  const expiresAt = Date.parse(report.expires_at);
  return Number.isFinite(expiresAt) && expiresAt > now.getTime();
}

export async function isInstagramStoriesAvailable({
  platform,
  isPackageInstalled,
  canOpenURL,
}) {
  if (platform === 'android') {
    if (!isPackageInstalled) return false;
    const result = await isPackageInstalled('com.instagram.android');
    return Boolean(result?.isInstalled ?? result);
  }

  if (!canOpenURL) return false;
  return Boolean(await canOpenURL('instagram-stories://share'));
}

export function createReportShareModel({
  report,
  impact = null,
  beforePhotoUrl = null,
  afterPhotoUrl = null,
}) {
  if (!isReportShareable(report)) return null;

  const completed = report.cleanup_state === 'completed';
  const submission = impact?.submission ?? null;
  const attempt = impact?.attempt ?? null;

  return {
    id: String(report.id),
    state: completed ? 'completed' : 'active',
    rewardCents: !completed && report.funding_eligibility === 'eligible' ? Math.max(0, Number(report.funded_amount_cents) || 0) : 0,
    title: cleanText(report.title) || 'Litter Report',
    reportUrl: `${PUBLIC_REPORT_BASE_URL}/${encodeURIComponent(report.id)}`,
    shareImageUrl: `${PUBLIC_REPORT_BASE_URL}/${encodeURIComponent(report.id)}/share-image`,
    generalLocation: 'Open Litterbugs to view the report location',
    cleanupPlan: report.cleanup_plan,
    litterTypes: Array.isArray(report.litter_types) ? report.litter_types : [],
    severity: cleanText(report.severity) || null,
    reportNotes: reportNotes(report) || null,
    cleanerName: completed ? cleanerDisplayName(impact?.cleaner) : null,
    completionDate: completed ? formatDate(attempt?.completed_at) || null : null,
    cleanupDescription: completed ? truncateText(submission?.description) || null : null,
    impact: completed ? {
      bagsOrItemsRemoved: Number.isFinite(Number(submission?.bags_or_items_removed))
        ? Number(submission.bags_or_items_removed)
        : null,
      weightPounds: Number.isFinite(Number(submission?.weight_pounds))
        ? Number(submission.weight_pounds)
        : null,
    } : null,
    photos: {
      before: beforePhotoUrl || null,
      after: completed ? afterPhotoUrl || null : null,
    },
    extensions: {
      funding: null,
    },
  };
}

export function reportShareImageFilename(model) {
  const slug = cleanText(model?.title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const state = model?.state === 'completed' ? 'completed' : 'active';
  const id = cleanText(model?.id).replace(/[^a-z0-9-]/gi, '').slice(0, 18) || 'report';
  return `litterbugs-share-v6-${model?.rewardCents || 0}-${slug || 'cleanup-report'}-${state}-${id}.png`;
}

function responseHeader(headers, name) {
  const match = Object.entries(headers ?? {}).find(
    ([key]) => key.toLowerCase() === name.toLowerCase()
  );
  return match?.[1] ?? null;
}

export async function prepareNativeReportShareImage({
  model,
  cacheDirectory,
  deleteAsync,
  getInfoAsync,
  readAsStringAsync,
  downloadAsync,
  timeoutMs = 20000,
  nowMs = Date.now(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  if (!model?.shareImageUrl || !cacheDirectory || !downloadAsync) return null;

  const destination = `${cacheDirectory.replace(/\/$/, '')}/${reportShareImageFilename(model)}`;

  if (getInfoAsync) {
    const existing = await getInfoAsync(destination);
    if (existing?.exists && Number(existing.size) > 0) {
      const ageMs = nowMs - Number(existing.modificationTime) * 1000;
      const fresh = Number.isFinite(ageMs) && ageMs >= 0 && ageMs < SHARE_IMAGE_CACHE_MAX_AGE_MS;
      try {
        const signature = fresh && readAsStringAsync
          ? await readAsStringAsync(destination, {
            encoding: 'base64',
            position: 0,
            length: 8,
          })
          : null;

        if (fresh && (!readAsStringAsync || signature === PNG_SIGNATURE_BASE64)) return destination;
      } catch {
        // Remove unreadable cache entries and fetch a fresh card below.
      }

      if (deleteAsync) {
        await deleteAsync(destination, { idempotent: true }).catch(() => {});
      }
    }
  }

  let timeoutId;
  try {
    const result = await Promise.race([
      downloadAsync(model.shareImageUrl, destination),
      new Promise((_, reject) => {
        timeoutId = setTimeoutFn(
          () => reject(new Error('report_share_image_timeout')),
          timeoutMs
        );
      }),
    ]);
    const mimeType = cleanText(
      result?.mimeType || responseHeader(result?.headers, 'content-type')
    ).toLowerCase();
    const validStatus = Number(result?.status) >= 200 && Number(result?.status) < 300;
    const validImage = mimeType === REPORT_SHARE_IMAGE_MIME_TYPE;

    if (!validStatus || !validImage) {
      if (deleteAsync) {
        await deleteAsync(result?.uri || destination, { idempotent: true }).catch(() => {});
      }
      throw new Error('report_share_image_invalid_response');
    }

    return result?.uri || destination;
  } finally {
    if (timeoutId !== undefined) clearTimeoutFn(timeoutId);
  }
}

function impactSummary(impact) {
  if (!impact) return '';
  const facts = [];

  if (impact.bagsOrItemsRemoved != null) {
    const amount = impact.bagsOrItemsRemoved;
    facts.push(`${amount} ${amount === 1 ? 'bag/item' : 'bags/items'} removed`);
  }
  if (impact.weightPounds != null) {
    facts.push(`${impact.weightPounds} ${impact.weightPounds === 1 ? 'pound' : 'pounds'} removed`);
  }

  return facts.join(' · ');
}

export function formatReportShareMessage(model, { includeUrl = true } = {}) {
  if (!model) return '';

  const lines = model.state === 'completed'
    ? [
      'Litterbugs · Cleanup complete',
      `“${model.title}” was cleaned by ${model.cleanerName}.`,
      `Location: ${model.generalLocation}`,
      model.completionDate ? `Completed: ${model.completionDate}` : null,
      model.cleanupDescription ? `Cleanup: ${model.cleanupDescription}` : null,
      impactSummary(model.impact) ? `Impact: ${impactSummary(model.impact)}` : null,
    ]
    : [
      'Litterbugs · Cleanup needed',
      model.rewardCents > 0
        ? `“${model.title}” has a $${(model.rewardCents / 100).toFixed(2)} cleanup reward. See the report for details.`
        : `“${model.title}” needs a volunteer cleanup.`,
      `Location: ${model.generalLocation}`,
      model.cleanupPlan || model.severity ? `Cleanup estimate: ${reportEstimate({ plan: model.cleanupPlan, severity: model.severity, litterTypes: model.litterTypes }).full}` : null,
      model.reportNotes ? `Details: ${model.reportNotes}` : null,
    ];

  if (includeUrl) {
    lines.push(
      model.state === 'completed' ? 'See the impact story:' : 'View the report:',
      model.reportUrl
    );
  }

  return lines.filter(Boolean).join('\n');
}

export function createNativeReportShareContent(model, platform, shareImageUri = null) {
  const title = model?.state === 'completed'
    ? 'Litterbugs cleanup complete'
    : 'Litterbugs cleanup needed';

  if (shareImageUri) {
    return {
      title,
      subject: title,
      // General sharing includes the clickable report link alongside the card.
      // Instagram Stories uses its dedicated image-sharing path below.
      message: formatReportShareMessage(model),
      url: shareImageUri,
      type: REPORT_SHARE_IMAGE_MIME_TYPE,
      filename: reportShareImageFilename(model),
      failOnCancel: false,
      useInternalStorage: true,
    };
  }

  if (platform === 'ios') {
    return {
      title,
      message: formatReportShareMessage(model, { includeUrl: false }),
      url: model.reportUrl,
    };
  }

  return {
    title,
    message: formatReportShareMessage(model),
  };
}

export function createNativeReportLinkContent(model, platform) {
  return platform === 'ios'
    ? { title: model.title, url: model.reportUrl }
    : { title: model.title, message: model.reportUrl };
}

export function reportShareActionLabel(report) {
  return report?.cleanup_state === 'completed' ? 'Share Impact' : 'Share';
}

export async function shareReportWithSystemSheet({
  report,
  impact = null,
  beforePhotoUrl = null,
  afterPhotoUrl = null,
  platform,
  share,
  shareImageUri = null,
  dismissedAction = 'dismissedAction',
  linkOnly = false,
}) {
  const model = createReportShareModel({
    report,
    impact,
    beforePhotoUrl,
    afterPhotoUrl,
  });

  if (!model) return { status: 'unavailable', model: null };

  const result = await share(
    linkOnly
      ? createNativeReportLinkContent(model, platform)
      : createNativeReportShareContent(model, platform, shareImageUri),
    { dialogTitle: model.state === 'completed' ? 'Share cleanup impact' : 'Share cleanup report' }
  );

  return {
    status: result?.action === dismissedAction || result?.dismissedAction
      ? 'dismissed'
      : 'shared',
    model,
  };
}

export async function shareReportToInstagramStories({
  report,
  impact = null,
  beforePhotoUrl = null,
  afterPhotoUrl = null,
  shareImageUri,
  shareSingle,
  instagramStoriesSocial,
  appId = LITTERBUGS_META_APP_ID,
}) {
  const model = createReportShareModel({
    report,
    impact,
    beforePhotoUrl,
    afterPhotoUrl,
  });

  if (!model || !shareImageUri || !shareSingle || !instagramStoriesSocial) {
    return { status: 'unavailable', model };
  }

  const result = await shareSingle({
    social: instagramStoriesSocial,
    appId,
    backgroundImage: shareImageUri,
    attributionURL: model.reportUrl,
    linkUrl: model.reportUrl,
    linkText: model.state === 'completed' ? 'See the cleanup impact' : 'View cleanup report',
    backgroundTopColor: '#F8F3FA',
    backgroundBottomColor: '#FFF4EE',
  });

  return {
    status: result?.success === false ? 'dismissed' : 'shared',
    model,
  };
}
