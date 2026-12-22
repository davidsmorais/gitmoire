import { failToast } from '@/shared/copy';
import { create } from 'zustand';
import { toast } from 'sonner';
import { ipc } from '@/core/ipc';

export type UndoKind =
  | 'commit'
  | 'checkout'
  | 'merge'
  | 'squashMerge'
  | 'cherryPick'
  | 'rebase'
  | 'reset'
  | 'revert'
  | 'branchCreate'
  | 'branchDelete'
  | 'branchRename'
  | 'discard';

interface Snapshot {
  headRef: string | null;
  headOid: string | null;
  detached: boolean;
}

export interface UndoEntry {
  repoPath: string;
  kind: UndoKind;
  label: string;
  before: Snapshot;
  after: Snapshot;
  extra: Record<string, string>;
}

const HARD_KINDS: ReadonlySet<UndoKind> = new Set(['merge', 'cherryPick', 'rebase', 'reset', 'revert']);
const NON_REDOABLE: ReadonlySet<UndoKind> = new Set(['discard', 'squashMerge']);
const HEAD_KINDS: ReadonlySet<UndoKind> = new Set([
  'commit',
  'checkout',
  'merge',
  'cherryPick',
  'rebase',
  'reset',
  'revert',
]);

async function snapshot(path: string): Promise<Snapshot> {
  const info = await ipc.repoInfo(path);
  return { headRef: info.headBranch ?? null, headOid: info.headOid ?? null, detached: info.isDetached };
}

async function headMatches(path: string, expected: Snapshot): Promise<boolean> {
  const current = await snapshot(path);
  return current.headOid === expected.headOid && current.headRef === expected.headRef;
}

async function trackedTreeIsClean(path: string): Promise<boolean> {
  const status = await ipc.status(path);
  return status.files.every(
    (file) => file.staged === null && file.unstaged === 'untracked',
  );
}

async function branchTipMatches(
  path: string,
  branch: string,
  expected: string | null,
): Promise<boolean> {
  if (!expected) return true;
  const branches = await ipc.branches(path);
  const tip = branches.find((b) => b.name === branch)?.targetOid ?? null;
  return tip === expected;
}

async function applyTransition(
  entry: UndoEntry,
  from: Snapshot,
  to: Snapshot,
  direction: 'undo' | 'redo',
): Promise<void> {
  const path = entry.repoPath;
  switch (entry.kind) {
    case 'commit': {
      if (!to.headOid) throw new Error('nothing to reset to');
      await ipc.reset(path, to.headOid, 'soft');
      return;
    }
    case 'merge':
    case 'cherryPick':
    case 'rebase':
    case 'reset':
    case 'revert': {
      if (!to.headOid) throw new Error('nothing to reset to');
      if (!(await trackedTreeIsClean(path))) {
        throw new Error('working tree has uncommitted changes — commit or stash them first');
      }
      if (entry.extra.timeMachine === 'true') await ipc.reflogRestore(path, to.headOid, 'reset-hard');
      else await ipc.reset(path, to.headOid, 'hard');
      return;
    }
    case 'checkout': {
      if (to.headRef && !to.detached) await ipc.checkout(path, to.headRef);
      else if (to.headOid) await ipc.checkoutDetached(path, to.headOid);
      return;
    }
    case 'branchCreate': {
      const branch = entry.extra.branch;
      if (direction === 'undo') await ipc.deleteBranch(path, branch, false);
      else await ipc.createBranch(path, branch, entry.extra.oid || null, false);
      return;
    }
    case 'branchDelete': {
      const branch = entry.extra.branch;
      if (direction === 'undo') await ipc.createBranch(path, branch, entry.extra.oid || null, false);
      else await ipc.deleteBranch(path, branch, false);
      return;
    }
    case 'branchRename': {
      if (direction === 'undo') await ipc.renameBranch(path, entry.extra.to, entry.extra.from);
      else await ipc.renameBranch(path, entry.extra.from, entry.extra.to);
      return;
    }
    case 'squashMerge': {
      if (direction === 'redo') throw new Error('redo is not available for squash merge');
      const token = entry.extra.undoToken;
      if (!token) throw new Error('missing squash undo token');
      await ipc.mergeSquashUndo(path, token);
      return;
    }
    case 'discard': {
      if (direction === 'redo') throw new Error('redo is not available for discards');
      const snapshotId = entry.extra.snapshotId;
      if (!snapshotId) throw new Error('missing discard snapshot');
      await ipc.discardSnapshotRestore(path, snapshotId);
      return;
    }
  }
  void from;
}

interface UndoState {
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];

  tracked: <T>(options: {
    path: string;
    kind: UndoKind;
    label: string;
    extra?: Record<string, string>;
    action: () => Promise<T>;
    shouldRecord?: (result: T) => boolean;
  }) => Promise<T>;

  undo: (path: string) => Promise<boolean>;
  redo: (path: string) => Promise<boolean>;
  peekUndo: (path: string) => UndoEntry | undefined;
  peekRedo: (path: string) => UndoEntry | undefined;
  clear: (path: string) => void;
  recordDiscard: (path: string, label: string, snapshotId: string, before: Snapshot) => void;
  recordHeadUndo: (
    path: string,
    kind: UndoKind,
    label: string,
    before: Snapshot,
    after: Snapshot,
  ) => void;
}

const MAX_ENTRIES = 50;

export const useUndo = create<UndoState>((set, get) => ({
  undoStack: [],
  redoStack: [],

  tracked: async ({ path, kind, label, extra = {}, action, shouldRecord }) => {
    const before = await snapshot(path);
    const result = await action();
    if (shouldRecord && !shouldRecord(result)) return result;
    const after = await snapshot(path);
    set((s) => ({
      undoStack: [
        ...s.undoStack.slice(-(MAX_ENTRIES - 1)),
        { repoPath: path, kind, label, before, after, extra },
      ],
      redoStack: s.redoStack.filter((e) => e.repoPath !== path),
    }));
    return result;
  },

  undo: async (path) => {
    const entry = get().peekUndo(path);
    if (!entry) return false;
    const pop = () =>
      set((s) => ({ undoStack: s.undoStack.filter((e) => e !== entry) }));

    try {
      if (HEAD_KINDS.has(entry.kind) && !(await headMatches(path, entry.after))) {
        pop();
        toast.warning(`Can't undo "${entry.label}" — the repository has changed since`);
        return false;
      }
      if (entry.kind === 'branchCreate') {
        const expected = entry.extra.oid || entry.before.headOid;
        if (!(await branchTipMatches(path, entry.extra.branch, expected))) {
          pop();
          toast.warning(`Can't undo "${entry.label}" — the branch has moved since`);
          return false;
        }
      }
      await applyTransition(entry, entry.after, entry.before, 'undo');
      pop();
      if (!NON_REDOABLE.has(entry.kind)) {
        set((s) => ({ redoStack: [...s.redoStack, entry] }));
      }
      toast.success(`Undid: ${entry.label}`);
      return true;
    } catch (error) {
      failToast('Undo', error);
      return false;
    }
  },

  redo: async (path) => {
    const entry = get().peekRedo(path);
    if (!entry) return false;
    const pop = () =>
      set((s) => ({ redoStack: s.redoStack.filter((e) => e !== entry) }));

    try {
      if (HEAD_KINDS.has(entry.kind) && !(await headMatches(path, entry.before))) {
        pop();
        toast.warning(`Can't redo "${entry.label}" — the repository has changed since`);
        return false;
      }
      if (entry.kind === 'branchDelete') {
        if (!(await branchTipMatches(path, entry.extra.branch, entry.extra.oid || null))) {
          pop();
          toast.warning(`Can't redo "${entry.label}" — the branch has moved since`);
          return false;
        }
      }
      await applyTransition(entry, entry.before, entry.after, 'redo');
      pop();
      set((s) => ({ undoStack: [...s.undoStack, entry] }));
      toast.success(`Redid: ${entry.label}`);
      return true;
    } catch (error) {
      failToast('Redo', error);
      return false;
    }
  },

  peekUndo: (path) => [...get().undoStack].reverse().find((e) => e.repoPath === path),
  peekRedo: (path) => [...get().redoStack].reverse().find((e) => e.repoPath === path),

  clear: (path) =>
    set((s) => ({
      undoStack: s.undoStack.filter((e) => e.repoPath !== path),
      redoStack: s.redoStack.filter((e) => e.repoPath !== path),
    })),

  recordDiscard: (path, label, snapshotId, before) => {
    set((s) => ({
      undoStack: [
        ...s.undoStack.slice(-(MAX_ENTRIES - 1)),
        {
          repoPath: path,
          kind: 'discard',
          label,
          before,
          after: before,
          extra: { snapshotId },
        },
      ],
      redoStack: s.redoStack.filter((e) => e.repoPath !== path),
    }));
  },

  recordHeadUndo: (path, kind, label, before, after) => {
    set((s) => ({
      undoStack: [
        ...s.undoStack.slice(-(MAX_ENTRIES - 1)),
        { repoPath: path, kind, label, before, after, extra: {} },
      ],
      redoStack: s.redoStack.filter((e) => e.repoPath !== path),
    }));
  },
}));

export async function captureDiscardUndo(path: string, label: string, action: () => Promise<void>): Promise<void> {
  let known: Set<string> | null = null;
  try {
    known = new Set((await ipc.discardSnapshots(path)).map((row) => row.id));
  } catch {
    known = null;
  }
  const before = await snapshot(path);
  try {
    await action();
  } catch (error) {
    if (known !== null) {
      try {
        const snapshotRow = (await ipc.discardSnapshots(path)).find(
          (row) => !known.has(row.id) && !row.isRestore,
        );
        if (snapshotRow) useUndo.getState().recordDiscard(path, label, snapshotRow.id, before);
      } catch {
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  }
  if (known === null) return;
  let snapshotRow: { id: string } | undefined;
  try {
    snapshotRow = (await ipc.discardSnapshots(path)).find((row) => !known.has(row.id) && !row.isRestore);
  } catch {
    snapshotRow = undefined;
  }
  if (snapshotRow) useUndo.getState().recordDiscard(path, label, snapshotRow.id, before);
}

export function isHardKind(kind: UndoKind): boolean {
  return HARD_KINDS.has(kind);
}
