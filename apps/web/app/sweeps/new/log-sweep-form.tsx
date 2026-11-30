'use client';
/* eslint-disable @next/next/no-img-element -- local photo previews and bug artwork. */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FiCamera, FiMapPin, FiMinus, FiPlus, FiX } from 'react-icons/fi';
import { uploadSecureBrowserMedia } from '@/lib/secure-media-upload';
import { createClient } from '@/lib/supabase/client';
import {
  SWEEP_LOG_PATH, SWEEP_MAX_BAGS, SWEEP_MAX_PHOTOS, drawnRouteMetres, localDate, localTime, sweepMiles, sweepPath, sweepTimes,
  sweepTimesProblem,
} from '@/lib/sweeps';
import styles from '../sweeps.module.css';

type Photo = { file: File; url: string };

const CENTIPEDE = '/brand/bugs/centipede.svg';

function roundedNow(offsetMinutes = 0) {
  const date = new Date(Date.now() + offsetMinutes * 60000);
  date.setMinutes(Math.floor(date.getMinutes() / 5) * 5, 0, 0);
  return date;
}

export function LogSweepForm({ userId, spot, initialStreet, placeLabel, route }: {
  userId: string; spot: { latitude: number; longitude: number }; initialStreet: string; placeLabel: string;
  route: { lat: number; lng: number }[];
}) {
  const router = useRouter();
  const [street, setStreet] = useState(initialStreet);
  const [date, setDate] = useState(() => localDate(roundedNow(-60)));
  const [start, setStart] = useState(() => localTime(roundedNow(-60)));
  const [finish, setFinish] = useState(() => localTime(roundedNow()));
  const [bags, setBags] = useState(1);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => photos.forEach(photo => URL.revokeObjectURL(photo.url)), [photos]);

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
    if (name.length < 2) { setError('Which street did you sweep?'); return; }
    const problem = sweepTimesProblem(times);
    if (problem || !times) { setError(problem); return; }
    if (photos.length < 2) { setError('Add a photo from the start and one from the end.'); return; }

    const supabase = createClient();
    setBusy('Saving your sweep');
    try {
      const rpc = (supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      }).rpc.bind(supabase);
      const common = {
        p_street: name.slice(0, 80),
        p_place_label: placeLabel.slice(0, 120) || null,
        p_started_at: times.startedAt.toISOString(),
        p_ended_at: times.endedAt.toISOString(),
        p_bags: bags,
      };
      // A drawn route is saved like an app route, marked as drawn by hand.
      const { data: sweepId, error: createError } = route.length > 1
        ? await rpc('create_recorded_street_sweep', { ...common, p_route: route.map(point => [point.lat, point.lng]), p_drawn: true })
        : await rpc('create_street_sweep', { ...common, p_latitude: spot.latitude, p_longitude: spot.longitude });
      if (createError || typeof sweepId !== 'string') throw new Error(createError?.message || 'That didn’t save. Give it another try.');

      const paths: string[] = [];
      for (const [index, photo] of photos.entries()) {
        setBusy(`Checking photo ${index + 1} of ${photos.length}`);
        paths.push(await uploadSecureBrowserMedia({ supabase, userId, kind: 'sweep', file: photo.file, subjectId: sweepId, position: index + 1 }));
      }

      setBusy('Almost done');
      const { error: submitError } = await (supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
      }).rpc('submit_street_sweep', { p_sweep_id: sweepId, p_photo_paths: paths });
      if (submitError) throw new Error(submitError.message);
      router.push(`${sweepPath(sweepId)}?shared=1`);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'That didn’t go through. Give it another try.');
      setBusy(null);
    }
  }

  const finishIndex = photos.length - 1;
  const photoLabel = (index: number) => index === 0 ? 'Start' : index === finishIndex ? 'Finish' : `Photo ${index + 1}`;

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1 className={styles.formTitle}><img src={CENTIPEDE} alt="" width={34} height={34} />Nice sweep!</h1>

      <div className={styles.field}>
        <label htmlFor="sweep-street">Which street?</label>
        <input id="sweep-street" value={street} onChange={event => setStreet(event.target.value)} maxLength={80} autoComplete="off" />
        <div className={styles.placeChosen}><FiMapPin aria-hidden="true" />
          <span>{[placeLabel || (route.length > 1 ? null : 'Pin on the map'), route.length > 1 ? sweepMiles(drawnRouteMetres(route)) : null].filter(Boolean).join(' · ')}</span>
          <Link href={SWEEP_LOG_PATH}>Change</Link></div>
      </div>

      <div className={styles.whenRow}>
        <div className={styles.field}>
          <label htmlFor="sweep-date">What day?</label>
          <input id="sweep-date" type="date" value={date} max={localDate(new Date())} onChange={event => setDate(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="sweep-start">Started</label>
          <input id="sweep-start" type="time" value={start} onChange={event => setStart(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="sweep-finish">Finished</label>
          <input id="sweep-finish" type="time" value={finish} onChange={event => setFinish(event.target.value)} />
        </div>
      </div>

      <div className={styles.field}>
        <span className={styles.label} id="sweep-bags-label">How many bags?</span>
        <div className={styles.stepper} role="group" aria-labelledby="sweep-bags-label">
          <button type="button" onClick={() => setBags(value => Math.max(0, value - 1))} disabled={bags <= 0} aria-label="One bag fewer"><FiMinus aria-hidden="true" /></button>
          <output aria-live="polite">{bags}</output>
          <button type="button" onClick={() => setBags(value => Math.min(SWEEP_MAX_BAGS, value + 1))} disabled={bags >= SWEEP_MAX_BAGS} aria-label="One more bag"><FiPlus aria-hidden="true" /></button>
        </div>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Your before and after</span>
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
        <img src={CENTIPEDE} alt="" width={22} height={22} />{busy ?? 'Share my sweep'}
      </button>
    </form>
  );
}
