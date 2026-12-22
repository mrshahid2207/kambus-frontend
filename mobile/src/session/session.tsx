import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setApiToken, setCampusScope, setUnauthorizedHandler } from '../api/client';
import type { Entitlements, LoginResponse, Role } from '../api/types';
import { VARIANT } from '../config';
import { jwtClaims } from '../lib/jwt';
import { LiveSocket } from '../realtime/socket';
import { notify } from '../ui/feedback';
import { secure } from './storage';

export const SESSION_KEY = 'kambus_session';
export interface Session {
  token: string;
  role: Role;
  userId: number;
  /** The driver dashboard asks "trust this device?" once after signing in. */
  askTrust?: boolean;
}

type LiveEvent = { type: string; title?: string; message?: string } & Record<string, unknown>;
interface SessionValue {
  ready: boolean;
  session: Session | null;
  features: string[] | null;
  has: (feature: string) => boolean;
  signIn: (r: LoginResponse) => Promise<void>;
  signOut: () => Promise<void>;
  onLive: (fn: (e: LiveEvent) => void) => () => void;
  campusId: number | null;
  setCampusId: (id: number | null) => void;
  isPlatformAdmin: boolean;
}
const Context = createContext<SessionValue | null>(null);
const BASIC = ['live_gps_tracking', 'push_notifications', 'peer_corroborated_driver_complaints'];

/** Work to finish before the token goes away, such as stopping the GPS task. */
const cleanups = new Set<() => Promise<void> | void>();
export const onSessionEnd = (fn: () => Promise<void> | void) => {
  cleanups.add(fn);
  return () => void cleanups.delete(fn);
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [features, setFeatures] = useState<string[] | null>(null);
  const [campusId, setCampus] = useState<number | null>(null);
  const listeners = useRef(new Set<(e: LiveEvent) => void>());

  const end = useCallback(async (reason?: string) => {
    setApiToken(null);
    for (const fn of cleanups) await Promise.resolve(fn()).catch(() => {});
    await secure.remove(SESSION_KEY).catch(() => {});
    setCampusScope(null);
    setCampus(null);
    setFeatures(null);
    setSession(null);
    if (reason) notify('warn', 'Signed out', reason);
  }, []);

  const loadFeatures = useCallback(async (campus: number | null) => {
    try {
      const data = await api.get<Entitlements>('/campus/me/entitlements', { campus_id: campus });
      setFeatures(data.features);
    } catch {
      // Keep whatever was known; the server still checks every request.
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const raw = await secure.get(SESSION_KEY);
        const saved = raw ? (JSON.parse(raw) as Session) : null;
        if (saved?.token) {
          setApiToken(saved.token);
          setSession(saved);
        }
      } catch {
        await secure.remove(SESSION_KEY).catch(() => {});
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!session) return;
    setUnauthorizedHandler(() => {
      // One sign-out, however many requests fail at once.
      setUnauthorizedHandler(null);
      void end('Your session ended. Please sign in again.');
    });
    void loadFeatures(null);
    const socket = new LiveSocket(session.token, (e) => {
      if (e.type === 'session_terminated') {
        setUnauthorizedHandler(null);
        void end(typeof e.message === 'string' ? e.message : 'You have been signed out.');
        return;
      }
      if (e.type === 'entitlements_updated') void loadFeatures(null);
      listeners.current.forEach((fn) => fn(e));
    });
    socket.start();
    return () => {
      socket.stop();
      setUnauthorizedHandler(null);
    };
  }, [session, end, loadFeatures]);

  const value = useMemo<SessionValue>(() => {
    const isPlatformAdmin = session?.role === 'super_admin' && jwtClaims(session.token).campus_id == null;
    return {
      ready,
      session,
      features,
      campusId,
      isPlatformAdmin,
      has: (f) => session?.role === 'super_admin' || (features ?? BASIC).includes(f),
      setCampusId: (id) => {
        setCampusScope(id);
        setCampus(id);
        void loadFeatures(id);
      },
      signIn: async (r) => {
        const allowed: Role[] = VARIANT === 'ops' ? ['driver', 'admin', 'super_admin'] : ['student', 'parent'];
        if (!r.access_token || !allowed.includes(r.role)) throw new Error('This account cannot use this app.');
        const next: Session = {
          token: r.access_token, role: r.role, userId: r.user_id, askTrust: r.driver?.needs_trust_prompt === true,
        };
        await secure.set(SESSION_KEY, JSON.stringify(next));
        setApiToken(next.token);
        setSession(next);
      },
      signOut: async () => {
        setUnauthorizedHandler(null);
        // Best effort: signing out must work offline too.
        await api.post('/auth/logout', undefined, 4000).catch(() => {});
        await end();
      },
      onLive: (fn) => {
        listeners.current.add(fn);
        return () => void listeners.current.delete(fn);
      },
    };
  }, [ready, session, features, campusId, end, loadFeatures]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(Context);
  if (!value) throw new Error('useSession needs SessionProvider');
  return value;
}

export function useLive(fn: (e: LiveEvent) => void) {
  const { onLive } = useSession();
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => onLive((e) => latest.current(e)), [onLive]);
}
