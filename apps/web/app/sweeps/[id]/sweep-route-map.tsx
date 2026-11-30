'use client';

import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getGoogleMapsKey, getGoogleMapsMapId } from '@/lib/env';
import { routePoints, sweepNodes, type SweepNode } from '@/lib/sweeps';
import styles from '../sweeps.module.css';

const SWEEP_LINE = '#23866d';
const FLOWER = '/brand/bugs/flower.png';
const BAG_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>';

function nodeElement(node: SweepNode, photoUrls: (string | null)[]) {
  const element = document.createElement('span');
  if (node.kind === 'photo') {
    element.className = styles.photoNode;
    const url = photoUrls[node.photo];
    if (url) {
      const image = document.createElement('img');
      image.src = url;
      image.alt = '';
      element.append(image);
    }
    const number = document.createElement('b');
    number.textContent = String(node.photo + 1);
    element.append(number);
  } else if (node.kind === 'bag') {
    element.className = styles.bagNode;
    element.innerHTML = BAG_ICON;
  } else {
    element.className = styles.reportNode;
    const flower = document.createElement('img');
    flower.src = FLOWER;
    flower.alt = '';
    element.append(flower);
  }
  return element;
}

function nodeTitle(node: SweepNode) {
  const time = new Date(node.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return node.kind === 'photo' ? `Photo ${node.photo + 1} · ${time}` : node.kind === 'bag' ? `Bag filled · ${time}` : `Report cleaned · ${time}`;
}

/**
 * The whole route in teal, with its nodes on it: each photo as a small round picture (tap to jump to it),
 * each bag filled, and each report cleaned along the way (tap to open the report).
 */
export function SweepRouteMap({ route, nodes, photoUrls = [], label }: {
  route: unknown; nodes?: unknown; photoUrls?: (string | null)[]; label: string;
}) {
  const router = useRouter();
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
        const mapId = getGoogleMapsMapId();
        const map = new Map(element.current, {
          mapId: mapId || undefined, disableDefaultUI: true, gestureHandling: 'cooperative', clickableIcons: false,
        });
        const bounds = new google.maps.LatLngBounds();
        points.forEach(point => bounds.extend(point));
        map.fitBounds(bounds, 40);
        new Polyline({ map, path: points, strokeColor: SWEEP_LINE, strokeWeight: 5, strokeOpacity: 1 });
        // Nodes need advanced markers, which need a map ID.
        if (!mapId) return;
        const { AdvancedMarkerElement } = await importLibrary('marker');
        if (cancelled) return;
        sweepNodes(nodes).forEach((node, index) => {
          const marker = new AdvancedMarkerElement({
            map, position: { lat: node.lat, lng: node.lng }, title: nodeTitle(node), content: nodeElement(node, photoUrls),
            gmpClickable: node.kind !== 'bag', zIndex: node.kind === 'photo' ? 30 + index : 10 + index,
          });
          if (node.kind === 'photo') {
            marker.addEventListener('gmp-click', () => document.getElementById(`sweep-photo-${node.photo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
          } else if (node.kind === 'report') {
            marker.addEventListener('gmp-click', () => router.push(`/reports/${encodeURIComponent(node.report_id)}`));
          }
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [route, nodes, photoUrls, router]);
  if (routePoints(route).length < 2 || failed) return null;
  return <figure className={styles.routeFigure}>
    <div ref={element} className={styles.routeMap} role="img" aria-label={label} />
  </figure>;
}
