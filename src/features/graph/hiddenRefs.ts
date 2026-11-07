import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface HiddenRefsState {
  byRepo: Record<string, string[]>;
  hide: (path: string, ref: string) => void;
  show: (path: string, ref: string) => void;
  showAll: (path: string) => void;
}

export const useHiddenRefs = create<HiddenRefsState>()(
  persist(
    (set) => ({
      byRepo: {},
      hide: (path, ref) =>
        set((s) => {
          const current = s.byRepo[path] ?? [];
          if (current.includes(ref)) return s;
          return { byRepo: { ...s.byRepo, [path]: [...current, ref] } };
        }),
      show: (path, ref) =>
        set((s) => {
          const current = s.byRepo[path] ?? [];
          if (!current.includes(ref)) return s;
          const next = current.filter((entry) => entry !== ref);
          const byRepo = { ...s.byRepo };
          if (next.length === 0) delete byRepo[path];
          else byRepo[path] = next;
          return { byRepo };
        }),
      showAll: (path) =>
        set((s) => {
          if (!(path in s.byRepo)) return s;
          const byRepo = { ...s.byRepo };
          delete byRepo[path];
          return { byRepo };
        }),
    }),
    { name: 'gitmoire-hidden-refs' },
  ),
);

const NONE: string[] = [];

export const hiddenRefsFor = (path: string): string[] => useHiddenRefs.getState().byRepo[path] ?? NONE;
