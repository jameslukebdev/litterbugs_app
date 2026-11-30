import { ImageResponse } from 'next/og';

import { loadSocialCardFonts } from '@/lib/social-card-fonts';
import { loadSocialCardLogo } from '@/lib/social-card-logo';
import { encodeRoute, routePoints, routeSvgPath, splitHiddenEnds, sweepDuration, sweepMiles, sweepMinutes } from '@/lib/sweeps';
import { loadSweep } from '@/lib/sweeps-server';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const alt = 'A Litterbugs street sweep';

const MAP = { width: 520, height: 534 };
const GRID = Array.from({ length: 13 }, (_, index) => 22 + index * 44);

/**
 * The real map under the route (Google Static Maps), or null when Google won't draw it, so the card
 * falls back to the drawn route on the mint grid.
 */
async function routeMapImage(points: { lat: number; lng: number }[]) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
  if (!key || points.length < 2) return null;
  const step = Math.max(1, Math.ceil(points.length / 300));
  const route = points.filter((_, index) => index % step === 0 || index === points.length - 1);
  const url = new URL('https://maps.googleapis.com/maps/api/staticmap');
  url.searchParams.set('size', `${MAP.width / 2}x${MAP.height / 2}`);
  url.searchParams.set('scale', '2');
  url.searchParams.append('style', 'feature:poi|visibility:off');
  url.searchParams.append('style', 'feature:transit|visibility:off');
  url.searchParams.set('path', `color:0x23866dff|weight:7|enc:${encodeRoute(route)}`);
  url.searchParams.set('key', key);
  try {
    const response = await fetch(url, { headers: { Referer: 'https://litterbugs.app/' }, signal: AbortSignal.timeout(4000) });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
    return `data:${response.headers.get('content-type')};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

function pathEnds(path: string | null) {
  const pairs = [...(path ?? '').matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(match => [Number(match[1]), Number(match[2])] as const);
  return { start: pairs[0] ?? [0, 0], end: pairs.at(-1) ?? [0, 0] };
}

/** The link preview for a sweep: who swept which street, bags / time / miles, and the shared route. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const sweep = await loadSweep((await params).id).catch(() => null);
  if (!sweep || !['submitted', 'approved'].includes(sweep.status)) {
    return new Response('Sweep not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  // Only the shared middle of the route, even if the owner's own browser asks for the picture.
  const all = routePoints(sweep.route);
  const shared = sweep.is_owner ? splitHiddenEnds(all).middle : all;
  const path = routeSvgPath(shared, MAP.width, MAP.height, 56);
  const map = path ? await routeMapImage(shared) : null;
  const ends = pathEnds(path);
  const logo = await loadSocialCardLogo();
  const photo = sweep.photoUrls.at(-1);
  const first = sweep.name.trim().split(/\s+/)[0] || 'A Litterbug';
  const miles = sweepMiles(sweep.distance_m);
  const stats = [
    { value: String(sweep.bags), label: sweep.bags === 1 ? 'bag' : 'bags' },
    { value: sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at)), label: 'swept' },
    ...(path && miles ? [{ value: miles.replace(' mi', ''), label: 'miles' }] : []),
  ];

  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', padding: 48, gap: 44, background: '#ffffff', color: '#292932', fontFamily: 'Inter' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <img src={logo} alt="Litterbugs" width={150} height={98} style={{ objectFit: 'contain', objectPosition: 'left' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <span style={{ color: '#1f7a63', fontSize: 24, fontWeight: 700 }}>Street sweep{sweep.place_label ? ` · ${sweep.place_label}` : ''}</span>
          <span style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>{first} swept {sweep.street}</span>
          <div style={{ display: 'flex', gap: 40, marginTop: 8 }}>
            {stats.map(stat => <div key={stat.label} style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ color: '#1f7a63', fontSize: 54, fontWeight: 700, lineHeight: 1 }}>{stat.value}</span>
              <span style={{ color: '#686477', fontSize: 22, marginTop: 6 }}>{stat.label}</span>
            </div>)}
          </div>
        </div>
        <span style={{ color: '#686477', fontSize: 22, fontWeight: 700 }}>litterbugs.app</span>
      </div>
      <div style={{ width: MAP.width, height: MAP.height, display: 'flex', overflow: 'hidden', borderRadius: 32, border: '3px solid #8ed7c5', background: '#ecf9f5' }}>
        {map
          ? <img src={map} alt="" width={MAP.width} height={MAP.height} style={{ objectFit: 'cover' }} />
          : path
          ? <svg width={MAP.width} height={MAP.height} viewBox={`0 0 ${MAP.width} ${MAP.height}`}>
            {GRID.map(at => <path key={`v${at}`} d={`M${at} 0 V${MAP.height}`} stroke="#d3efe6" strokeWidth={2} />)}
            {GRID.map(at => <path key={`h${at}`} d={`M0 ${at} H${MAP.width}`} stroke="#d3efe6" strokeWidth={2} />)}
            <path d={path} fill="none" stroke="#ffffff" strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" />
            <path d={path} fill="none" stroke="#23866d" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" />
            {[ends.start, ends.end].map((end, index) => <circle key={index} cx={end[0]} cy={end[1]} r={index ? 15 : 11} fill={index ? '#23866d' : '#ffffff'} stroke={index ? '#ffffff' : '#23866d'} strokeWidth={6} />)}
          </svg>
          : photo ? <img src={photo} alt="" width={MAP.width} height={MAP.height} style={{ objectFit: 'cover' }} /> : null}
      </div>
    </div>,
    { ...size, fonts: await loadSocialCardFonts() },
  );
}
