import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { api, ApiError, getApiToken, setApiToken } from '../api/client';
import type { LatLng, Point } from '../lib/geo';
import { onSessionEnd, Session, SESSION_KEY } from '../session/session';
import { readJson, removeKey, secure, writeJson } from '../session/storage';

/**
 * Sends the bus location during a trip.
 *
 * The web app needed two senders: the page while visible and a Kotlin service
 * while hidden. This is one task for both. On Android it runs inside a
 * foreground service, so it goes on with the screen off or the app swiped away.
 */
export const GPS_TASK = 'kambus-trip-gps';
const TRIP_KEY = 'kambus_tracked_bus';
const MIN_SEND_MS = 2500;
const MAX_ERROR_M = 100;

export type Fix = Point & { speed: number | null; heading: number | null; at: number };
export type TrackerEvent =
  | { type: 'fix'; fix: Fix }
  | { type: 'sent'; at: number; reroute?: LatLng[] }
  /** The server refused: 403 the bus is someone else's now, 409 the trip has ended, 401 signed out. */
  | { type: 'refused'; status: number }
  | { type: 'failed' };

const listeners = new Set<(e: TrackerEvent) => void>();
const emit = (e: TrackerEvent) => listeners.forEach((fn) => fn(e));
export const onTracker = (fn: (e: TrackerEvent) => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

let lastSent = 0;
let sending = false;

export function toFix(l: Location.LocationObject): Fix {
  const { latitude, longitude, speed, heading } = l.coords;
  return {
    latitude,
    longitude,
    speed: speed !== null && speed >= 0 ? Math.round(speed * 3.6) : null,
    heading: heading !== null && heading >= 0 ? heading : null,
    at: l.timestamp,
  };
}

async function send(busId: number, fix: Fix) {
  if (sending || Date.now() - lastSent < MIN_SEND_MS) return;
  sending = true;
  try {
    if (!getApiToken()) {
      // Android restarted only the task: the app's own start-up has not run.
      const raw = await secure.get(SESSION_KEY);
      const session = raw ? (JSON.parse(raw) as Session) : null;
      if (session?.role !== 'driver') return await stopTracking();
      setApiToken(session.token);
    }
    const r = await api.post<{ rerouted?: boolean; route_polyline?: LatLng[]; remaining_polyline?: LatLng[] }>(
      `/buses/${busId}/location`, { latitude: fix.latitude, longitude: fix.longitude, speed: fix.speed }, 15_000,
    );
    lastSent = Date.now();
    emit({ type: 'sent', at: lastSent, reroute: r.rerouted ? r.remaining_polyline ?? r.route_polyline : undefined });
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 401 || status === 403 || status === 409) {
      await stopTracking();
      emit({ type: 'refused', status });
    } else emit({ type: 'failed' });
  } finally {
    sending = false;
  }
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(GPS_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    const latest = data.locations[data.locations.length - 1];
    if ((latest.coords.accuracy ?? 0) > MAX_ERROR_M) return;
    const fix = toFix(latest);
    emit({ type: 'fix', fix });
    const busId = await readJson<number>(TRIP_KEY);
    if (busId) await send(busId, fix);
    else await stopTracking();
  });
}

export type StartResult = 'ok' | 'blocked' | 'off';

export async function startTracking(busId: number, text: { title: string; body: string }): Promise<StartResult> {
  if (Platform.OS === 'web') return 'ok';
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return 'blocked';
  if (!(await Location.hasServicesEnabledAsync())) return 'off';
  // iPhones need "Always" to continue with the screen locked; Android's service does not.
  if (Platform.OS === 'ios') await Location.requestBackgroundPermissionsAsync().catch(() => {});
  await writeJson(TRIP_KEY, busId);
  if (await Location.hasStartedLocationUpdatesAsync(GPS_TASK).catch(() => false)) return 'ok';
  await Location.startLocationUpdatesAsync(GPS_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 3000,
    // 0 on purpose: a bus standing still must keep reporting, because the
    // server ends a trip after two minutes without a location.
    distanceInterval: 0,
    activityType: Location.ActivityType.AutomotiveNavigation,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: { notificationTitle: text.title, notificationBody: text.body, notificationColor: '#173541' },
  });
  return 'ok';
}

export async function stopTracking() {
  await removeKey(TRIP_KEY);
  if (Platform.OS === 'web') return;
  if (await Location.hasStartedLocationUpdatesAsync(GPS_TASK).catch(() => false)) {
    await Location.stopLocationUpdatesAsync(GPS_TASK).catch(() => {});
  }
}

onSessionEnd(stopTracking);
