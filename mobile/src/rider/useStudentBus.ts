import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { BusLocation, MyBus, MyRoute, MyStop } from '../api/types';
import { BusEta, computeBusEta, newEtaMemory } from '../lib/busEta';
import type { LatLng } from '../lib/geo';
import { roadRoute } from '../lib/osrm';
import { localAlert } from '../push/push';
import { useLive } from '../session/session';
import { readJson, writeJson } from '../session/storage';
import { useLoad } from '../ui/useLoad';

const POLL_MS = 5000;
const DETAILS_MS = 60_000;
export const LEAD_KEY = 'kambus_leave_alert_minutes';

export interface StudentBus {
  bus: MyBus | null;
  stop: MyStop | null;
  route: MyRoute | null;
  eta: BusEta | null;
  line: LatLng[];
}

const missing = <V,>(e: unknown): V | null => {
  // 404 is the server's way of saying "nothing assigned yet".
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
};

/** The student's bus, stop, route and live position. Buses are polled as the web app does. */
export function useStudentBus() {
  const memory = useRef(newEtaMemory());
  const details = useRef<{ at: number; busId: number | null; stop: MyStop | null; route: MyRoute | null } | null>(null);
  const road = useRef<{ key: string; line: LatLng[] }>({ key: '', line: [] });
  const [lead, setLeadState] = useState(0);
  const alerted = useRef<number | null>(null);

  const load = useCallback(async (): Promise<StudentBus> => {
    const bus = await api.get<MyBus>('/student/my-bus').catch(missing<MyBus>);
    const busId = bus?.bus_id ?? null;
    const cached = details.current;
    if (!cached || cached.busId !== busId || Date.now() - cached.at > DETAILS_MS) {
      const [stop, route] = await Promise.all([
        api.get<MyStop>('/student/my-stop').catch(missing<MyStop>),
        bus ? api.get<MyRoute>('/student/my-route-stops').catch(missing<MyRoute>) : null,
      ]);
      details.current = { at: Date.now(), busId, stop, route };
    }
    const { stop, route } = details.current!;
    if (!bus) return { bus, stop, route, eta: null, line: [] };

    // The server sends a line only after a reroute; otherwise ask OSRM, without holding up the screen.
    if (route && !route.active_polyline) {
      const points = route.is_evening ? [route.college_location, ...route.stops] : [...route.stops, route.college_location];
      const key = points.map((p) => `${p.latitude},${p.longitude}`).join();
      if (road.current.key !== key) {
        road.current = { key, line: [] };
        void roadRoute(points).then((line) => {
          if (road.current.key !== key) return;
          // Forget the key after a failure so the next poll tries again (OSRM may be waking up).
          road.current = line ? { key, line } : { key: '', line: [] };
        });
      }
    }
    const line = route?.active_polyline ?? road.current.line;

    const idle = { bus_id: bus.bus_id, trip_id: null, latitude: null, longitude: null, speed: null, timestamp: null, is_active: false };
    // The server drops active_trip after 2 quiet minutes. Its location endpoint
    // still says whether the trip runs, so "offline" and "ended" stay different.
    const location = bus.active_trip || memory.current.tripId ? await api.get<BusLocation>(`/buses/${bus.bus_id}/location`).catch(missing<BusLocation>) : null;
    const eta = computeBusEta(
      location ?? idle,
      stop ? { id: stop.stop_id, name: stop.stop_name, latitude: stop.latitude, longitude: stop.longitude } : null,
      { line, stops: route?.stops ?? [] },
      bus.stop_passed,
      memory.current,
    );
    return { bus, stop, route, eta, line };
  }, []);

  const result = useLoad(load, POLL_MS);
  const { reload } = result;
  const reloadAll = useCallback(() => {
    details.current = null;
    return reload();
  }, [reload]);

  useLive((e) => {
    if (/^(bus_assignment_updated|bus_changed|alternative_bus_allotted|announcement|route_rerouted|route_update|trip_started|trip_ended|permanent_stop|temporary_stop|bus_breakdown)/.test(e.type)) void reloadAll();
  });

  useEffect(() => {
    void readJson<number>(LEAD_KEY).then((v) => v && setLeadState(v));
  }, []);
  const setLead = useCallback((minutes: number) => {
    setLeadState(minutes);
    alerted.current = null;
    void writeJson(LEAD_KEY, minutes);
  }, []);

  const eta = result.data?.eta;
  useEffect(() => {
    // "Leave now", once for each trip.
    const trip = memory.current.tripId;
    if (!lead || !eta || !trip || eta.state !== 'live' || eta.minutes === null || eta.minutes > lead || alerted.current === trip) return;
    alerted.current = trip;
    void localAlert('Time to leave', `Your bus is about ${eta.minutes} min from your stop.`);
  }, [eta, lead]);

  return { ...result, reloadAll, lead, setLead };
}
