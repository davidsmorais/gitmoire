import { create } from 'zustand';
import type { BisectMark, BisectState } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

interface BisectStore {
  bisect: BisectState | null;
  loading: boolean;
  error: string | null;
  pendingBad: string | null;
  lastPath: string | null;
  refresh: (path: string) => Promise<void>;
  start: (path: string, bad: string, good: string) => Promise<void>;
  mark: (path: string, action: BisectMark, rev?: string | null) => Promise<void>;
  reset: (path: string) => Promise<void>;
  setPendingBad: (oid: string | null) => void;
}

const errorText = (error: unknown) =>
  (error as { message?: string } | undefined)?.message ?? String(error);

let refreshSeq = 0;

async function syncRepoAndGraph(path: string): Promise<void> {
  const [{ useRepo }, { useGraph }] = await Promise.all([
    import('@/features/repository/store'),
    import('@/features/graph/store'),
  ]);
  if (useRepo.getState().repo?.path !== path) return;
  await useRepo.getState().refresh();
  if (useRepo.getState().repo?.path !== path) return;
  await useGraph.getState().reload(path);
}

export const useBisect = create<BisectStore>((set, get) => ({
  bisect: null,
  loading: false,
  error: null,
  pendingBad: null,
  lastPath: null,

  refresh: async (path: string) => {
    const seq = ++refreshSeq;
    set({ loading: true, lastPath: path });
    try {
      const bisect = await ipc.bisectState(path);
      if (seq !== refreshSeq || get().lastPath !== path) return;
      set({ bisect, loading: false, error: null });
    } catch (error) {
      if (seq === refreshSeq && get().lastPath === path) {
        set({ loading: false, error: errorText(error) });
      }
    }
  },

  start: async (path: string, bad: string, good: string) => {
    set({ loading: true, error: null });
    try {
      const bisect = await ipc.bisectStart(path, bad, good);
      set({ bisect, loading: false, pendingBad: null });
      await syncRepoAndGraph(path);
    } catch (error) {
      set({ loading: false, error: errorText(error) });
      throw error;
    }
  },

  mark: async (path: string, action: BisectMark, rev?: string | null) => {
    set({ loading: true, error: null });
    try {
      const bisect = await ipc.bisectMark(path, action, rev ?? null);
      set({ bisect, loading: false });
      await syncRepoAndGraph(path);
    } catch (error) {
      set({ loading: false, error: errorText(error) });
      throw error;
    }
  },

  reset: async (path: string) => {
    set({ loading: true, error: null });
    try {
      const bisect = await ipc.bisectReset(path);
      set({ bisect, loading: false, pendingBad: null });
      await syncRepoAndGraph(path);
    } catch (error) {
      set({ loading: false, error: errorText(error) });
      throw error;
    }
  },

  setPendingBad: (pendingBad: string | null) => set({ pendingBad }),
}));
