import type { BusLocation, RouteStop } from '../api/types';
import { etaMinutes, haversine, isValidPoint, LatLng, Point, routeDistance, smoothSpeed, stopsBetween } from './geo';

/**
 * What the student sees about their bus. This is updateEtaBanner() and the
 * trip checks of fetchBusLocation() from student.js, without the DOM.
 */
export const GPS_STALE_MS = 120_000;
export const BUS_OFFLINE_MAX_MS = 30 * 60_000;
const ARRIVAL_M = 80;
const PASSED_M = 140;

export interface EtaMemory {
  speed: number | null;
  lastMovingEta: number | null;
  stoppedSince: number | null;
  arrived: boolean;
  tripId: number | null;
}
export const newEtaMemory = (): EtaMemory => ({
  speed: null, lastMovingEta: null, stoppedSince: null, arrived: false, tripId: null,
});

export type BusState = 'ended' | 'offline' | 'locating' | 'live' | 'waiting' | 'arriving' | 'passed';
export interface BusEta {
  state: BusState;
  headline: string;
  detail: string;
  minutes: number | null;
  distance: number | null;
  position: Point | null;
}

const ageLabel = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 1 ? 'Last seen just now' : `Last seen ${m} min ago`;
};

export function computeBusEta(
  loc: BusLocation,
  stop: (Point & { id: number; name: string }) | null,
  route: { line: LatLng[]; stops: RouteStop[] },
  stopPassed: boolean,
  mem: EtaMemory,
  now = Date.now(),
): BusEta {
  if (mem.tripId !== loc.trip_id) Object.assign(mem, newEtaMemory(), { tripId: loc.trip_id });

  const ended = loc.is_active === false || loc.active_trip === false || loc.trip_status === 'inactive';
  const position = isValidPoint(loc) ? { latitude: loc.latitude, longitude: loc.longitude } : null;
  const none = { minutes: null, distance: null };
  if (ended) return { state: 'ended', headline: 'Bus is not travelling', detail: 'You will see it here when a trip starts', position: null, ...none };
  if (!position) return { state: 'locating', headline: 'Finding your bus', detail: 'Waiting for its first location', position: null, ...none };

  const seen = loc.timestamp ? Date.parse(loc.timestamp) : NaN;
  const age = Number.isFinite(seen) ? now - seen : Infinity;
  if (age > BUS_OFFLINE_MAX_MS) return { state: 'ended', headline: 'Trip ended', detail: 'Bus is not travelling', position: null, ...none };
  if (age > GPS_STALE_MS) return { state: 'offline', headline: 'Bus offline', detail: ageLabel(age), position, ...none };
  if (!stop) return { state: 'live', headline: 'Bus is on the way', detail: 'Choose your stop to see an arrival time', position, ...none };

  const straight = haversine(position, stop);
  const road = routeDistance(route.line, position, stop);
  const ahead = road.onRoute ? stopsBetween(route.line, position, stop, route.stops) : 0;
  const base = { distance: road.metres, position };
  const eta = (speed: number | null) => etaMinutes(road.metres, speed, ahead);

  if (stopPassed) return { ...base, state: 'passed', headline: 'Bus has passed your stop', detail: stop.name, minutes: null };

  const waiting = loc.is_waiting === true;
  const waitingHere = waiting && (loc.wait_stop_id == null || loc.wait_stop_id === stop.id);
  const waitSeconds = Math.max(0, Number(loc.wait_remaining_seconds) || 0);
  if (waitingHere) {
    return {
      ...base, state: 'waiting', minutes: 0, headline: 'Bus is waiting at your stop',
      detail: waitSeconds > 0 ? `Leaves in about ${Math.max(1, Math.ceil(waitSeconds / 60))} min` : 'Leaving soon',
    };
  }
  if (straight <= ARRIVAL_M) {
    mem.arrived = true;
    mem.stoppedSince = null;
    mem.lastMovingEta = 0;
    return { ...base, state: 'arriving', minutes: 0, headline: 'Arriving now', detail: stop.name };
  }
  if (mem.arrived && straight >= PASSED_M) {
    return { ...base, state: 'passed', headline: 'Bus has passed your stop', detail: stop.name, minutes: null };
  }

  const live = (minutes: number, detail: string): BusEta => ({ ...base, state: 'live', minutes, headline: `${minutes} min away`, detail });

  if (waiting) {
    mem.stoppedSince = null;
    const drive = mem.lastMovingEta || eta(null);
    return live(drive + Math.ceil(waitSeconds / 60), `Waiting at ${loc.wait_stop_name || 'an earlier stop'}`);
  }

  const speed = loc.speed === null || loc.speed === undefined ? mem.speed : Number(loc.speed);
  if (speed !== null && speed > 0) {
    mem.speed = smoothSpeed(mem.speed, speed);
    mem.stoppedSince = null;
    mem.lastMovingEta = eta(mem.speed);
    return live(mem.lastMovingEta, 'On the way');
  }
  if (speed === 0) {
    mem.stoppedSince ??= now;
    mem.lastMovingEta ??= eta(null);
    return live(mem.lastMovingEta + Math.ceil((now - mem.stoppedSince) / 60_000), 'Bus stopped');
  }
  return live(eta(null), 'On the way');
}
