'use client';

import { distanceRegion, resultRegion, distanceSearch } from '@litterbugs/report-contract';
import { setOriginParam } from '@/lib/discovery-memory';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { IoCloseOutline, IoSearchOutline } from 'react-icons/io5';
import { createClient } from '@/lib/supabase/client';
import { realUserId } from '@/lib/report-access';
import { reportPreferenceSync } from '@/lib/synced-report-preferences';
import { PlaceSearch } from './place-search';
import type { SearchPlace } from '@/lib/place-geography';
import styles from './header-area-search.module.css';

function mapDestination(place: SearchPlace) {
  const query = new URLSearchParams({ view: 'map', browse: '1', area: place.id,
    lat: String(place.latitude), lng: String(place.longitude), zoom: '12' });
  return `/map?${query}`;
}

export function HeaderAreaSearch({ open, onOpenChange, label }: { label?: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [preferences,setPreferences] = useState<{owner:string; hidden:Set<string>} | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const client = createClient();
    const { data } = client.auth.onAuthStateChange((_event,session) => {
      const owner = realUserId(session?.user) ?? 'guest';
      void reportPreferenceSync.load(owner).then(value => {
        if (live) setPreferences({owner, hidden:new Set(value.preferences.hidden)});
      }).catch(() => {});
    });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('input')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, onOpenChange]);
  function close() { onOpenChange(false); trigger.current?.focus(); }
  return <div ref={root} className={label ? styles.inlineRoot : styles.root}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onOpenChange(false); }}
    onKeyDown={event => {
      if (event.key === 'Escape' && (event.target as HTMLElement).getAttribute('aria-expanded') !== 'true') { event.preventDefault(); close(); }
    }}>
    <button ref={trigger} type="button" className={label ? styles.inlineTrigger : styles.trigger} aria-label={label || "Search reports or places"} title={label || "Search reports or places"} aria-expanded={open} aria-controls={id}
      onClick={() => onOpenChange(!open)}><IoSearchOutline aria-hidden="true" />{label}</button>
    {open && <div id={id} className={styles.panel} role="region" aria-label="Map search">
      <PlaceSearch selected={null} hidden={preferences?.hidden} owner={preferences?.owner}
        onReport={id => { onOpenChange(false); router.push('/map?report='+encodeURIComponent(id)); }}
        onQuery={(query, matches, origin) => {
          const params = new URLSearchParams({view:'map', browse:'1', q:query});
          const distance = distanceSearch(query);
          const region = origin && distance ? distanceRegion(origin,distance.miles) : resultRegion(matches);
          if (origin) setOriginParam(params,query,origin.latitude+','+origin.longitude);
          if (region) {
            params.set('lat',String(Number(region.latitude.toFixed(3)))); params.set('lng',String(Number(region.longitude.toFixed(3))));
            params.set('zoom',String(Math.max(3,Math.min(15,Math.floor(Math.log2(240/Math.max(region.latitudeDelta,region.longitudeDelta)))))));
          }
          onOpenChange(false); router.push('/map?'+params);
        }} onSelect={place => { onOpenChange(false); router.push(mapDestination(place)); }} onClear={() => {}} />
      <button type="button" className={styles.close} aria-label="Close area search" onClick={close}><IoCloseOutline aria-hidden="true" /></button>
    </div>}
  </div>;
}
