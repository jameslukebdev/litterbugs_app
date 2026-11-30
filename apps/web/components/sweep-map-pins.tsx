'use client';

import { useEffect, type RefObject } from 'react';
import { bagsLabel, routePoints, sweepDuration, sweepMinutes, sweepNodes, sweepPath, type MapSweep } from '@/lib/sweeps';
import styles from './sweep-map-pins.module.css';

const CENTIPEDE = '/brand/bugs/centipede.svg';

/**
 * Street sweeps from the last 30 days as small centipede pins beside the report pins. Each opens its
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
      bug.src = CENTIPEDE;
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
    // Each sweep's photos and cleaned reports as small dots on its route; they open the sweep too.
    const dots = sweeps.flatMap(sweep => sweepNodes(sweep.nodes).filter(node => node.kind !== 'bag').flatMap(node => {
      const dot = document.createElement('span');
      dot.className = node.kind === 'report' ? styles.reportDot : styles.photoDot;
      try {
        const marker = new Marker({ map, position: { lat: node.lat, lng: node.lng }, title: `${sweep.street}: ${node.kind === 'report' ? 'report cleaned' : 'photo'}`, gmpClickable: true, zIndex: 1 });
        marker.append(dot);
        marker.addEventListener('gmp-click', () => { window.location.assign(sweepPath(sweep.id)); });
        return [marker];
      } catch {
        return [];
      }
    }));
    // Every sweep with a route draws it in teal.
    const lines = sweeps.flatMap(sweep => {
      const path = routePoints(sweep.route);
      if (path.length < 2) return [];
      const line = new google.maps.Polyline({ map, path, strokeColor: '#23866d', strokeOpacity: 0.85, strokeWeight: 4, clickable: true, zIndex: 1 });
      line.addListener('click', () => { window.location.assign(sweepPath(sweep.id)); });
      return [line];
    });
    return () => { [...markers, ...dots].forEach(marker => { marker.map = null; }); lines.forEach(line => line.setMap(null)); };
  }, [ready, mapRef, markerRef, sweeps]);
  return null;
}
