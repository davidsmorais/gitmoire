import { create } from 'zustand';
import type {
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
  refreshStatus: () => Promise<void>;
  refreshLfs: () => Promise<void>;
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

const touchesGitattributes = (status: StatusSummary): boolean =>
  status.files.some((file) => file.path.split(/[\\/]/).pop() === '.gitattributes');

function mergeKnownDirty(next: WorktreeInfo[], previous: WorktreeInfo[]): WorktreeInfo[] {
  const known = new Map(previous.map((wt) => [wt.path, wt.isDirty]));
  return next.map((wt) =>
    wt.isDirty === null && !wt.isCurrent && known.get(wt.path) != null
      ? { ...wt, isDirty: known.get(wt.path) ?? null }
      : wt,
  );
}

function worktreeMembershipChanged(prevPaths: Set<string> | null, status: StatusSummary): boolean {
  if (prevPaths === null) return true;
  if (status.files.length !== prevPaths.size) return true;
  return status.files.some((file) => !prevPaths.has(file.path));
}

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
    const previousPath = get().repo?.path;
    set({ opening: path });
    let repo: RepositoryInfo;
    try {
      repo = await ipc.openRepository(path);
    } catch (error) {
      if (seq === openSeq) set({ opening: null });
      throw error;
    }
    if (seq !== openSeq) return repo;
    if (previousPath !== undefined && previousPath !== repo.path) {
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
    } else {
      set({ repo, profileId: null, lastFetchAt: null, opening: null, refreshing: true });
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
    try {
      await get().refresh();
    } finally {
      if (seq === openSeq) set({ refreshing: false });
    }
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
    const [info, status, lfs, branches, tags, stashes, remotes, submodules, conflicts, worktrees] =
      await Promise.all([
        ipc.repoInfo(path),
        ipc.status(path),
        ipc.lfsStatus(path).catch(() => null),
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
    } else {
      set({ repo: info, ...lfsPatch, branches, tags, stashes, remotes, submodules, worktrees: merged });
    }
    if (merged.some((wt) => !wt.isCurrent && !wt.isMissing)) {
      const dirtyEpoch = ++dirtySeq;
      void ipc
        .worktrees(path)
        .then((full) => {
          if (get().repo?.path !== path || dirtyEpoch !== dirtySeq) return;
          set({ worktrees: full });
        })
        .catch(() => undefined);
    }
  },

  refreshStatus: async () => {
    const { repo } = get();
    if (!repo) return;
    const path = repo.path;
    const statusEpoch = ++statusSeq;
    const prevStatus = get().status;
    const prevPaths = prevStatus === null ? null : new Set(prevStatus.files.map((file) => file.path));
    const [status, conflicts] = await Promise.all([ipc.status(path), ipc.conflicts(path)]);
    if (get().repo?.path !== path || statusEpoch !== statusSeq) return;
    set((state) => ({
      status,
      conflicts,
      statusVersion: state.statusVersion + 1,
      explorerVersion: state.explorerVersion + (worktreeMembershipChanged(prevPaths, status) ? 1 : 0),
    }));
    if (touchesGitattributes(status)) await get().refreshLfs();
  },

  refreshLfs: async () => {
    const { repo } = get();
    if (!repo) return;
    const path = repo.path;
    const seq = ++lfsSeq;
    const lfs = await ipc.lfsStatus(path).catch(() => null);
    if (get().repo?.path !== path || seq !== lfsSeq) return;
    set({ lfs });
  },

  dismissLfsBanner: () => set({ lfsBannerDismissed: true }),

  setBusy: (busy) => set({ busy }),
  markFetched: () => set({ lastFetchAt: Date.now() }),
  setProfileId: (profileId) => set({ profileId }),
}));
