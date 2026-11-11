import { useEffect } from 'react';
import { create } from 'zustand';
import type { WorkingStat } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

export const WORKING_STAT_INTERVAL_MS = 5000;
export const WORKING_STAT_FRESH_MS = 1000;

interface Entry {
  stat: WorkingStat | null;
  loading: boolean;
  error: string | null;
  updatedAt: number;
}

interface WorkingStatState {
  entries: Record<string, Entry>;
}

const EMPTY_ENTRY: Entry = { stat: null, loading: false, error: null, updatedAt: 0 };

export const useWorkingStatStore = create<WorkingStatState>(() => ({ entries: {} }));

const inflight = new Map<string, Promise<void>>();
const subscribers = new Map<string, number>();
let timer: ReturnType<typeof setInterval> | null = null;
let focusBound = false;

const BS = String.fromCharCode(92);

export const workingStatKey = (path: string): string => path.replaceAll(BS, '/').replace(/\/+$/, '');

const patch = (key: string, next: Partial<Entry>) =>
  useWorkingStatStore.setState((s) => ({
    entries: { ...s.entries, [key]: { ...(s.entries[key] ?? EMPTY_ENTRY), ...next } },
  }));

export const refreshWorkingStat = (path: string): Promise<void> => {
  const key = workingStatKey(path);
  const existing = inflight.get(key);
  if (existing) return existing;
  const current = useWorkingStatStore.getState().entries[key];
  if (!current?.stat) patch(key, { loading: true });
  const request = ipc
    .workingStat(path)
    .then((stat) => patch(key, { stat, loading: false, error: null, updatedAt: Date.now() }))
    .catch((e: unknown) =>
      patch(key, { loading: false, error: e instanceof Error ? e.message : String(e), updatedAt: Date.now() }),
    )
    .finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
};

const refreshSubscribed = () => {
  for (const key of subscribers.keys()) void refreshWorkingStat(key);
};

const onFocus = () => refreshSubscribed();

const startPolling = () => {
  if (!timer) timer = setInterval(refreshSubscribed, WORKING_STAT_INTERVAL_MS);
  if (!focusBound && typeof window !== 'undefined') {
    window.addEventListener('focus', onFocus);
    focusBound = true;
  }
};

const stopPolling = () => {
  if (timer) clearInterval(timer);
  timer = null;
  if (focusBound && typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
  focusBound = false;
};

export const subscribeWorkingStat = (path: string): (() => void) => {
  const key = workingStatKey(path);
  const count = subscribers.get(key) ?? 0;
  subscribers.set(key, count + 1);
  startPolling();
  const entry = useWorkingStatStore.getState().entries[key];
  if (!entry || Date.now() - entry.updatedAt > WORKING_STAT_FRESH_MS) void refreshWorkingStat(path);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (subscribers.get(key) ?? 1) - 1;
    if (left <= 0) {
      subscribers.delete(key);
      useWorkingStatStore.setState((s) => {
        const { [key]: _removed, ...entries } = s.entries;
        return { entries };
      });
    } else subscribers.set(key, left);
    if (subscribers.size === 0) stopPolling();
  };
};

export const resetWorkingStatCache = () => {
  stopPolling();
  subscribers.clear();
  inflight.clear();
  useWorkingStatStore.setState({ entries: {} });
};

export const useWorkingStat = (
  path: string | null,
  opts?: { enabled?: boolean },
): { stat: WorkingStat | null; loading: boolean; error: string | null } => {
  const enabled = opts?.enabled ?? true;
  const active = enabled && path ? path : null;
  const entry = useWorkingStatStore((s) => (active ? s.entries[workingStatKey(active)] : undefined));
  useEffect(() => {
    if (!active) return;
    return subscribeWorkingStat(active);
  }, [active]);
  return {
    stat: entry?.stat ?? null,
    loading: entry?.loading ?? false,
    error: entry?.error ?? null,
  };
};
