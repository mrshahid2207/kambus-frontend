import { API_BASE } from '../config';

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the request never reached the server. */
    readonly status: number,
    /** The whole answer, for calls that explain an error in more than one sentence. */
    readonly data: unknown = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Json = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type Query = Record<string, string | number | boolean | null | undefined>;

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;
let campusScope: number | null = null;

export const setApiToken = (value: string | null) => {
  token = value;
};
export const getApiToken = () => token;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};
/** Platform super admins look at one campus at a time; null means their own scope. */
export const setCampusScope = (id: number | null) => {
  campusScope = id;
};

/** Same endpoints as applyCampusScope() in the web admin: only these accept campus_id. */
export function isCampusScoped(method: Method, path: string): boolean {
  if (method === 'GET') return /^(\/admin\/(dashboard|buses|routes|stops|students|parents)|\/parent\/list)$/.test(path);
  if (method === 'DELETE') return /^\/admin\/students\/\d+(\/permanent)?$/.test(path);
  if (method === 'POST') return /^\/admin\/students\/\d+\/reactivate$/.test(path);
  return false;
}

export function buildUrl(path: string, query?: Query): string {
  const parts = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return API_BASE + path + (parts.length ? `?${parts.join('&')}` : '');
}

/** FastAPI sends detail as text, or as a list of field errors. */
export function errorText(data: unknown, status: number): string {
  const detail = (data as Json | null)?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d) => String((d as Json)?.msg ?? '').replace(/^Value error, /, '')).filter(Boolean).join('\n');
  }
  if (status >= 500) return 'The server is not responding. Please try again in a moment.';
  return `Something went wrong (${status}).`;
}

async function request<T>(method: Method, path: string, opts: { query?: Query; body?: unknown; timeoutMs?: number; bytes?: boolean } = {}) {
  const query = { ...opts.query };
  if (campusScope && query.campus_id === undefined && isCampusScoped(method, path)) query.campus_id = campusScope;

  // fetch itself writes the Content-Type of a form, because it holds the boundary.
  const form = opts.body instanceof FormData ? opts.body : null;
  const sentToken = token;
  const controller = new AbortController();
  // Free Render instances can take most of a minute to wake up.
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60_000);
  let response: Response;
  let data: unknown = null;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
        ...(sentToken ? { Authorization: `Bearer ${sentToken}` } : {}),
      },
      body: form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
    data = opts.bytes && response.ok ? await response.arrayBuffer() : await response.json().catch(() => null);
  } catch {
    throw new ApiError('Please check your internet connection and try again.', 0);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    // Ignore a late 401 that belongs to a session that has already been replaced.
    if (response.status === 401 && sentToken && sentToken === token) onUnauthorized?.();
    throw new ApiError(errorText(data, response.status), response.status, data);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T = Json>(path: string, body?: unknown, timeoutMs?: number) => request<T>('POST', path, { body, timeoutMs }),
  patch: <T = Json>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  upload: <T = Json>(path: string, form: FormData, query?: Query, timeoutMs?: number) => request<T>('POST', path, { body: form, query, timeoutMs }),
  download: (path: string) => request<ArrayBuffer>('GET', path, { bytes: true }),
  del: <T = Json>(path: string, query?: Query) => request<T>('DELETE', path, { query }),
};
