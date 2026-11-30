'use client';

import { useEffect, type RefObject } from 'react';
import { bagsLabel, routePoints, sweepDuration, sweepMinutes, sweepPath, type MapSweep } from '@/lib/sweeps';
import styles from './sweep-map-pins.module.css';

const BUTTERFLY = '/brand/bugs/butterfly.png';

/**
 * Street sweeps from the last 30 days as small butterfly pins beside the report pins. Each opens its
 * sweep page. Kept apart from the report markers so report clustering and filters are untouched.
 */
export function SweepMapPins({ ready, mapRef, markerRef, sweeps }: {
  ready: boolean;
  mapRef: RefObject<google.maps.Map | null>;
  markerRef: RefObject<typeof google.maps.marker.AdvancedMarkerElement | null>;
  sweeps: readonly MapSweep[];
}) {
  useEffect(() => {
    const map = mapRef.current;
    const Marker = markerRef.current;
    if (!ready || !map || !Marker || !sweeps.length) return;
    const markers = sweeps.flatMap(sweep => {
      const label = `${sweep.name} swept ${sweep.street} · ${sweepDuration(sweepMinutes(sweep.started_at, sweep.ended_at))} · ${bagsLabel(sweep.bags)}`;
      const glyph = document.createElement('span');
      glyph.className = styles.pin;
      const bug = document.createElement('img');
      bug.src = BUTTERFLY;
      bug.alt = '';
      glyph.append(bug);
      try {
        const marker = new Marker({ map, position: { lat: sweep.latitude, lng: sweep.longitude }, title: label, gmpClickable: true, zIndex: 1 });
        marker.append(glyph);
        marker.addEventListener('gmp-click', () => { window.location.assign(sweepPath(sweep.id)); });
        return [marker];
      } catch {
        return [];
      }
    });
    // App-recorded sweeps also draw their shared route in plum.
    const lines = sweeps.flatMap(sweep => {
      const path = routePoints(sweep.route);
      if (path.length < 2) return [];
      const line = new google.maps.Polyline({ map, path, strokeColor: '#783398', strokeOpacity: 0.85, strokeWeight: 4, clickable: true, zIndex: 1 });
      line.addListener('click', () => { window.location.assign(sweepPath(sweep.id)); });
      return [line];
    });
    return () => { markers.forEach(marker => { marker.map = null; }); lines.forEach(line => line.setMap(null)); };
  }, [ready, mapRef, markerRef, sweeps]);
  return null;
}
