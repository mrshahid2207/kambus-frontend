import { humanize } from '../../lib/format';

export interface ImportError { row: number; field: string; reason: string }
export interface ImportReport { dry_run: boolean; total_rows: number; ready_count: number; imported_count: number; errors: ImportError[] }

/** A refused import answers with the same report as the check, next to its message. */
export const isReport = (data: unknown): data is ImportReport =>
  Array.isArray((data as ImportReport | null)?.errors) && typeof (data as ImportReport).ready_count === 'number';

/** All problems of a spreadsheet row together, top row first. */
export function groupErrors(errors: ImportError[]) {
  const rows = new Map<number, { field: string; label: string; reason: string }[]>();
  for (const { row, field, reason } of errors) rows.set(row, [...(rows.get(row) ?? []), { field, label: humanize(field), reason }]);
  return [...rows].sort(([a], [b]) => a - b).map(([row, problems]) => ({ row, problems }));
}
