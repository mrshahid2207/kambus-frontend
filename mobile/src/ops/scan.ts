import type { Point } from '../lib/geo';

/** A signed card token is a JWT (two dots); anything else is a roll number. */
export function scanBody(value: string, manual: boolean, position: Point | null) {
  const signed = !manual && value.split('.').length === 3;
  return {
    query: value,
    ...(signed ? { token: value } : { roll_number: value }),
    latitude: position?.latitude ?? null,
    longitude: position?.longitude ?? null,
  };
}
