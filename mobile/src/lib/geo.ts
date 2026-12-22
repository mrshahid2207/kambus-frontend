/**
 * Road-based distance and ETA. A port of kambus-rider's eta-engine.js: the
 * constants and results must stay the same, tests/geo.test.ts compares the two.
 */
export interface Point {
  latitude: number;
  longitude: number;
}
/** [latitude, longitude], the order the backend uses for polylines. */
export type LatLng = [number, number];

const EARTH_RADIUS_M = 6371000;
export const MAX_OFF_ROUTE_M = 250;
const ROAD_FACTOR = 1.35;
const MIN_SPEED_KMH = 12;
const MAX_SPEED_KMH = 45;
const DEFAULT_SPEED_KMH = 22;
const STOP_DWELL_SECONDS = 30;
const SPEED_SMOOTHING = 0.3;

const toRad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: Point, b: Point): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const pt = ([latitude, longitude]: LatLng): Point => ({ latitude, longitude });
export const isValidPoint = (p: { latitude: unknown; longitude: unknown } | null | undefined): p is Point =>
  !!p && typeof p.latitude === 'number' && typeof p.longitude === 'number' &&
  Number.isFinite(p.latitude) && Number.isFinite(p.longitude);

export function projectOntoPolyline(line: LatLng[], point: Point): { along: number; offset: number } | null {
  if (line.length < 2 || !isValidPoint(point)) return null;
  let best: { along: number; offset: number } | null = null;
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = pt(line[i]);
    const b = pt(line[i + 1]);
    if (!isValidPoint(a) || !isValidPoint(b)) continue;
    const segment = haversine(a, b);
    const cosLat = Math.cos(toRad((a.latitude + b.latitude) / 2));
    const bx = toRad(b.longitude - a.longitude) * cosLat * EARTH_RADIUS_M;
    const by = toRad(b.latitude - a.latitude) * EARTH_RADIUS_M;
    const px = toRad(point.longitude - a.longitude) * cosLat * EARTH_RADIUS_M;
    const py = toRad(point.latitude - a.latitude) * EARTH_RADIUS_M;
    const len2 = bx * bx + by * by;
    const t = Math.max(0, Math.min(1, len2 > 0 ? (px * bx + py * by) / len2 : 0));
    const offset = Math.hypot(px - t * bx, py - t * by);
    if (!best || offset < best.offset) best = { along: along + t * segment, offset };
    along += segment;
  }
  return best;
}

export function routeDistance(line: LatLng[], from: Point, to: Point): { metres: number; onRoute: boolean } {
  const straight = haversine(from, to);
  const f = projectOntoPolyline(line, from);
  const t = projectOntoPolyline(line, to);
  if (f && t && f.offset <= MAX_OFF_ROUTE_M && t.offset <= MAX_OFF_ROUTE_M && t.along >= f.along) {
    return { metres: Math.max(t.along - f.along + f.offset + t.offset, straight), onRoute: true };
  }
  return { metres: straight * ROAD_FACTOR, onRoute: false };
}

export function stopsBetween(line: LatLng[], from: Point, to: Point, stops: Point[]): number {
  const f = projectOntoPolyline(line, from);
  const t = projectOntoPolyline(line, to);
  if (!f || !t || t.along <= f.along) return 0;
  return stops.filter((s) => {
    const p = projectOntoPolyline(line, s);
    return p && p.offset <= MAX_OFF_ROUTE_M && p.along > f.along + 40 && p.along < t.along - 40;
  }).length;
}

export function smoothSpeed(previous: number | null, sample: number | null): number | null {
  if (sample === null || !Number.isFinite(sample) || sample <= 0) return previous;
  return previous === null ? sample : previous + SPEED_SMOOTHING * (sample - previous);
}

export function etaMinutes(metres: number, speedKmh: number | null, intermediateStops = 0): number {
  const speed =
    speedKmh === null || !Number.isFinite(speedKmh) || speedKmh <= 0
      ? DEFAULT_SPEED_KMH
      : Math.max(MIN_SPEED_KMH, Math.min(MAX_SPEED_KMH, speedKmh));
  const seconds = metres / ((speed * 1000) / 3600) + Math.max(0, intermediateStops) * STOP_DWELL_SECONDS;
  return Math.max(1, Math.ceil(seconds / 60));
}

export const formatDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
