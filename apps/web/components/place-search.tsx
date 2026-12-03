'use client';

import { cleanupSuggestions, searchDropdown, communitySearchOrigin, reportCount, type SearchOrigin, reportTownPlaces, parseCleanupSearch, searchReportSubtitle, type SearchReport } from '@litterbugs/report-contract';
import { useDistanceOrigin } from '@litterbugs/report-contract/use-distance-origin';
import { getBrowserLocation } from '@/lib/geolocation';
import { useSearchReports } from '@litterbugs/report-contract/use-search-reports';
import { createClient } from '@/lib/supabase/client';
import { trackMapDiscovery, reportResultBucket, rememberMapSearchSelection } from '@/lib/website-analytics';
import Image from 'next/image';
import { IoCloseOutline, IoLocationOutline, IoSearchOutline } from 'react-icons/io5';
import { useEffect, useId, useRef, useState } from 'react';
import { createLocationSearch, type LocationSuggestion } from '@/lib/location-suggestions';
import type { Coordinates } from '@litterbugs/report-contract';
import type { SearchPlace } from '@/lib/place-geography';
import styles from './place-search.module.css';

type Suggestion = LocationSuggestion;

export function PlaceSearch({ selected, onSelect, onClear, bias, disabled = false, label, trackingSurface = 'toolbar_search', onReport, onQuery, eligible, hidden, owner, appliedQuery }: { selected: SearchPlace | null; onSelect: (place: SearchPlace) => void; onClear: () => void; bias?: Coordinates | null; disabled?: boolean; label?: string; trackingSurface?: 'toolbar_search' | 'empty_search'; onReport?: (id: string) => void; onQuery?: (query: string, matches: SearchReport[], origin?: SearchOrigin | null) => void; eligible?: (report: SearchReport) => boolean; hidden?: ReadonlySet<string>; owner?: string | null; appliedQuery?: string }) {
  const [provider] = useState(createLocationSearch);
  const inputId = useId();
  const listId = `${inputId}-suggestions`;
  const container = useRef<HTMLElement>(null);
  const [text, setText] = useState('');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const mixed = Boolean(onQuery && onReport);
  const hasQuery = text.trim().length >= 2;
  const { reports, loaded, failed, ready } = useSearchReports(mixed && open && hasQuery, createClient, owner);
  const accepts = (r: SearchReport) => !hidden?.has(r.id) && (!eligible || eligible(r));
  const visible = reports.filter(accepts);
  const geo = useDistanceOrigin(mixed && open ? text : '', bias, async place => {
    const community = await communitySearchOrigin(createClient(), place);
    if (community) return community;
    const [candidate] = await provider.search(place, bias);
    return candidate ? candidate.resolve() : null;
  }, getBrowserLocation);
  const localPlaces = reportTownPlaces(visible, text).filter(local =>
    !results.some(place => place.label.toLowerCase().startsWith(local.label.toLowerCase())));
  const places = [...results, ...localPlaces.map(p => ({...p, resolve:async () => p}))];
  const dropdown = searchDropdown(visible,text,places,bias,geo.origin,loaded,geo.status,failed);
  const rows = mixed && hasQuery ? dropdown.rows : results.map(place => ({kind:'place' as const, place}));
  const prompt = mixed ? 'Search reports or places' : 'City or address';
  const request = useRef<AbortController | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(0);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) {
        sequence.current++; request.current?.abort();
        if (debounce.current) clearTimeout(debounce.current);
        setBusy(false); setOpen(false); provider.reset();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    return () => {
      // Invalidate the latest request, including requests started after this effect mounted.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      sequence.current++;
      request.current?.abort(); provider.reset();
      if (debounce.current) clearTimeout(debounce.current);
      document.removeEventListener('pointerdown', dismiss);
    };
  }, [provider]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId, open]);

  function invalidate() {
    sequence.current++;
    request.current?.abort();
    if (debounce.current) clearTimeout(debounce.current);
    setBusy(false);
    setActive(-1);
  }

  async function search(query: string) {
    if (query.trim().length < 2) return;
    invalidate();
    const seq = sequence.current;
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setBusy(true);
    setMessage('');
    setResults([]);
    setOpen(true);
    const intent = parseCleanupSearch(query);
    if (mixed && (intent.tag || intent.distance || intent.people !== undefined || intent.minutes !== undefined)) {
      window.clearTimeout(timer); setBusy(false); return;
    }
    trackMapDiscovery('location_search_started', { surface: trackingSurface });
    try {
      const timeout = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Search timed out')), { once: true }));
      const places = await Promise.race([provider.search(query.trim(), bias), timeout]);
      if (seq !== sequence.current) return;
      setResults(places);
      if (places.length) trackMapDiscovery('location_suggestions_shown', { surface: trackingSurface, result_bucket: reportResultBucket(places.length) });
      if (!places.length) trackMapDiscovery('location_search_empty', { surface: trackingSurface });
      if (!mixed && !places.length) setMessage('No location found. Try a city and state or a full address.');
    } catch {
      if (seq === sequence.current) { trackMapDiscovery('location_search_failed', { surface: trackingSurface }); setMessage('Location search could not load. Please try again.'); }
    } finally {
      window.clearTimeout(timer);
      if (seq === sequence.current) setBusy(false);
    }
  }

  async function choose(place: Suggestion) {
    invalidate();
    const seq = sequence.current;
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setBusy(true);
    setMessage('Opening location…');
    try {
      const timeout = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Area search timed out')), { once: true }));
      const resolved = await Promise.race([place.resolve(), timeout]);
      if (seq !== sequence.current) return;
      trackMapDiscovery('location_selected', { surface: trackingSurface });
      rememberMapSearchSelection(resolved.id, trackingSurface);
      onSelect(resolved);
      setResults([]);
      setText('');
      setMessage('');
      setOpen(false);
    } catch {
      if (seq === sequence.current) { trackMapDiscovery('location_search_failed', { surface: trackingSurface }); setMessage('The area could not be loaded. Try selecting it again.'); }
    } finally {
      window.clearTimeout(timer);
      if (seq === sequence.current) setBusy(false);
    }
  }

  async function submitQuery(value = text) {
    if (geo.distance && !geo.origin) {
      if (geo.distance.kind === 'device') await geo.requestLocation();
      return;
    }
    if (failed) return;
    invalidate();
    const seq = sequence.current;
    const catalog = await ready();
    if (!catalog || sequence.current !== seq) return;
    provider.reset(); setOpen(false); setMessage(''); setText(''); setResults([]);
    onQuery?.(value.trim(), cleanupSuggestions(catalog.filter(accepts), value, bias,geo.origin),geo.origin);
  }
  function chooseRow(row: typeof rows[number]) {
    if (row.kind === 'alternative') { void submitQuery(row.suggestion.text); return; }
    if (row.kind === 'place') { void choose(row.place); return; }
    if (row.kind === 'query') { submitQuery(); return; }
    invalidate(); provider.reset(); setOpen(false); setText(''); setResults([]); setMessage('');
    onReport?.(row.report.id);
  }
  const showSuggestions = open && (busy || !!message || rows.length > 0);
  return <section ref={container} className="place-search" aria-label={label ?? prompt} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { invalidate(); provider.reset(); setOpen(false); }
  }}>
    <form onSubmit={event => {
      event.preventDefault();
      if (text.trim().length >= 2) trackMapDiscovery('search_submitted', { surface: trackingSurface });
      if (showSuggestions && active >= 0 && rows[active]) chooseRow(rows[active]);
      else if (mixed && hasQuery) submitQuery();
      else if (showSuggestions && results.length) { setActive(0); setMessage('Choose a location below.'); }
      else void search(text);
    }}>
      <label htmlFor={inputId}>{label ?? prompt}</label>
      <div className="place-search-input-row">
        <div className={`place-search-field${selected ? ' has-selected-place' : ''}`}><input id={inputId} type="search" role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls={listId}
          aria-activedescendant={showSuggestions && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off" enterKeyHint="search" maxLength={120} placeholder={appliedQuery || selected?.label || prompt} value={text} disabled={disabled}
          onFocus={() => { setOpen(true); if (!text && appliedQuery) setText(appliedQuery); }}
          onChange={event => {
            invalidate();
            const value = event.target.value;
            setText(value); setResults([]); setMessage(''); setOpen(true);
            if (value.trim().length >= 2) debounce.current = setTimeout(() => { void search(value); }, 300);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); invalidate(); provider.reset(); setOpen(false); }
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length) {
              event.preventDefault(); setOpen(true);
              setActive(index => event.key === 'ArrowDown' ? (index + 1) % rows.length : (index <= 0 ? rows.length - 1 : index - 1));
            }
          }} />
          {(selected || appliedQuery) && <button type="button" className="place-search-clear" aria-label={appliedQuery ? "Clear report search" : "Clear area"} title={appliedQuery ? "Clear report search" : "Clear area"} onClick={() => { invalidate(); setResults([]); setMessage(''); setText(''); setOpen(false); if (appliedQuery) onQuery?.('', []); else onClear(); }}><IoCloseOutline aria-hidden /></button>}
        </div>
        <button className="primary-button place-search-submit" aria-label="Search" disabled={disabled || text.trim().length < 2}><IoSearchOutline aria-hidden /><span>Search</span></button>
      </div>
    </form>
    {showSuggestions && <div className={'place-search-dropdown' + (mixed ? ' '+styles.mixed : '')}>
      <ul id={listId} role="listbox" aria-label={mixed ? 'Search suggestions' : 'Location suggestions'} className="place-search-results">
        {rows.map((row, index) => <li id={`${listId}-${index}`} role="option" aria-selected={active === index}
          key={row.kind === 'alternative' ? row.suggestion.text : row.kind === 'report' ? 'report-'+row.report.id : row.kind === 'place' ? 'place-'+row.place.id : 'query'}
          onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => chooseRow(row)}>
          {row.kind === 'place' ? <IoLocationOutline aria-hidden /> : row.kind !== 'report' ? <IoSearchOutline aria-hidden /> :
            <Image unoptimized src={row.report.cleanup_state === 'completed' ? '/brand/bugs/flower.png' : row.report.cleanup_state === 'available' ? '/brand/bugs/ladybug.png' : '/brand/ranks/cocoon.svg'} width="19" height="19" alt="" />}
          <div><strong>{row.kind === 'alternative' ? row.suggestion.label + ' “' + row.suggestion.text + '”' : row.kind === 'place' ? row.place.label : row.kind === 'report' ? row.report.title || 'Litter report' : `Find cleanups matching “${text.trim()}”`}</strong>
          <span>{row.kind === 'alternative' ? reportCount(row.suggestion.count) : row.kind === 'place' ? row.place.subtitle : row.kind === 'report' ? searchReportSubtitle(row.report,geo.origin) : dropdown.subtitle}</span></div>
        </li>)}
      </ul>
      {mixed && dropdown.hint && <p className="place-search-status" role="status">{dropdown.hint}</p>}
      {/* Google's required attribution also covers pickers outside the map. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {!!results.length && <img className={styles.attribution} src="https://maps.gstatic.com/mapfiles/api-3/images/powered-by-google-on-white3.png" width="120" height="14" alt="Powered by Google" />}
      {mixed && failed && <p className="place-search-status" role="status">Report suggestions could not load.</p>}
      {((message && !(mixed && rows.length > 1 && message.startsWith('Location search could not load'))) || (busy && !rows.length)) && <p className="place-search-status" role="status">{message || 'Finding locations…'}</p>}
    </div>}
  </section>;
}
