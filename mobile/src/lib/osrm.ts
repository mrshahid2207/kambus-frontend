import { OSRM_BASE } from '../config';
import type { LatLng, Point } from './geo';

/** Road line through the points, from the project's own OSRM server. Null when it cannot answer. */
export async function roadRoute(points: Point[]): Promise<LatLng[] | null> {
  if (points.length < 2) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const path = points.map((p) => `${p.longitude},${p.latitude}`).join(';');
    const response = await fetch(`${OSRM_BASE}/route/v1/driving/${path}?overview=full&geometries=geojson`, { signal: controller.signal });
    if (!response.ok) return null;
    const data = (await response.json()) as { routes?: { geometry?: { coordinates?: [number, number][] } }[] };
    const line = data.routes?.[0]?.geometry?.coordinates?.map(([lng, lat]) => [lat, lng] as LatLng);
    return line && line.length > 1 ? line : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
