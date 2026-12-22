import type { DriverStop } from '../api/types';
import { haversine, Point } from './geo';

/** Which stops the driver has passed. Same rules as driver.js. */
const ARRIVAL_M = 80;
const DRIVE_BY_NEAR_M = 150;
const DRIVE_BY_AWAY_M = 250;

export interface Progress {
  passed: ReadonlySet<number>;
  closest: { id: number; metres: number } | null;
}
export const newProgress = (passed: Iterable<number> = []): Progress => ({ passed: new Set(passed), closest: null });

/** A stop before a passed one counts as passed too, so a skipped stop cannot block the route. */
export function markPassed(stops: DriverStop[], passed: ReadonlySet<number>, ids: Iterable<number>): Set<number> {
  const next = new Set([...passed, ...ids]);
  let last = -1;
  stops.forEach((s, i) => {
    if (next.has(s.stop_id)) last = i;
  });
  for (let i = 0; i < last; i++) next.add(stops[i].stop_id);
  return next;
}

export function advance(stops: DriverStop[], progress: Progress, position: Point): Progress {
  let { passed, closest } = progress;
  for (;;) {
    const remaining = stops.filter((s) => !passed.has(s.stop_id));
    if (!remaining.length) return { passed, closest: null };

    let reached = -1;
    for (let i = remaining.length - 1; i >= 1; i--) {
      if (haversine(position, remaining[i]) <= ARRIVAL_M) {
        reached = i;
        break;
      }
    }
    if (reached > 0) {
      passed = markPassed(stops, passed, remaining.slice(0, reached + 1).map((s) => s.stop_id));
      closest = null;
      continue;
    }

    const next = remaining[0];
    const distance = haversine(position, next);
    const best = closest?.id === next.stop_id ? Math.min(closest.metres, distance) : distance;
    const drovePast = best <= DRIVE_BY_NEAR_M && distance - best >= DRIVE_BY_AWAY_M;
    if (distance <= ARRIVAL_M || drovePast) {
      passed = markPassed(stops, passed, [next.stop_id]);
      closest = null;
      continue;
    }
    return { passed, closest: { id: next.stop_id, metres: best } };
  }
}
