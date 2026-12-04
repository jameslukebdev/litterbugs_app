import { reportEstimate } from '@litterbugs/report-contract';
import { ImageResponse } from 'next/og';

import { publicReportSearchTitle } from '@/lib/public-report-content';
import { loadPublicReportShare } from '@/lib/public-report-share';
import { loadSocialCardLogo } from '@/lib/social-card-logo';

const fallbackAlt = 'Litterbugs community cleanup report';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One image per report, described by its own title, status and town instead of a shared generic line. */
export async function generateImageMetadata({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params;
  const report = await loadPublicReportShare(id, 'linked').catch(() => null);
  return [{ id: 'card', size, contentType, alt: report ? `${publicReportSearchTitle(report)} | Litterbugs` : fallbackAlt }];
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = await loadPublicReportShare(id);
  if (!report) return new Response('Report not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  const completed = report?.state === 'completed';
  const logoSource = await loadSocialCardLogo();
  const images = (completed
    ? [{ url: report.beforePhotoUrl, label: 'BEFORE' }, { url: report.afterPhotoUrl, label: 'AFTER' }]
    : [{ url: report.beforePhotoUrl, label: 'REPORT PHOTO' }]).filter(photo => Boolean(photo.url));

  return new ImageResponse(
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      color: '#17201a',
      background: completed
        ? 'linear-gradient(135deg, #dff2e1 0%, #f7fbf7 60%, #e6d8ef 100%)'
        : 'linear-gradient(135deg, #f4e1f8 0%, #fff 58%, #fde7dd 100%)',
      fontFamily: 'Arial, sans-serif',
      padding: 48,
    }}>
      <div style={{ width: '55%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', paddingRight: 42 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <img src={logoSource as string} alt="Litterbugs" width={132} height={86} style={{ objectFit: 'contain' }} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ color: '#5d6b62', fontSize: 17 }}>Community Cleanup</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <span style={{ color: completed ? '#2f7d32' : '#b448cf', fontSize: 22, fontWeight: 900, letterSpacing: 1.5 }}>
            {report?.state === 'expired' ? 'REPORT EXPIRED' : completed
              ? 'CLEANUP COMPLETE'
              : report?.state === 'in_progress'
                ? 'CLEANUP IN PROGRESS'
              : report?.rewardCents && report.rewardCents > 0
                ? `$${(report.rewardCents / 100).toFixed(2)} CLEANUP REWARD`
                : 'VOLUNTEER CLEANUP NEEDED'}
          </span>
          <span style={{ fontSize: 52, fontWeight: 900, lineHeight: 1.02, letterSpacing: -2 }}>
            {report?.title || 'Litterbugs Report'}
          </span>
          <span style={{ color: '#536159', fontSize: 24 }}>
            {report?.generalLocation || 'View this community report in Litterbugs'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 12, color: '#fff', fontSize: 19, fontWeight: 800 }}>
          {completed && report?.cleanerName ? <span style={{ padding: '10px 16px', borderRadius: 999, background: '#2f7d32' }}>Cleaned by {report.cleanerName}</span> : null}
          {!completed && report?.state !== 'expired' && report?.severity ? <span style={{ padding: '10px 16px', borderRadius: 999, background: '#d44c42' }}>{reportEstimate({ plan: report.cleanupPlan, severity: report.severity, litterTypes: report.litterTypes }).label}</span> : null}
        </div>
      </div>

      <div style={{ width: '45%', height: '100%', display: 'flex', gap: 10 }}>
        {images.length ? images.map(photo => (
          <div key={photo.label} style={{ position: 'relative', flex: 1, display: 'flex', overflow: 'hidden', borderRadius: 28, background: '#dfe7e0', boxShadow: '0 18px 48px rgba(23, 32, 26, .18)' }}>
            <img src={photo.url!} alt={photo.label} width="100%" height="100%" style={{ objectFit: 'cover' }} />
            {completed ? (
              <span style={{ position: 'absolute', left: 16, bottom: 16, padding: '8px 12px', borderRadius: 999, color: '#17201a', background: 'rgba(255,255,255,.92)', fontSize: 15, fontWeight: 900 }}>
                {photo.label}
              </span>
            ) : null}
          </div>
        )) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 28, background: completed ? '#dff2e1' : '#f4e1f8' }}>
            <img src={logoSource as string} alt="Litterbugs" width={250} height={164} style={{ objectFit: 'contain' }} />
          </div>
        )}
      </div>
    </div>,
    { ...size, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
