import type { WorktreeInfo } from '@darkmagicstudios/core';

export type WorktreeListState = WorktreeInfo[] | 'loading' | 'error';

export type AgentsInventoryRow = {
  main: WorktreeInfo;
  linked: WorktreeInfo[];
  labelName: string;
};

export function inventoryBasename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function stubWorktree(path: string, isMain: boolean): WorktreeInfo {
  return {
    name: inventoryBasename(path),
    displayName: inventoryBasename(path),
    path,
    branch: null,
    headOid: null,
    isMain,
    isCurrent: false,
    isLocked: false,
    isDetached: false,
    isMissing: false,
    isDirty: null,
    changedFileCount: null,
    isMerged: false,
  };
}

function worktreeFromList(
  lists: Record<string, WorktreeListState>,
  mainPath: string,
  path: string,
  isMain: boolean,
): WorktreeInfo {
  const list = lists[mainPath];
  if (!list || list === 'loading' || list === 'error') return stubWorktree(path, isMain);
  const hit = list.find((w) => w.path === path);
  return hit ?? stubWorktree(path, isMain);
}

export function mainPathsForOpenTabs(
  repoTabs: string[],
  worktreeTabs: string[],
  worktreeMainPaths: Record<string, string>,
): string[] {
  const mains = new Set<string>();
  for (const tab of repoTabs) {
    const isWt = worktreeTabs.includes(tab);
    const main = isWt ? (worktreeMainPaths[tab] ?? tab) : tab;
    mains.add(main);
  }
  return Array.from(mains);
}

export function mergeOpenTabsIntoInventory(
  byMain: Map<string, AgentsInventoryRow>,
  repoTabs: string[],
  worktreeTabs: string[],
  worktreeMainPaths: Record<string, string>,
  lists: Record<string, WorktreeListState>,
  hiddenPaths: Set<string>,
): void {
  for (const tab of repoTabs) {
    if (hiddenPaths.has(tab)) continue;
    const isWt = worktreeTabs.includes(tab);
    const mainPath = isWt ? (worktreeMainPaths[tab] ?? tab) : tab;

    let row = byMain.get(mainPath);
    if (!row) {
      const list = lists[mainPath];
      const mainFromList =
        list && list !== 'loading' && list !== 'error' ? list.find((w) => w.isMain) : null;
      row = {
        main: mainFromList ?? stubWorktree(mainPath, true),
        linked: [],
        labelName: inventoryBasename(mainPath),
      };
      byMain.set(mainPath, row);
    }

    if (isWt) {
      if (row.linked.some((w) => w.path === tab)) continue;
      row.linked.push(worktreeFromList(lists, mainPath, tab, false));
    } else if (tab === mainPath) {
      row.main = worktreeFromList(lists, mainPath, tab, true);
    }
  }
}

export function openTabInventoryRows(
  repoTabs: string[],
  worktreeTabs: string[],
  worktreeMainPaths: Record<string, string>,
  lists: Record<string, WorktreeListState>,
  hiddenPaths: Set<string>,
): AgentsInventoryRow[] {
  const byMain = new Map<string, AgentsInventoryRow>();
  mergeOpenTabsIntoInventory(byMain, repoTabs, worktreeTabs, worktreeMainPaths, lists, hiddenPaths);
  const open = new Set(repoTabs.filter((p) => !hiddenPaths.has(p)));
  return Array.from(byMain.values())
    .filter((row) => open.has(row.main.path) || row.linked.some((w) => open.has(w.path)))
    .map((row) => {
      const list = lists[row.main.path];
      if (!Array.isArray(list)) return row;
      const known = new Set(row.linked.map((w) => w.path));
      const extra = list.filter((w) => !w.isMain && !known.has(w.path) && !hiddenPaths.has(w.path));
      return extra.length > 0 ? { ...row, linked: [...row.linked, ...extra] } : row;
    });
}
