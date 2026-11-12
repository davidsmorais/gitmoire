export interface RepoSessionScope {
  mainPath: string;
  worktreePaths: readonly string[];
  worktreeMainPaths: Readonly<Record<string, string>>;
}

export function pathKey(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

function resolvedMainPath(
  repoPath: string,
  worktreeMainPaths: Readonly<Record<string, string>>,
): string | null {
  const key = pathKey(repoPath);
  for (const [worktree, main] of Object.entries(worktreeMainPaths)) {
    if (pathKey(worktree) === key) return main;
  }
  return null;
}

export function repoSessionScope(
  mainPath: string,
  worktreePaths: readonly string[] = [],
  worktreeMainPaths: Readonly<Record<string, string>> = {},
): RepoSessionScope {
  return { mainPath, worktreePaths, worktreeMainPaths };
}

export function sessionInRepoScope(repoPath: string, scope: RepoSessionScope): boolean {
  if (!repoPath || !scope.mainPath) return false;
  const key = pathKey(repoPath);
  const mainKey = pathKey(scope.mainPath);
  if (key === mainKey) return true;
  if (scope.worktreePaths.some((path) => pathKey(path) === key)) return true;
  const known = resolvedMainPath(repoPath, scope.worktreeMainPaths);
  return known !== null && pathKey(known) === mainKey;
}

export function worktreeForSession(repoPath: string, scope: RepoSessionScope): string | null {
  if (!repoPath) return null;
  const key = pathKey(repoPath);
  if (key === pathKey(scope.mainPath)) return null;
  const linked = scope.worktreePaths.find((path) => pathKey(path) === key);
  if (linked) return linked;
  const known = resolvedMainPath(repoPath, scope.worktreeMainPaths);
  return known !== null && pathKey(known) === pathKey(scope.mainPath) ? repoPath : null;
}

export function sessionsInRepoScope<T extends { repoPath: string }>(
  sessions: readonly T[],
  scope: RepoSessionScope,
): T[] {
  return sessions.filter((session) => sessionInRepoScope(session.repoPath, scope));
}
