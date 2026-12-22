import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { api, ApiError } from '../api/client';
import type { DriverBus, DriverRoute, DriverStop, DriverTrip, TripType } from '../api/types';
import { DEFAULT_COLLEGE } from '../config';
import { useLang } from '../i18n';
import { haversine, LatLng } from '../lib/geo';
import { roadRoute } from '../lib/osrm';
import { advance, markPassed, newProgress, Progress } from '../lib/stopProgress';
import { useLive } from '../session/session';
import { readJson, removeKey, writeJson } from '../session/storage';
import { notify, notifyError } from '../ui/feedback';
import { Fix, onTracker, startTracking, stopTracking } from './tracker';

const PASSED_KEY = 'kambus_driver_passed_stops';
const ROUTE_MIN_MS = 25_000;
const ROUTE_MIN_M = 120;
export type GpsState = 'idle' | 'acquiring' | 'live' | 'slow' | 'blocked' | 'off';

/** Everything the driver screen needs about the current trip. */
export function useTrip() {
  const { t } = useLang();
  const [bus, setBus] = useState<DriverBus | null>(null);
  const [route, setRoute] = useState<DriverRoute | null>(null);
  const [trip, setTrip] = useState<DriverTrip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<'blocked' | 'off' | null>(null);
  const [progress, setProgress] = useState<Progress>(newProgress());
  const [line, setLine] = useState<LatLng[]>([]);

  const active = !!trip?.active;
  const tripId = trip?.trip_id ?? null;
  const state = useRef({ active, tripId, route, progress, busId: bus?.bus_id ?? null });
  useEffect(() => {
    state.current = { active, tripId, route, progress, busId: bus?.bus_id ?? null };
  });

  const savePassed = useCallback((next: Progress) => {
    setProgress(next);
    if (state.current.tripId) void writeJson(PASSED_KEY, { trip: state.current.tripId, ids: [...next.passed] });
  }, []);

  const loadRoute = useCallback(async (type: TripType | null) => {
    const data = await api.get<DriverRoute>('/driver/route-stops', { trip_type: type });
    setRoute(data);
    const fromServer = data.stops.filter((s) => s.passed).map((s) => s.stop_id);
    if (fromServer.length) setProgress((p) => ({ ...p, passed: markPassed(data.stops, p.passed, fromServer) }));
    if (data.active_polyline) setLine(data.active_polyline);
    return data;
  }, []);

  const leaveTrip = useCallback(async () => {
    await stopTracking();
    await removeKey(PASSED_KEY);
    setTrip((x) => (x ? { ...x, active: false, trip_id: null } : x));
    setFix(null);
    setSentAt(null);
    setProblem(null);
    setProgress(newProgress());
    setLine([]);
  }, []);

  const track = useCallback(async (busId: number) => {
    try {
      const result = await startTracking(busId, { title: t('trip_active'), body: t('toast_trip_started_msg') });
      setProblem(result === 'ok' ? null : result);
      if (result === 'blocked') notify('danger', t('toast_location_blocked'), t('toast_location_blocked_msg'));
      if (result === 'off') notify('danger', t('toast_gps_off'), t('toast_gps_off_msg'));
    } catch (e) {
      setProblem('blocked');
      notifyError(t('toast_gps_off'), e);
    }
  }, [t]);

  /** Makes the screen and the GPS task agree with the server. */
  const sync = useCallback(async () => {
    try {
      const [myBus, status] = await Promise.all([
        api.get<DriverBus>('/driver/my-bus').catch((e) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
        api.get<DriverTrip>('/driver/trip-status'),
      ]);
      const was = state.current;
      if (was.active && (!myBus?.bus_id || myBus.bus_id !== was.busId)) notify('danger', t('toast_bus_reassigned'), t('toast_bus_reassigned_msg'));
      else if (was.active && !status.active) notify('warn', t('toast_trip_ended_remote'), t('toast_trip_ended_remote_msg'));
      setBus(myBus);
      if (status.active && myBus?.bus_id) {
        if (status.trip_id !== was.tripId) {
          const saved = await readJson<{ trip: number; ids: number[] }>(PASSED_KEY);
          setProgress(newProgress(saved?.trip === status.trip_id ? saved?.ids : []));
        }
        setTrip(status);
        await loadRoute(status.trip_type).catch((e) => notifyError(t('loading_route'), e));
        await track(myBus.bus_id);
      } else {
        if (was.active) await leaveTrip();
        else await stopTracking();
        setTrip({ ...status, active: false, trip_id: null });
        if (myBus?.bus_id) await loadRoute(null).catch(() => {});
        else setRoute(null);
      }
      setError(null);
    } catch (e) {
      // Offline: keep the trip and the GPS task running.
      if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [leaveTrip, loadRoute, t, track]);

  useEffect(() => {
    void sync();
    const app = AppState.addEventListener('change', (s) => s === 'active' && void sync());
    const timer = setInterval(() => AppState.currentState === 'active' && state.current.active && void sync(), 45_000);
    return () => {
      app.remove();
      clearInterval(timer);
    };
  }, [sync]);

  useEffect(
    () =>
      onTracker((e) => {
        if (e.type === 'fix') {
          setFix(e.fix);
          setProblem(null);
          const { route: r, progress: p } = state.current;
          if (!r) return;
          const next = advance(r.stops, p, e.fix);
          state.current.progress = next;
          if (next.passed.size !== p.passed.size) savePassed(next);
          else setProgress(next);
        } else if (e.type === 'sent') {
          setSentAt(e.at);
          if (e.reroute && e.reroute.length > 1) setLine(e.reroute);
        } else if (e.type === 'refused' && e.status !== 401) void sync();
      }),
    [savePassed, sync],
  );

  useLive((e) => {
    if (/^(bus_assignment_updated|bus_changed|passenger_update|bus_roster_changed)$/.test(e.type)) {
      if (e.message) notify('info', e.title ?? 'Bus update', e.message);
      void sync();
    } else if (e.type === 'route_rerouted' || e.type === 'route_update') {
      const poly = (e.remaining_polyline ?? e.polyline) as LatLng[] | undefined;
      if (Array.isArray(poly) && poly.length > 1) setLine(poly);
    }
  });

  const evening = trip?.trip_type === 'evening';
  const stops = route?.stops ?? [];
  const remaining = stops.filter((s) => !progress.passed.has(s.stop_id));
  const next: DriverStop | null = remaining[0] ?? null;
  const college = route?.college_location ?? DEFAULT_COLLEGE;

  // The road line from the bus through the stops still ahead.
  const asked = useRef<{ at: number; from: Fix | null; next: number | null }>({ at: 0, from: null, next: null });
  const nextId = next?.stop_id ?? null;
  useEffect(() => {
    if (!active || !fix || !route) return;
    const a = asked.current;
    const moved = a.from ? haversine(a.from, fix) : Infinity;
    if (a.next === nextId && (Date.now() - a.at < ROUTE_MIN_MS || moved < ROUTE_MIN_M)) return;
    asked.current = { at: Date.now(), from: fix, next: nextId };
    const ahead = route.stops.filter((s) => !state.current.progress.passed.has(s.stop_id));
    void roadRoute([fix, ...ahead, ...(evening ? [] : [college])]).then((l) => {
      if (l && state.current.active) setLine(l);
    });
  }, [active, fix, route, nextId, evening, college]);

  // Tell the driver at once when location gets switched off mid-trip.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      void Location.hasServicesEnabledAsync().then((on) => setProblem((p) => (on ? (p === 'off' ? null : p) : 'off'))).catch(() => {});
    }, 10_000);
    return () => clearInterval(timer);
  }, [active]);

  const start = async (type: TripType) => {
    if (!bus?.bus_id) return notify('danger', t('toast_bus_not_assigned'), t('toast_bus_not_assigned_msg'));
    // Ask before starting: a trip without GPS is ended by the server after 2 minutes.
    const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
    if (permission && !permission.granted) return notify('danger', t('toast_location_blocked'), t('toast_location_blocked_msg'));
    try {
      const r = await api.post<{ trip_id: number; bus_id: number; trip_type: TripType; started_at?: string }>('/driver/start-trip', { trip_type: type });
      setProgress(newProgress());
      setTrip({ active: true, trip_id: r.trip_id, bus_id: r.bus_id, trip_type: r.trip_type, started_at: r.started_at ?? null });
      await track(r.bus_id);
      await loadRoute(type).catch((e) => notifyError(t('loading_route'), e));
      notify('ok', t('toast_trip_started'), t('toast_trip_started_msg'));
    } catch (e) {
      notifyError(t('toast_unable_start_trip'), e);
    }
  };
  const end = async () => {
    try {
      await api.post('/driver/end-trip').catch((e) => {
        // 404: the server already ended it. Finish here instead of trapping the driver.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      });
      await leaveTrip();
      notify('ok', t('toast_trip_ended'), t('toast_trip_ended_msg'));
    } catch (e) {
      notifyError(t('toast_unable_end_trip'), e);
    }
  };

  return { bus, route, trip, active, error, fix, sentAt, problem, progress, remaining, next, college, evening, line, start, end, sync, loadRoute };
}
export type Trip = ReturnType<typeof useTrip>;
