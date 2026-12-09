import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface GlobalScopeState {
  selected: string[] | null;
  setSelected: (selected: string[] | null) => void;
}

export const useGlobalScope = create<GlobalScopeState>()(
  persist(
    (set) => ({
      selected: null,
      setSelected: (selected) => set({ selected }),
    }),
    { name: 'gitmoire.globalScope' },
  ),
);

export const scopedPaths = (candidates: readonly string[], selected: readonly string[] | null): string[] =>
  selected ? candidates.filter((path) => selected.includes(path)) : [...candidates];

export const toggleScopePaths = (
  candidates: readonly string[],
  selected: readonly string[] | null,
  paths: readonly string[],
): string[] | null => {
  const current = new Set(scopedPaths(candidates, selected));
  const allOn = paths.every((path) => current.has(path));
  for (const path of paths) {
    if (allOn) current.delete(path);
    else current.add(path);
  }
  if (current.size === 0) return selected ? [...selected] : null;
  return current.size === candidates.length ? null : [...current];
};
