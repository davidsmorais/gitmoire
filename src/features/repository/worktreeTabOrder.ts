export function groupWorktreeTab(
  tabs: readonly string[],
  path: string,
  mainPath: string,
  worktreeMainPaths: Record<string, string>,
): string[] {
  if (!tabs.includes(path)) return [...tabs];
  const family = (tab: string) => tab === mainPath || worktreeMainPaths[tab] === mainPath;
  const rest = tabs.filter((tab) => tab !== path);
  let anchor = -1;
  rest.forEach((tab, index) => {
    if (family(tab)) anchor = index;
  });
  if (anchor < 0) return [...tabs];
  rest.splice(anchor + 1, 0, path);
  return rest;
}

export function regroupWorktreeTabs(
  tabs: readonly string[],
  worktreeMainPaths: Record<string, string>,
): string[] {
  return tabs.reduce<string[]>((acc, tab) => {
    const mainPath = worktreeMainPaths[tab];
    const next = [...acc, tab];
    return mainPath ? groupWorktreeTab(next, tab, mainPath, worktreeMainPaths) : next;
  }, []);
}
