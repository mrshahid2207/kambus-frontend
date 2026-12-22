/** Date and text helpers shared by both apps. */
const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD in the phone's own time zone. toISOString() would give yesterday before 05:30 IST. */
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseServerTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Some endpoints send UTC without a zone.
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const d = new Date(value.includes('T') && !hasZone ? `${value}Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(value: string | null | undefined): string {
  const d = parseServerTime(value);
  if (!d) return '';
  const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${day}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

export function formatDay(value: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!m) return '';
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const busLabel = (n: string | null | undefined) => (!n ? 'No bus' : /^bus/i.test(n) ? n : `Bus ${n}`);

export const COMPLAINT_REASONS: Record<string, string> = {
  driver_not_on_time: 'Driver was late',
  over_speeding_rash_driving: 'Rash or over speeding',
  improper_behaviour: 'Rude behaviour',
  foul_language: 'Foul language',
  harassment: 'Harassment',
  nuisance: 'Nuisance',
  other: 'Something else',
};

export const humanize = (s: string | null | undefined) => {
  const t = (s ?? '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};
