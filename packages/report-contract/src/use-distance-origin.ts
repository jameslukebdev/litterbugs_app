import { useEffect, useRef, useState } from 'react';
import { distanceSearch, type SearchOrigin } from './map-search';

type Point = { latitude: number; longitude: number };
type Result = { key: string; origin?: SearchOrigin; status?: string };
export function useDistanceOrigin(
  input: string,
  center: Point | null | undefined,
  resolvePlace: (place: string) => Promise<SearchOrigin | null>,
  locate: () => Promise<Point>,
) {
  const distance = distanceSearch(input);
  const key = distance?.kind + ':' + (distance?.place.toLowerCase() ?? '');
  const [result, setResult] = useState<Result | null>(null);
  const generation = useRef(0);
  const resolver = useRef(resolvePlace);
  resolver.current = resolvePlace;
  useEffect(() => {
    const seq = ++generation.current;
    setResult(null);
    if (distance?.kind !== 'place') return;
    const name = distance.place;
    const timer = setTimeout(async () => {
      const origin = await resolver.current(name).catch(() => null);
      if (seq === generation.current)
        setResult(
          origin
            ? { key, origin }
            : { key, status: 'Place not found. Try a town and state, or use “of me”.' },
        );
    }, 300);
    return () => {
      generation.current++;
      clearTimeout(timer);
    };
  }, [key]); // the radius and cleanup words do not change the geographic reference
  const current = result?.key === key ? result : null;
  const origin =
    distance?.kind === 'map' && center ? { ...center, label: 'map center' } : (current?.origin ?? null);
  async function requestLocation() {
    const seq = ++generation.current;
    setResult({ key, status: 'Finding your location…' });
    const point = await locate().catch(() => null);
    if (seq !== generation.current) return;
    setResult(
      point
        ? {
            key,
            origin: { latitude: point.latitude, longitude: point.longitude, label: 'your location' },
          }
        : { key, status: 'Location unavailable. Allow location access or enter a town.' },
    );
  }
  const status =
    current?.status ??
    (distance?.kind === 'device'
      ? 'Use my location to see matches'
      : distance?.kind === 'map'
        ? 'Enter a town or use “of me”.'
        : 'Finding the place…');
  return { origin, status, requestLocation, distance };
}
