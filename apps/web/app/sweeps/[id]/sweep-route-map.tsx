'use client';

import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { useEffect, useRef, useState } from 'react';
import { getGoogleMapsKey, getGoogleMapsMapId } from '@/lib/env';
import { routePoints, splitHiddenEnds } from '@/lib/sweeps';
import styles from '../sweeps.module.css';

const SWEEP_LINE = '#23866d';
const HIDDEN = '#b8b5c4';

/**
 * The route of an app-recorded sweep, in teal. Visitors are only ever sent the shared middle; the
 * owner also sees the private first and last 200 m in grey.
 */
export function SweepRouteMap({ route, owner, label }: { route: unknown; owner: boolean; label: string }) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const points = routePoints(route);
    const key = getGoogleMapsKey();
    if (!element.current || points.length < 2 || !key) return;
    let cancelled = false;
    (async () => {
      try {
        if (typeof google === 'undefined' || !google.maps?.importLibrary) setOptions({ key, v: 'weekly', authReferrerPolicy: 'origin' });
        const { Map, Polyline } = await importLibrary('maps');
        if (cancelled || !element.current) return;
        const map = new Map(element.current, {
          mapId: getGoogleMapsMapId() || undefined, disableDefaultUI: true, gestureHandling: 'cooperative', clickableIcons: false,
        });
        const bounds = new google.maps.LatLngBounds();
        points.forEach(point => bounds.extend(point));
        map.fitBounds(bounds, 32);
        const parts = owner ? splitHiddenEnds(points) : { start: [], middle: points, end: [] };
        for (const [path, color] of [[parts.start, HIDDEN], [parts.end, HIDDEN], [parts.middle, SWEEP_LINE]] as const) {
          if (path.length > 1) new Polyline({ map, path, strokeColor: color, strokeWeight: 5, strokeOpacity: 1 });
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [route, owner]);
  if (routePoints(route).length < 2 || failed) return null;
  return <figure className={styles.routeFigure}>
    <div ref={element} className={styles.routeMap} role="img" aria-label={label} />
    {owner && <figcaption className={styles.routeLegend}><span aria-hidden="true" />Only you see the grey ends</figcaption>}
  </figure>;
}
