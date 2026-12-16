import { create } from 'zustand';
import type {
  BranchDetail,
  BranchInfo,
  LfsSnapshot,
  RecentRepository,
  RemoteInfo,
  RepositoryInfo,
  StashInfo,
  StatusSummary,
  SubmoduleInfo,
  TagInfo,
  WorktreeInfo,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { readSnapshot, writeSnapshot, type RepoSnapshot } from './snapshotCache';

interface RepoState {
  repo: RepositoryInfo | null;
  status: StatusSummary | null;
  lfs: LfsSnapshot | null;
  branches: BranchInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
  statusVersion: number;
  explorerVersion: number;
  remotes: RemoteInfo[];
  submodules: SubmoduleInfo[];
  worktrees: WorktreeInfo[];
  conflicts: string[];
  recents: RecentRepository[];
  busy: string | null;
  opening: string | null;
  refreshing: boolean;
  profileId: string | null;
  lastFetchAt: number | null;

  loadRecents: () => Promise<void>;
  open: (path: string) => Promise<RepositoryInfo>;
  close: () => void;
  refresh: () => Promise<void>;
  refreshStatus: (options?: { includeLfs?: boolean }) => Promise<void>;
  refreshWorktrees: () => Promise<void>;
  refreshLfs: () => Promise<void>;
  applyBranchDetails: (path: string, details: BranchDetail[]) => void;
  lfsBannerDismissed: boolean;
  dismissLfsBanner: () => void;
  setBusy: (label: string | null) => void;
  setProfileId: (profileId: string | null) => void;
  markFetched: () => void;
}

let openSeq = 0;
let fullSeq = 0;
let statusSeq = 0;
let dirtySeq = 0;
let lfsSeq = 0;
let detailSeq = 0;
let detailPath: string | null = null;
let detailInFlight: Promise<void> | null = null;

const snapshots = new Map<string, RepoSnapshot>();

const cachedSnapshot = (path: string): RepoSnapshot | null => {
  const existing = snapshots.get(path);
  if (existing) return existing;
  const stored = readSnapshot(path);
  if (stored) snapshots.set(path, stored);
  return stored;
};

const touchesGitattributes = (status: StatusSummary): boolean =>
  status.files.some((file) => file.path.split(/[\\/]/).pop() === '.gitattributes');

export function mergeKnownDirty(next: WorktreeInfo[], previous: WorktreeInfo[]): WorktreeInfo[] {
  const known = new Map(
    previous.map((wt) => [
      wt.path,
      {
        isDirty: wt.isDirty ?? null,
        changedFileCount: wt.changedFileCount ?? null,
      },
    ]),
  );
  return next.map((wt) => {
    if (wt.isCurrent || wt.isMissing) return wt;
    const prev = known.get(wt.path);
    if (!prev) return wt;
    const isDirty = wt.isDirty === null ? prev.isDirty : wt.isDirty;
    const changedFileCount =
      wt.changedFileCount === null || wt.changedFileCount === undefined
        ? prev.changedFileCount
        : wt.changedFileCount;
    if (isDirty === wt.isDirty && changedFileCount === wt.changedFileCount) return wt;
    return { ...wt, isDirty, changedFileCount };
  });
}

const updateWorktreesSnapshot = (path: string, worktrees: WorktreeInfo[]) => {
  const snapshot = snapshots.get(path);
  if (snapshot) {
    const next = { ...snapshot, worktrees };
    snapshots.set(path, next);
    writeSnapshot(path, next);
  }
};

function worktreeMembershipChanged(prevPaths: Set<string> | null, status: StatusSummary): boolean {
  if (prevPaths === null) return true;
  if (status.files.length !== prevPaths.size) return true;
  return status.files.some((file) => !prevPaths.has(file.path));
}

const loadBranchDetails = (path: string): Promise<void> => {
  if (detailInFlight && detailPath === path) return detailInFlight;
  const seq = ++detailSeq;
  detailPath = path;
  const request = ipc
    .branchDetails(path)
    .then((details) => {
      if (seq === detailSeq) useRepo.getState().applyBranchDetails(path, details);
    })
    .catch(() => undefined)
    .finally(() => {
      if (seq === detailSeq) detailInFlight = null;
    });
  detailInFlight = request;
  return request;
};

export const useRepo = create<RepoState>((set, get) => ({
  repo: null,
  status: null,
  lfs: null,
  lfsBannerDismissed: false,
  branches: [],
  tags: [],
  stashes: [],
  statusVersion: 0,
  explorerVersion: 0,
  remotes: [],
  submodules: [],
  worktrees: [],
  conflicts: [],
  recents: [],
  busy: null,
  opening: null,
  refreshing: false,
  profileId: null,
  lastFetchAt: null,

  loadRecents: async () => {
    const recents = await ipc.recentRepositories();
    set({ recents });
  },

  open: async (path: string) => {
    const seq = ++openSeq;
    set({ opening: path });
    let repo: RepositoryInfo;
    try {
      repo = await ipc.openRepository(path);
    } catch (error) {
      if (seq === openSeq) set({ opening: null });
      throw error;
    }
    if (seq !== openSeq) return repo;
    const cached = cachedSnapshot(repo.path);
    if (cached) {
      set({
        repo,
        profileId: null,
        lastFetchAt: null,
        opening: null,
        refreshing: false,
        status: cached.status,
        lfs: cached.lfs,
        lfsBannerDismissed: false,
        branches: cached.branches,
        tags: cached.tags,
        stashes: cached.stashes,
        remotes: cached.remotes,
        submodules: cached.submodules,
        worktrees: cached.worktrees,
        conflicts: cached.conflicts,
        statusVersion: get().statusVersion + 1,
        explorerVersion: get().explorerVersion + 1,
      });
      void get().refresh();
    } else {
      set({
        repo,
        profileId: null,
        lastFetchAt: null,
        opening: null,
        refreshing: true,
        status: null,
        lfs: null,
        lfsBannerDismissed: false,
        branches: [],
        tags: [],
        stashes: [],
        remotes: [],
        submodules: [],
        worktrees: [],
        conflicts: [],
      });
      try {
        await get().refresh();
      } finally {
        if (seq === openSeq) set({ refreshing: false });
      }
    }
    void ipc
      .configGet(repo.path, 'gitmoire.profile')
      .then((profileId) => {
        if (seq === openSeq && get().repo?.path === repo.path) set({ profileId });
      })
      .catch(() => undefined);
    void import('@/features/ui/store').then(({ useUi }) => {
      useUi.getState().addRepoTab(repo.path);
      useUi.getState().markWorktreeTab(repo.path, repo.isWorktree, repo.mainPath ?? null);
    });
    void get().loadRecents();
    return repo;
  },

  close: () =>
    set({
      repo: null,
      status: null,
      lfs: null,
      lfsBannerDismissed: false,
      branches: [],
      tags: [],
      stashes: [],
      remotes: [],
      submodules: [],
      worktrees: [],
      conflicts: [],
      opening: null,
      refreshing: false,
      profileId: null,
      lastFetchAt: null,
    }),

  refresh: async () => {
    const { repo } = get();
    if (!repo) return;
    const path = repo.path;
    const seq = ++fullSeq;
    const statusEpoch = ++statusSeq;
    const lfsEpoch = ++lfsSeq;
    const [info, { status, lfs }, branches, tags, stashes, remotes, submodules, conflicts, worktrees] =
      await Promise.all([
        ipc.repoInfo(path),
        ipc.workingStatus(path),
        ipc.branches(path),
        ipc.tags(path),
        ipc.stashes(path),
        ipc.remotes(path),
        ipc.submodules(path),
        ipc.conflicts(path),
        ipc.worktrees(path, false).catch(() => [] as WorktreeInfo[]),
      ]);
    if (get().repo?.path !== path || seq !== fullSeq) return;
    const merged = mergeKnownDirty(worktrees, get().worktrees);
    const lfsPatch = lfsEpoch === lfsSeq ? { lfs } : {};
    if (statusEpoch === statusSeq) {
      set((state) => ({
        repo: info,
        status,
        ...lfsPatch,
        branches,
        tags,
        stashes,
        remotes,
        submodules,
        worktrees: merged,
        conflicts,
        statusVersion: state.statusVersion + 1,
        explorerVersion: state.explorerVersion + 1,
      }));
      snapshots.set(path, {
        repo: info,
        status,
        lfs: lfsEpoch === lfsSeq ? lfs : get().lfs,
        branches,
        tags,
        stashes,
        remotes,
        submodules,
        worktrees: merged,
        conflicts,
      });
      const snapshot = snapshots.get(path);
      if (snapshot) writeSnapshot(path, snapshot);
    } else {
      set({ repo: info, ...lfsPatch, branches, tags, stashes, remotes, submodules, worktrees: merged });
    }
    void loadBranchDetails(path);
    if (merged.some((wt) => !wt.isCurrent && !wt.isMissing)) {
      const dirtyEpoch = ++dirtySeq;
      void ipc
        .worktrees(path)
        .then((full) => {
          if (get().repo?.path !== path || dirtyEpoch !== dirtySeq) return;
          set({ worktrees: full });
          updateWorktreesSnapshot(path, full);
        })
        .catch(() => undefined);
    }
  },

  refreshWorktrees: async () => {
    const { repo, worktrees } = get();
    if (!repo) return;
    if (!worktrees.some((wt) => !wt.isCurrent && !wt.isMissing)) return;
    const path = repo.path;
    const dirtyEpoch = ++dirtySeq;
    const full = await ipc.worktrees(path).catch(() => null);
    if (!full || get().repo?.path !== path || dirtyEpoch !== dirtySeq) return;
    set({ worktrees: full });
    updateWorktreesSnapshot(path, full);
  },

  refreshStatus: async ({ includeLfs = false } = {}) => {
    const { repo } = get();
    if (!repo) return;
    const path = repo.path;
    const statusEpoch = ++statusSeq;
    const lfsEpoch = includeLfs ? ++lfsSeq : null;
    const prevStatus = get().status;
    const prevPaths = prevStatus === null ? null : new Set(prevStatus.files.map((file) => file.path));
    const [{ status, lfs }, conflicts] = await Promise.all([
      includeLfs ? ipc.workingStatus(path) : ipc.status(path).then((status) => ({ status, lfs: null })),
      ipc.conflicts(path),
    ]);
    if (get().repo?.path !== path) return;
    const lfsPatch = lfsEpoch === lfsSeq ? { lfs } : {};
    if (statusEpoch !== statusSeq) {
      if (lfsEpoch === lfsSeq) {
        set(lfsPatch);
        const snapshot = snapshots.get(path);
        if (snapshot) snapshots.set(path, { ...snapshot, ...lfsPatch });
      }
      return;
    }
    set((state) => ({
      status,
      conflicts,
      ...lfsPatch,
      statusVersion: state.statusVersion + 1,
      explorerVersion: state.explorerVersion + (worktreeMembershipChanged(prevPaths, status) ? 1 : 0),
    }));
    const snapshot = snapshots.get(path);
    if (snapshot) snapshots.set(path, { ...snapshot, status, conflicts, ...lfsPatch });
    if (!includeLfs && touchesGitattributes(status)) await get().refreshLfs();
  },

  refreshLfs: async () => {
    const { repo } = get();
    if (!repo) return;
    const path = repo.path;
    const seq = ++lfsSeq;
    const lfs = await ipc.lfsStatus(path).catch(() => null);
    if (get().repo?.path !== path || seq !== lfsSeq) return;
    set({ lfs });
    const snapshot = snapshots.get(path);
    if (snapshot) snapshots.set(path, { ...snapshot, lfs });
  },

  applyBranchDetails: (path, details) => {
    if (get().repo?.path !== path) return;
    const byName = new Map(details.map((detail) => [detail.name, detail]));
    const branches = get().branches.map((branch) => {
      const detail = byName.get(branch.name);
      if (!detail || branch.isRemote) return branch;
      return {
        ...branch,
        ahead: detail.ahead,
        behind: detail.behind,
        lastCommitTime: detail.lastCommitTime,
      };
    });
    set({ branches });
    const snapshot = snapshots.get(path);
    if (snapshot) {
      const next = { ...snapshot, branches };
      snapshots.set(path, next);
      writeSnapshot(path, next);
    }
  },

  dismissLfsBanner: () => set({ lfsBannerDismissed: true }),

  setBusy: (busy) => set({ busy }),
  markFetched: () => set({ lastFetchAt: Date.now() }),
  setProfileId: (profileId) => set({ profileId }),
}));
