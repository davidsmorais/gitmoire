import type {
  BranchInfo,
  LfsSnapshot,
  RemoteInfo,
  RepositoryInfo,
  StashInfo,
  StatusSummary,
  SubmoduleInfo,
  TagInfo,
  WorktreeInfo,
} from '@darkmagicstudios/core';

export interface RepoSnapshot {
  repo: RepositoryInfo;
  status: StatusSummary;
  lfs: LfsSnapshot | null;
  branches: BranchInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
  remotes: RemoteInfo[];
  submodules: SubmoduleInfo[];
  worktrees: WorktreeInfo[];
  conflicts: string[];
}

const PREFIX = 'gitmoire:repo-snapshot:';
const MAX_BYTES = 512 * 1024;
const MAX_REPOS = 6;
const WRITE_DELAY = 500;

const pending = new Map<string, number>();
let cachedStorage: Storage | null | undefined;

const storage = (): Storage | null => {
  if (cachedStorage !== undefined) return cachedStorage;
  try {
    cachedStorage = window.localStorage;
  } catch {
    cachedStorage = null;
  }
  return cachedStorage;
};

export const readSnapshot = (path: string): RepoSnapshot | null => {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + path);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RepoSnapshot> | null;
    if (!parsed?.repo || !parsed.status || !Array.isArray(parsed.status.files)) return null;
    if (!Array.isArray(parsed.branches) || !Array.isArray(parsed.tags)) return null;
    return {
      repo: parsed.repo,
      status: parsed.status,
      lfs: parsed.lfs ?? null,
      branches: parsed.branches,
      tags: parsed.tags,
      stashes: parsed.stashes ?? [],
      remotes: parsed.remotes ?? [],
      submodules: parsed.submodules ?? [],
      worktrees: parsed.worktrees ?? [],
      conflicts: parsed.conflicts ?? [],
    };
  } catch {
    return null;
  }
};

const prune = (store: Storage) => {
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_REPOS))) {
    store.removeItem(key);
  }
};

export const writeSnapshot = (path: string, snapshot: RepoSnapshot) => {
  const store = storage();
  if (!store) return;
  const previous = pending.get(path);
  if (previous !== undefined) window.clearTimeout(previous);
  const timer = window.setTimeout(() => {
    pending.delete(path);
    try {
      const raw = JSON.stringify(snapshot);
      if (raw.length > MAX_BYTES) return;
      store.setItem(PREFIX + path, raw);
      prune(store);
    } catch {
      return;
    }
  }, WRITE_DELAY);
  pending.set(path, timer);
};
