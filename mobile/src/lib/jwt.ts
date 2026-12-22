/** Reads claims for display decisions only. The server is what enforces them. */
export function jwtClaims(token: string | null): { campus_id?: number | null; role?: string } {
  try {
    const part = (token ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return {};
  }
}
