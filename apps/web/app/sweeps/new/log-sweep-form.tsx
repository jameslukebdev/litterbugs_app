'use client';
/* eslint-disable @next/next/no-img-element -- local photo previews and bug artwork. */

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FiCamera, FiCrosshair, FiMapPin, FiMinus, FiPlus, FiX } from 'react-icons/fi';
import { getGoogleMapsKey } from '@/lib/env';
import { getBrowserLocation } from '@/lib/geolocation';
import { createLocationSearch, type LocationSuggestion } from '@/lib/location-suggestions';
import { uploadSecureBrowserMedia } from '@/lib/secure-media-upload';
import { createClient } from '@/lib/supabase/client';
import {
  SWEEP_MAX_BAGS, SWEEP_MAX_PHOTOS, localDate, localTime, sweepPath, sweepTimes, sweepTimesProblem,
} from '@/lib/sweeps';
import styles from '../sweeps.module.css';

type Place = { street: string; placeLabel: string; latitude: number; longitude: number };
type Photo = { file: File; url: string };

const CENTIPEDE = '/brand/bugs/centipede.svg';

/** Splits "King Street, Boone, NC, USA" into the street and the rest. */
function splitPlace(label: string) {
  const [street, ...rest] = label.split(',').map(part => part.trim()).filter(Boolean);
  return { street: street ?? label.trim(), placeLabel: rest.filter(part => part !== 'USA').join(', ') };
}

async function streetAt(latitude: number, longitude: number): Promise<{ street: string; placeLabel: string } | null> {
  try {
    const { importLibrary, setOptions } = await import('@googlemaps/js-api-loader');
    if (typeof google === 'undefined' || !google.maps?.importLibrary) {
      const key = getGoogleMapsKey();
      if (!key) return null;
      setOptions({ key, v: 'weekly', authReferrerPolicy: 'origin' });
    }
    const { Geocoder } = await importLibrary('geocoding');
    const { results } = await new Geocoder().geocode({ location: { lat: latitude, lng: longitude } });
    const parts = results[0]?.address_components ?? [];
    const pick = (type: string, short = false) => parts.find(part => part.types.includes(type))?.[short ? 'short_name' : 'long_name'] ?? '';
    const street = pick('route');
    const town = pick('locality') || pick('postal_town') || pick('administrative_area_level_2');
    return street ? { street, placeLabel: [town, pick('administrative_area_level_1', true)].filter(Boolean).join(', ') } : null;
  } catch {
    return null;
  }
}

function roundedNow(offsetMinutes = 0) {
  const date = new Date(Date.now() + offsetMinutes * 60000);
  date.setMinutes(Math.floor(date.getMinutes() / 5) * 5, 0, 0);
  return date;
}

export function LogSweepForm({ userId }: { userId: string }) {
  const router = useRouter();
  const search = useMemo(() => createLocationSearch(), []);
  const [street, setStreet] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [locating, setLocating] = useState(false);
  const [date, setDate] = useState(() => localDate(roundedNow(-60)));
  const [start, setStart] = useState(() => localTime(roundedNow(-60)));
  const [finish, setFinish] = useState(() => localTime(roundedNow()));
  const [bags, setBags] = useState(1);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => photos.forEach(photo => URL.revokeObjectURL(photo.url)), [photos]);

  function typeStreet(value: string) {
    setStreet(value);
    setPlace(null);
    window.clearTimeout(searchTimer.current);
    if (value.trim().length < 3) { setSuggestions([]); return; }
    searchTimer.current = window.setTimeout(async () => {
      try { setSuggestions(await search.search(value.trim())); } catch { setSuggestions([]); }
    }, 250);
  }

  async function choose(suggestion: LocationSuggestion) {
    setSuggestions([]);
    try {
      const chosen = await suggestion.resolve();
      const parts = splitPlace(suggestion.label);
      setStreet(parts.street);
      setPlace({ ...parts, latitude: chosen.latitude, longitude: chosen.longitude });
    } catch {
      setError('That place couldn’t be found. Try another.');
    }
  }

  async function useMyLocation() {
    setLocating(true);
    setError(null);
    try {
      const here = await getBrowserLocation();
      const found = await streetAt(here.latitude, here.longitude);
      const name = street.trim() || found?.street || '';
      setStreet(name);
      setPlace({ street: name, placeLabel: found?.placeLabel ?? '', ...here });
      setSuggestions([]);
    } catch {
      setError('Your location isn’t available. Search for the street instead.');
    } finally {
      setLocating(false);
    }
  }

  function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const added = [...files].slice(0, SWEEP_MAX_PHOTOS - photos.length).map(file => ({ file, url: URL.createObjectURL(file) }));
    setPhotos(current => [...current, ...added]);
    setError(null);
  }

  function removePhoto(index: number) {
    setPhotos(current => {
      URL.revokeObjectURL(current[index].url);
      return current.filter((_, i) => i !== index);
    });
  }

  const times = sweepTimes(date, start, finish);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const name = street.trim();
    if (!place || name.length < 2) { setError('Pick the street from the list or use your location.'); return; }
    const problem = sweepTimesProblem(times);
    if (problem || !times) { setError(problem); return; }
    if (photos.length < 2) { setError('Add a start and a finish photo.'); return; }

    const supabase = createClient();
    setBusy('Saving');
    try {
      const { data: sweepId, error: createError } = await (supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      }).rpc('create_street_sweep', {
        p_street: name.slice(0, 80),
        p_place_label: place.placeLabel.slice(0, 120) || null,
        p_latitude: place.latitude,
        p_longitude: place.longitude,
        p_started_at: times.startedAt.toISOString(),
        p_ended_at: times.endedAt.toISOString(),
        p_bags: bags,
      });
      if (createError || typeof sweepId !== 'string') throw new Error(createError?.message || 'Your sweep couldn’t be saved. Please try again.');

      const paths: string[] = [];
      for (const [index, photo] of photos.entries()) {
        setBusy(`Checking photo ${index + 1} of ${photos.length}`);
        paths.push(await uploadSecureBrowserMedia({ supabase, userId, kind: 'sweep', file: photo.file, subjectId: sweepId, position: index + 1 }));
      }

      setBusy('Posting');
      const { error: submitError } = await (supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
      }).rpc('submit_street_sweep', { p_sweep_id: sweepId, p_photo_paths: paths });
      if (submitError) throw new Error(submitError.message);
      router.push(sweepPath(sweepId));
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'Your sweep couldn’t be posted. Please try again.');
      setBusy(null);
    }
  }

  const finishIndex = photos.length - 1;
  const photoLabel = (index: number) => index === 0 ? 'Start' : index === finishIndex ? 'Finish' : `Photo ${index + 1}`;

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1 className={styles.formTitle}><img src={CENTIPEDE} alt="" width={34} height={34} />Log a sweep</h1>

      <div className={styles.field}>
        <label htmlFor="sweep-street">Street</label>
        <div className={styles.streetRow}>
          <div className={styles.streetSearch}>
            <FiMapPin aria-hidden="true" className={place ? styles.pinSet : undefined} />
            <input id="sweep-street" value={street} onChange={event => typeStreet(event.target.value)} autoComplete="off"
              placeholder="King Street, Boone" maxLength={120} aria-autocomplete="list" aria-controls="sweep-street-options" />
          </div>
          <button type="button" className={styles.iconButton} onClick={useMyLocation} disabled={locating} aria-label="Use my location">
            <FiCrosshair aria-hidden="true" />
          </button>
        </div>
        {suggestions.length > 0 && <ul id="sweep-street-options" className={styles.suggestions} role="listbox">
          {suggestions.map(suggestion => <li key={suggestion.id}>
            <button type="button" role="option" aria-selected="false" onClick={() => choose(suggestion)}>
              <strong>{splitPlace(suggestion.label).street}</strong><span>{splitPlace(suggestion.label).placeLabel}</span>
            </button>
          </li>)}
        </ul>}
        {place?.placeLabel && <p className={styles.placeChosen}>{place.placeLabel}</p>}
      </div>

      <div className={styles.whenRow}>
        <div className={styles.field}>
          <label htmlFor="sweep-date">Date</label>
          <input id="sweep-date" type="date" value={date} max={localDate(new Date())} onChange={event => setDate(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="sweep-start">Start</label>
          <input id="sweep-start" type="time" value={start} onChange={event => setStart(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="sweep-finish">Finish</label>
          <input id="sweep-finish" type="time" value={finish} onChange={event => setFinish(event.target.value)} />
        </div>
      </div>

      <div className={styles.field}>
        <span className={styles.label} id="sweep-bags-label">Bags</span>
        <div className={styles.stepper} role="group" aria-labelledby="sweep-bags-label">
          <button type="button" onClick={() => setBags(value => Math.max(0, value - 1))} disabled={bags <= 0} aria-label="One bag fewer"><FiMinus aria-hidden="true" /></button>
          <output aria-live="polite">{bags}</output>
          <button type="button" onClick={() => setBags(value => Math.min(SWEEP_MAX_BAGS, value + 1))} disabled={bags >= SWEEP_MAX_BAGS} aria-label="One more bag"><FiPlus aria-hidden="true" /></button>
        </div>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Photos</span>
        <ul className={styles.photoGrid}>
          {photos.map((photo, index) => <li key={photo.url}>
            <img src={photo.url} alt={`${photoLabel(index)} photo`} />
            <span className={styles.photoTag}>{photoLabel(index)}</span>
            <button type="button" className={styles.removePhoto} onClick={() => removePhoto(index)} aria-label={`Remove ${photoLabel(index).toLowerCase()} photo`}><FiX aria-hidden="true" /></button>
          </li>)}
          {photos.length < SWEEP_MAX_PHOTOS && <li>
            <button type="button" className={styles.addPhoto} onClick={() => fileInput.current?.click()}>
              <FiCamera aria-hidden="true" />{photos.length === 0 ? 'Start' : photos.length === 1 ? 'Finish' : 'Add'}
            </button>
          </li>}
        </ul>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple hidden
          onChange={event => { addPhotos(event.target.files); event.target.value = ''; }} />
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <button type="submit" className={styles.postButton} disabled={Boolean(busy)}>
        <img src={CENTIPEDE} alt="" width={22} height={22} />{busy ?? 'Post sweep'}
      </button>
    </form>
  );
}
