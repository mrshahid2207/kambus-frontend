import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Loads data when a screen gains focus and, with pollMs, keeps it fresh while
 * the screen is visible and the app is open. Late answers from an older
 * request are dropped, and an error keeps the last good data on screen.
 */
export function useLoad<R>(load: () => Promise<R>, pollMs?: number) {
  const [data, setData] = useState<R | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const run = useRef(0);
  const busy = useRef(false);
  const alive = useRef(true);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  }, [load]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    busy.current = true;
    try {
      const result = await latest.current();
      if (mine !== run.current || !alive.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (mine === run.current && alive.current) setError(e instanceof Error ? e.message : 'Could not load.');
    } finally {
      if (mine === run.current) busy.current = false;
    }
  }, []);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    if (alive.current) setRefreshing(false);
  }, [reload]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      const sub = AppState.addEventListener('change', (state) => state === 'active' && void reload());
      const timer = pollMs
        ? setInterval(() => {
            if (AppState.currentState === 'active' && !busy.current) void reload();
          }, pollMs)
        : null;
      return () => {
        sub.remove();
        if (timer) clearInterval(timer);
      };
    }, [reload, pollMs]),
  );
  return { data, error, loading: data === null && error === null, reload, refresh, refreshing, setData };
}

/** Runs one action at a time and says whether it is running. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, run] as const;
}
