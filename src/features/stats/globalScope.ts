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

const pathKey = (path: string): string =>
  path
    .replace(/^\\\\\?\\/, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();

const worktreeResolver = (worktreeMainPaths: Readonly<Record<string, string>>, worktreeTabs: readonly string[]) => {
  const mains = new Map(Object.entries(worktreeMainPaths).map(([path, main]) => [pathKey(path), main]));
  const worktrees = new Set([...mains.keys(), ...worktreeTabs.map(pathKey)]);
  return (path: string): string | null => {
    const key = pathKey(path);
    if (!worktrees.has(key)) return path;
    return mains.get(key) ?? null;
  };
};

export const globalCandidatePaths = (
  current: string | null,
  recents: readonly string[],
  worktreeMainPaths: Readonly<Record<string, string>>,
  worktreeTabs: readonly string[],
): string[] => {
  const resolve = worktreeResolver(worktreeMainPaths, worktreeTabs);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const path of [...(current ? [current] : []), ...recents]) {
    const resolved = resolve(path);
    if (!resolved) continue;
    const key = pathKey(resolved);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(resolved);
  }
  return result;
};

export const sanitizeSelection = (
  selected: readonly string[] | null,
  candidates: readonly string[],
  worktreeMainPaths: Readonly<Record<string, string>>,
  worktreeTabs: readonly string[],
): string[] | null => {
  if (!selected) return null;
  const resolve = worktreeResolver(worktreeMainPaths, worktreeTabs);
  const wanted = new Set<string>();
  for (const path of selected) {
    const resolved = resolve(path);
    if (resolved) wanted.add(pathKey(resolved));
  }
  const kept = candidates.filter((path) => wanted.has(pathKey(path)));
  if (kept.length === 0 || kept.length === candidates.length) return null;
  return kept;
};

export const scopedPaths =(candidates: readonly string[], selected: readonly string[] | null): string[] =>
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
