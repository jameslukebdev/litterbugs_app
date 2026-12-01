import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { addRoutePoints } from './sweeps';

// Recording a street sweep's route, like running apps do: the phone keeps sending location while
// the sweep runs, even with the screen off or another app open. iOS shows the blue location pill;
// Android shows a "Sweep in progress" notification. Only "While Using" permission is needed,
// because recording always starts from a tap. Everything is saved on the phone as it comes in,
// so a sweep survives the app being closed and is posted only when the person finishes it.

export const SWEEP_TASK = 'litterbugs-street-sweep-route';
const KEY = 'litterbugs.activeSweep.v1';

let listeners = new Set();

export async function readActiveSweep() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function writeActiveSweep(sweep) {
  if (sweep) await AsyncStorage.setItem(KEY, JSON.stringify(sweep));
  else await AsyncStorage.removeItem(KEY);
  listeners.forEach((listener) => listener(sweep));
}

/** Calls `listener` with the active sweep whenever it changes (new points, bags, photos). */
export function watchActiveSweep(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Must be defined when the JavaScript bundle loads (imported from index.js), so iOS and Android
// can wake the app in the background and hand it new locations.
TaskManager.defineTask(SWEEP_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const sweep = await readActiveSweep();
  if (!sweep || sweep.finishedAt) return;
  const points = addRoutePoints(sweep.points ?? [], data.locations);
  if (points !== sweep.points) await writeActiveSweep({ ...sweep, points });
});

export async function startSweep({ startPhoto }) {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error(Platform.OS === 'ios'
      ? 'Allow location for Litterbugs in Settings to record your route.'
      : 'Allow location for Litterbugs to record your route.');
  }
  await allowSweepNotification();
  const now = Date.now();
  await writeActiveSweep({ startedAt: now, points: [], bags: 0, photos: startPhoto ? [{ uri: startPhoto, at: now }] : [] });
  try {
    const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const sweep = await readActiveSweep();
    await writeActiveSweep({ ...sweep, points: addRoutePoints([], [here]) });
  } catch { /* The first background fix will start the line. */ }
  await Location.startLocationUpdatesAsync(SWEEP_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    activityType: Location.ActivityType.Fitness,
    distanceInterval: 8,
    timeInterval: 5000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Sweep in progress',
      notificationBody: 'Litterbugs is recording your route.',
      notificationColor: '#783398',
      killServiceOnDestroy: false,
    },
  });
}

/**
 * Android 13+ hides the "Sweep in progress" notification unless notifications are allowed, so ask
 * once when a sweep starts. Recording works either way; this only makes the notification visible.
 */
async function allowSweepNotification() {
  if (Platform.OS !== 'android') return;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted && current.canAskAgain !== false) await Notifications.requestPermissionsAsync();
  } catch { /* Not available: recording carries on without the visible notice. */ }
}

export async function updateActiveSweep(change) {
  const sweep = await readActiveSweep();
  if (!sweep) return null;
  const next = { ...sweep, ...(typeof change === 'function' ? change(sweep) : change) };
  await writeActiveSweep(next);
  return next;
}

async function stopUpdates() {
  try {
    if (await TaskManager.isTaskRegisteredAsync(SWEEP_TASK)) await Location.stopLocationUpdatesAsync(SWEEP_TASK);
  } catch { /* Already stopped. */ }
}

/** Stops recording and freezes the sweep for the summary; it stays saved until posted or discarded. */
export async function finishSweep() {
  await stopUpdates();
  return updateActiveSweep((sweep) => ({ finishedAt: sweep.finishedAt ?? Date.now() }));
}

/** Carries on recording after a finish was cancelled. */
export async function resumeSweep() {
  const sweep = await updateActiveSweep({ finishedAt: null });
  if (sweep) {
    await allowSweepNotification();
    await Location.startLocationUpdatesAsync(SWEEP_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      activityType: Location.ActivityType.Fitness,
      distanceInterval: 8,
      timeInterval: 5000,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: 'Sweep in progress', notificationBody: 'Litterbugs is recording your route.', notificationColor: '#783398' },
    });
  }
  return sweep;
}

export async function discardSweep() {
  await stopUpdates();
  await writeActiveSweep(null);
}

/** After an app restart: keeps recording a sweep that was still running. */
export async function ensureSweepRecording() {
  const sweep = await readActiveSweep();
  if (!sweep || sweep.finishedAt) return sweep;
  try {
    if (!(await Location.hasStartedLocationUpdatesAsync(SWEEP_TASK))) await resumeSweep();
  } catch { /* Location turned off: the screen shows what was recorded so far. */ }
  return sweep;
}
