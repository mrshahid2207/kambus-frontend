export const VARIANT: 'rider' | 'ops' = process.env.EXPO_PUBLIC_APP_VARIANT === 'ops' ? 'ops' : 'rider';

export const API_BASE = (process.env.EXPO_PUBLIC_API_BASE ?? 'https://kambus-backend.onrender.com').replace(/\/$/, '');
export const WS_BASE = API_BASE.replace(/^http/, 'ws');
export const OSRM_BASE = (process.env.EXPO_PUBLIC_OSRM_BASE ?? 'https://kambus-orsm.onrender.com').replace(/\/$/, '');

/** Used only until the server sends college_location for the campus. */
export const DEFAULT_COLLEGE = { latitude: 18.054145359568437, longitude: 79.53558731724873, name: 'KITSW / College' };
