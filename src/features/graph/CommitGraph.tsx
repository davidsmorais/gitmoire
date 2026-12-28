import { failToast, EMPTY } from '@/shared/copy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import { Archive, ArchiveRestore, ArrowDownToLine, ArrowUpFromLine, Check, ChevronDown, ChevronUp, Combine, Copy, ExternalLink, Eye, EyeOff, FileDiff, GitCompareArrows, FastForward, Filter, FolderTree, ListFilter, GitBranchPlus, Pencil, Settings2, GitMerge, ListOrdered, ListRestart, RotateCcw, Search, Tag as TagIcon, Trash2, Undo2, User, X } from 'lucide-react';
import type { CommitInfo, RefInfo } from '@darkmagicstudios/core';
import { editMessageBlocker, editMessagePublishedHint, pullRequestIndexByBranch } from '@darkmagicstudios/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Input,
  Logo,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { openCommitOnForge } from '@/features/forge/links';
import { useForge } from '@/features/forge/store';
import { useCompare } from '@/features/compare/store';
import { useHiddenRefs } from './hiddenRefs';
import { useRepo } from '@/features/repository/store';
import { executeBranchDropAction } from '@/features/repository/mergeActions';
import { BranchDropDialog } from '@/features/repository/BranchDropDialog';
import {
  BRANCH_DRAG_MIME,
  canAcceptBranchDrag,
  toastBranchDropGuard,
  useBranchDrag,
  validateBranchDrop,
  type BranchDropActionKind,
  type BranchDropState,
} from '@/features/repository/branchDrop';
import { useBisect } from '@/features/bisect/store';
import { BisectBanner } from '@/features/bisect/BisectBanner';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useShallow } from 'zustand/react/shallow';
import { useGraph } from './store';
import { GraphFindFilters, type GraphFindFiltersState } from './GraphFindFilters';
import { useUi } from '@/features/ui/store';
import { useUndo, type UndoKind } from '@/features/history/undoStore';
import {
  AUTHOR_COL_WIDTH,
  CommitRow,
  GUTTER_GAP,
  GraphTailDefs,
  REF_COL_WIDTH,
  parseWorktreeBranches,
  worktreeBranchesKey,
} from './GraphRow';
import {
  LANE_WIDTH,
  ROW_HEIGHT,
  clampAuthorWidth,
  clampGraphWidth,
  clampPan,
  clampRefsWidth,
  contentWidthFor,
  panLimit,
  visibleGutterWidth,
} from '@/features/graph/laneGeometry';
import { WipRow } from './WipRow';
import { confirmDialog, confirmGuarded } from '@/components/confirm';
import { useSettings } from '@/features/settings/store';
import { commitWithLfsGuard } from '@/features/commit/lfsGuard';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { RunesLoader } from '@/components/RunesLoader';
import { useAiWork } from '@/features/ai/workStore';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { useMenuResetChord } from '@/shared/resetChord';

interface MenuState {
  x: number;
  y: number;
  commit: CommitInfo;
}

interface RefMenuState {
  x: number;
  y: number;
  ref: RefInfo;
  commit: CommitInfo;
}

const localNameOf = (remote: RefInfo) => remote.shorthand.split('/').slice(1).join('/');

const stashIndexOf = (ref: RefInfo) => Number(/\{(\d+)\}/.exec(ref.name)?.[1] ?? 0);

function graphNavSuspended(): boolean {
  const ui = useUi.getState();
  if (ui.centerDiff || ui.centerEditor || ui.centerFileHistory || ui.paletteOpen || ui.dialog || ui.conflictFile) {
    return true;
  }
  const active = document.activeElement as HTMLElement | null;
  return Boolean(active?.closest?.('[role="menu"], [data-commit-box], .terminal-host, .xterm'));
}

const NO_REFS: string[] = [];

const afterPaint = (run: () => void): (() => void) => {
  const idle = (
    window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    }
  ).requestIdleCallback;
  if (idle) {
    const handle = idle(run, { timeout: 1200 });
    return () =>
      (window as Window & { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback?.(handle);
  }
  const timer = window.setTimeout(run, 200);
  return () => window.clearTimeout(timer);
};

export function CommitGraph() {
  const repo = useRepo((s) => s.repo);
  const hiddenRefs = useHiddenRefs((s) => s.byRepo[repo?.path ?? ''] ?? NO_REFS);
  const refresh = useRepo((s) => s.refresh);
  const worktrees = useRepo((s) => s.worktrees);
  const branches = useRepo((s) => s.branches);
  const remotes = useRepo((s) => s.remotes);
  const forgePrs = useForge((s) => s.prs);
  const forgeRemoteName = useForge((s) => s.remoteName);
  const openPrDetail = useForge((s) => s.openDetail);
  const dragging = useBranchDrag((s) => s.branch);
  const startBranchDrag = useBranchDrag((s) => s.start);
  const clearBranchDrag = useBranchDrag((s) => s.clear);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dropAction, setDropAction] = useState<BranchDropState | null>(null);
  const hasStaged = useRepo((s) => s.status?.files.some((f) => f.staged !== null) ?? false);
  const {
    rows,
    commits,
    version,
    maxLane,
    hasMore,
    loading,
    error,
    filters,
    find,
    locatedOid,
    selectedOid,
    selectedOids,
    pendingScrollIndex,
    loadMore,
    reload,
    setFilters,
    setFind,
    stepFind,
    select,
    toggleSelect,
    rangeSelect,
    clearPendingScroll,
  } = useGraph(
    useShallow((s) => ({
      rows: s.rows,
      commits: s.commits,
      version: s.version,
      maxLane: s.maxLane,
      hasMore: s.hasMore,
      loading: s.loading,
      error: s.error,
      filters: s.filters,
      find: s.find,
      locatedOid: s.locatedOid,
      selectedOid: s.selectedOid,
      selectedOids: s.selectedOids,
      pendingScrollIndex: s.pendingScrollIndex,
      loadMore: s.loadMore,
      reload: s.reload,
      setFilters: s.setFilters,
      setFind: s.setFind,
      stepFind: s.stepFind,
      select: s.select,
      toggleSelect: s.toggleSelect,
      rangeSelect: s.rangeSelect,
      clearPendingScroll: s.clearPendingScroll,
    })),
  );
  const openDialog = useUi((s) => s.openDialog);
  const resetPending = useUi((s) => s.resetPending);
  const setResetPending = useUi((s) => s.setResetPending);
  const graphColumns = useUi((s) => s.graphColumns);
  const graphTail = useUi((s) => s.graphTail);
  const setGraphTail = useUi((s) => s.setGraphTail);
  const setGraphColumn = useUi((s) => s.setGraphColumn);
  const graphWidthSetting = useUi((s) => s.graphWidth);
  const setGraphWidth = useUi((s) => s.setGraphWidth);
  const refsWidth = useUi((s) => s.refsWidth);
  const setRefsWidth = useUi((s) => s.setRefsWidth);
  const authorWidthSetting = useUi((s) => s.authorWidth);
  const setAuthorWidth = useUi((s) => s.setAuthorWidth);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [dragRefsWidth, setDragRefsWidth] = useState<number | null>(null);
  const [dragAuthorWidth, setDragAuthorWidth] = useState<number | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const panRef = useRef(0);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [refMenu, setRefMenu] = useState<RefMenuState | null>(null);
  const [refMenuFf, setRefMenuFf] = useState<boolean | null>(null);
  const [searchDraft, setSearchDraft] = useState(find?.text ?? '');
  const [authorDraft, setAuthorDraft] = useState(find?.author ?? '');
  const [filterDraft, setFilterDraft] = useState<GraphFindFiltersState>(() => ({
    path: find?.path ?? '',
    content: find?.content ?? '',
    contentRegex: find?.contentRegex ?? false,
    since: find?.since ?? '',
    until: find?.until ?? '',
  }));
  const searchInputRef = useRef<HTMLInputElement>(null);
  const aiActivity = useAiWork((s) => s.activity);

  const path = repo?.path ?? '';
  const graphActive = useUi((s) => s.activeCenterTabId === 'graph');
  useEffect(() => {
    if (!graphActive || !path) return;
    useGraph.getState().prepare(path);
    return afterPaint(() => {
      void useGraph.getState().reload(path);
    });
  }, [graphActive, path]);
  const logos = useProjects((s) => s.logos);
  const projectLogo = path ? logoFromMap(logos, path) : undefined;
  const bisect = useBisect((s) => s.bisect);
  const bisectPendingBad = useBisect((s) => s.pendingBad);
  useEffect(() => {
    if (path) void useBisect.getState().refresh(path);
  }, [path]);
  const refMenuSource =
    refMenu && (refMenu.ref.kind === 'localBranch' || refMenu.ref.kind === 'remoteBranch') ? refMenu.ref.shorthand : null;
  useEffect(() => {
    setRefMenuFf(null);
    if (!refMenuSource) return;
    const head = useRepo.getState().repo?.headBranch;
    if (!head || head === refMenuSource) {
      setRefMenuFf(false);
      return;
    }
    let cancelled = false;
    void ipc
      .mergeCanFastForward(path, head, refMenuSource)
      .then((ok) => !cancelled && setRefMenuFf(ok))
      .catch(() => !cancelled && setRefMenuFf(false));
    return () => {
      cancelled = true;
    };
  }, [path, refMenuSource]);
  const graphFocusSeq = useUi((s) => s.graphFocusSeq);
  useEffect(() => {
    if (graphFocusSeq > 0) scrollRef.current?.focus();
  }, [graphFocusSeq]);

  const worktreeKey = worktreeBranchesKey(worktrees);
  const worktreeBranches = useMemo(() => parseWorktreeBranches(worktreeKey), [worktreeKey]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });

  const items = virtualizer.getVirtualItems();
  useEffect(() => {
    const last = items[items.length - 1];
    if (last && last.index >= rows.length - 40 && hasMore && !loading && !error && path) {
      void loadMore(path);
    }
  }, [items, rows.length, hasMore, loading, error, path, loadMore]);

  useEffect(() => {
    const text = searchDraft.trim();
    const author = authorDraft.trim();
    const current = useGraph.getState().find;
    if (
      (current?.text ?? '') === text &&
      (current?.author ?? '') === author &&
      (current?.path ?? '') === filterDraft.path.trim() &&
      (current?.content ?? '') === filterDraft.content.trim() &&
      (current?.contentRegex ?? false) === filterDraft.contentRegex &&
      (current?.since ?? '') === filterDraft.since.trim() &&
      (current?.until ?? '') === filterDraft.until.trim()
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void setFind(path, {
        text: searchDraft,
        author: authorDraft,
        path: filterDraft.path,
        content: filterDraft.content,
        contentRegex: filterDraft.contentRegex,
        since: filterDraft.since,
        until: filterDraft.until,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, authorDraft, filterDraft, path, setFind]);

  const onFindKeyDown = (draft: string, clear: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (!draft) return;
      e.preventDefault();
      clear();
      return;
    }
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const backwards = e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey);
    void stepFind(path, backwards ? -1 : 1);
  };

  const matchOids = useMemo(() => new Set(find?.matches.map((m) => m.oid) ?? []), [find]);

  const prByBranch = useMemo(() => {
    const refs = new Set<string>();
    for (const commit of commits) {
      for (const ref of commit.refs) {
        if (ref.kind === 'localBranch' || ref.kind === 'remoteBranch') refs.add(ref.shorthand);
      }
    }
    return pullRequestIndexByBranch(forgePrs, [...refs], forgeRemoteName);
  }, [commits, forgePrs, forgeRemoteName]);

  const bisectMarkOf = useMemo(() => {
    const marks = new Map<string, 'bad' | 'good' | 'current' | 'result'>();
    if (bisect?.active) {
      if (bisect.resultOid) marks.set(bisect.resultOid, 'result');
      if (bisect.badOid && bisect.resultOid !== bisect.badOid) marks.set(bisect.badOid, 'bad');
      for (const oid of bisect.goodOids) if (!marks.has(oid)) marks.set(oid, 'good');
      if (bisect.currentOid && !marks.has(bisect.currentOid)) marks.set(bisect.currentOid, 'current');
    }
    if (bisectPendingBad && !marks.has(bisectPendingBad)) marks.set(bisectPendingBad, 'bad');
    return marks;
  }, [bisect, bisectPendingBad]);

  useEffect(() => {
    if (pendingScrollIndex === null || pendingScrollIndex >= rows.length) return;
    virtualizer.scrollToIndex(pendingScrollIndex, { align: 'center' });
    clearPendingScroll();
  }, [pendingScrollIndex, rows.length, virtualizer, clearPendingScroll]);

  const laneWidth = LANE_WIDTH;
  const contentWidth = contentWidthFor(maxLane);
  const gutterWidth = visibleGutterWidth(dragWidth ?? graphWidthSetting, maxLane);
  const refWidth = dragRefsWidth ?? refsWidth ?? REF_COL_WIDTH;
  const authorWidth = dragAuthorWidth ?? authorWidthSetting ?? AUTHOR_COL_WIDTH;

  const applyPan = useCallback(
    (value: number) => {
      const next = clampPan(value, contentWidth, gutterWidth);
      panRef.current = next;
      sectionRef.current?.style.setProperty('--graph-pan', `${next}px`);
      const thumb = thumbRef.current;
      if (!thumb) return;
      const limit = panLimit(contentWidth, gutterWidth);
      if (limit === 0) {
        thumb.style.display = 'none';
        return;
      }
      const thumbWidth = Math.max(12, (gutterWidth * gutterWidth) / contentWidth);
      thumb.style.display = 'block';
      thumb.style.width = `${thumbWidth}px`;
      thumb.style.left = `${(next / limit) * (gutterWidth - thumbWidth)}px`;
    },
    [contentWidth, gutterWidth],
  );

  useEffect(() => {
    applyPan(panRef.current);
  }, [applyPan]);

  useEffect(() => {
    applyPan(0);
  }, [path]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (contentWidth <= gutterWidth) return;
      const horizontal = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!horizontal) return;
      if (!e.shiftKey) {
        const rect = el.querySelector('[data-graph-gutter]')?.getBoundingClientRect();
        if (!rect || e.clientX < rect.left || e.clientX > rect.right) return;
      }
      e.preventDefault();
      applyPan(panRef.current + (e.deltaX !== 0 ? e.deltaX : e.deltaY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyPan, contentWidth, gutterWidth]);

  const beginResize = (
    event: React.PointerEvent<HTMLSpanElement>,
    startWidth: number,
    clamp: (value: number) => number,
    onDrag: (value: number) => void,
    onCommit: (value: number) => void,
    onEnd: () => void,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    const startX = event.clientX;
    let latest = startWidth;
    let moved = false;
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      moved = true;
      latest = clamp(startWidth + e.clientX - startX);
      onDrag(latest);
    };
    const finish = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', finish);
      target.removeEventListener('pointercancel', finish);
      if (moved) onCommit(latest);
      onEnd();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', finish);
    target.addEventListener('pointercancel', finish);
  };
  const headWipAnchor = useMemo(() => {
    const idx = commits.findIndex((c) => c.isHead);
    if (idx < 0) return { lane: 0, passing: [], directlyBelow: false };
    const headRow = rows[idx];
    if (!headRow) return { lane: 0, passing: [], directlyBelow: false };
    const passing = idx === 0 ? headRow.passing : (rows[0]?.passing ?? []);
    return { lane: headRow.node.lane, passing, directlyBelow: idx === 0 };
  }, [commits, rows, version]);
  const filtersActive = Boolean(filters.branch) || (filters.matchesOnly && find !== null);

  const moveSelection = useCallback(
    (step: 1 | -1 | 'home' | 'end') => {
      if (graphNavSuspended()) return;
      if (commits.length === 0) return;
      const current = commits.findIndex((c) => c.oid === selectedOid);
      const next =
        step === 'home'
          ? 0
          : step === 'end'
            ? commits.length - 1
            : current === -1
              ? step === 1
                ? 0
                : commits.length - 1
              : Math.min(commits.length - 1, Math.max(0, current + step));
      select(commits[next].oid);
      virtualizer.scrollToIndex(next, { align: 'auto' });
    },
    [commits, selectedOid, select, virtualizer],
  );

  const keyNav = useMemo<Shortcut[]>(
    () => [
      { id: 'graph.next', handler: () => moveSelection(1) },
      { id: 'graph.prev', handler: () => moveSelection(-1) },
      { id: 'graph.first', handler: () => moveSelection('home') },
      { id: 'graph.last', handler: () => moveSelection('end') },
      {
        id: 'graph.openFiles',
        handler: () => {
          if (graphNavSuspended()) return;
          useUi.getState().focusInspector();
        },
      },
      {
        id: 'graph.search',
        handler: () => {
          if (graphNavSuspended()) return;
          searchInputRef.current?.select();
        },
      },
    ],
    [moveSelection],
  );
  useShortcuts(keyNav);

  const act = useCallback(
    async (
      label: string,
      op: () => Promise<unknown>,
      undoable?: { kind: UndoKind; extra?: Record<string, string> },
    ) => {
      try {
        const run = undoable
          ? () =>
              useUndo.getState().tracked({
                path,
                kind: undoable.kind,
                label,
                extra: undoable.extra,
                action: op,
                shouldRecord: (r) => {
                  const status = (r as { status?: string } | undefined)?.status;
                  return status === undefined || status === 'ok' || status === 'fast_forward';
                },
              })
          : op;
        const result = (await run()) as { status?: string; message?: string } | undefined;
        toastOutcome(result, `${label} done`);
        await refresh();
        await reload(path);
      } catch (error) {
        failToast(`${label}`, error);
      }
    },
    [refresh, reload, path],
  );

  const pushRemoteFor = (branch: string): string => {
    const upstream = branches.find((b) => !b.isRemote && b.name === branch)?.upstream;
    if (upstream) {
      const remoteName = upstream.split('/')[0];
      if (remotes.some((r) => r.name === remoteName)) return remoteName;
    }
    return remotes[0]?.name ?? 'origin';
  };

  const pushBranch = async (branch: string) => {
    await ensureRepoProfile(path);
    await act(`Push ${branch}`, () => ipc.push(path, pushRemoteFor(branch), false, false, true, branch));
    void import('@/features/forge/store').then(({ useForge }) => useForge.getState().load(true));
  };

  const aheadOf = (branch: string): number => branches.find((b) => !b.isRemote && b.name === branch)?.ahead ?? 0;

  const onContextMenu = useCallback((event: React.MouseEvent, commit: CommitInfo) => {
    event.preventDefault();
    const stashRef = commit.refs.find((ref) => ref.kind === 'stash');
    if (stashRef) {
      setRefMenu({ x: event.clientX, y: event.clientY, ref: stashRef, commit });
      return;
    }
    setMenu({ x: event.clientX, y: event.clientY, commit });
  }, []);

  const resetSoft = useCallback(
    (commit: CommitInfo) => {
      const state = useRepo.getState().repo?.state ?? 'clean';
      if (state !== 'clean') {
        useUi.getState().setResetPending(null);
        toast.error(
          `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
        );
        return Promise.resolve();
      }
      if (commit.refs.some((ref) => ref.kind === 'stash')) {
        useUi.getState().setResetPending(null);
        toast.error('Cannot reset to a stash entry — pick a regular commit');
        return Promise.resolve();
      }
      useUi.getState().setResetPending(null);
      return act(`Soft reset to ${commit.shortOid}`, () => ipc.reset(path, commit.oid, 'soft'), {
        kind: 'reset',
      });
    },
    [act, path],
  );

  const resetMixed = useCallback(
    (commit: CommitInfo) => {
      const state = useRepo.getState().repo?.state ?? 'clean';
      if (state !== 'clean') {
        useUi.getState().setResetPending(null);
        toast.error(
          `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
        );
        return Promise.resolve();
      }
      if (commit.refs.some((ref) => ref.kind === 'stash')) {
        useUi.getState().setResetPending(null);
        toast.error('Cannot reset to a stash entry — pick a regular commit');
        return Promise.resolve();
      }
      useUi.getState().setResetPending(null);
      return act(`Mixed reset to ${commit.shortOid}`, () => ipc.reset(path, commit.oid, 'mixed'), {
        kind: 'reset',
      });
    },
    [act, path],
  );

  const resetHard = useCallback(
    (commit: CommitInfo) => {
      const state = useRepo.getState().repo?.state ?? 'clean';
      if (state !== 'clean') {
        useUi.getState().setResetPending(null);
        toast.error(
          `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
        );
        return;
      }
      if (commit.refs.some((ref) => ref.kind === 'stash')) {
        useUi.getState().setResetPending(null);
        toast.error('Cannot reset to a stash entry — pick a regular commit');
        return;
      }
      void confirmGuarded(
        {
          title: `Hard reset to ${commit.shortOid}?`,
          description:
            'HEAD, the index and your working tree will all move to this commit. Uncommitted work is discarded and cannot be recovered.',
          confirmLabel: 'Hard reset',
          destructive: true,
        },
        {
          confirmEnabled: () => useSettings.getState().confirmHardReset,
          onDismiss: () => useSettings.getState().setConfirmHardReset(false),
        },
      ).then((ok) => {
        if (!ok) return;
        useUi.getState().setResetPending(null);
        void act(`Hard reset to ${commit.shortOid}`, () => ipc.reset(path, commit.oid, 'hard'), {
          kind: 'reset',
        });
      });
    },
    [act, path],
  );

  const completeResetPick = useCallback(
    (commit: CommitInfo) => {
      const pending = useUi.getState().resetPending;
      if (!pending) return;
      const state = useRepo.getState().repo?.state ?? 'clean';
      if (state !== 'clean') {
        useUi.getState().setResetPending(null);
        toast.error(
          `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
        );
        return;
      }
      if (commit.refs.some((ref) => ref.kind === 'stash')) {
        useUi.getState().setResetPending(null);
        toast.error('Cannot reset to a stash entry — pick a regular commit');
        return;
      }
      if (pending.mode === 'hard') {
        resetHard(commit);
        return;
      }
      useUi.getState().setResetPending(null);
      void (pending.mode === 'soft' ? resetSoft(commit) : resetMixed(commit));
    },
    [resetHard, resetMixed, resetSoft],
  );

  useEffect(() => {
    setResetPending(null);
  }, [path, setResetPending]);

  const onRowSelect = useCallback(
    (oid: string, event: React.MouseEvent) => {
      if (useUi.getState().resetPending) {
        const commit = useGraph.getState().commits.find((c) => c.oid === oid);
        if (commit) completeResetPick(commit);
        else toast.info('Reset is armed — click a commit to finish the reset');
        return;
      }
      if (event.shiftKey) rangeSelect(oid);
      else if (event.metaKey || event.ctrlKey) toggleSelect(oid);
      else select(oid);
    },
    [completeResetPick, select, toggleSelect, rangeSelect],
  );

  const multiSelection = useMemo(() => {
    if (!menu || selectedOids.length < 2 || !selectedOids.includes(menu.commit.oid)) return null;
    const indices = selectedOids.map((oid) => commits.findIndex((c) => c.oid === oid));
    if (indices.some((i) => i < 0)) return null;
    if (indices.some((i) => commits[i].parents.length > 1)) return null;
    const min = Math.min(...indices);
    const max = Math.max(...indices);
    const baseOid = commits[max].parents[0];
    if (!baseOid) return null;
    return {
      baseOid,
      count: selectedOids.length,
      contiguous: max - min === selectedOids.length - 1,
    };
  }, [menu, selectedOids, commits, version]);

  const compareSelection = useMemo(() => {
    if (!menu || selectedOids.length !== 2 || !selectedOids.includes(menu.commit.oid)) return null;
    const indices = selectedOids.map((oid) => commits.findIndex((c) => c.oid === oid));
    if (indices.some((i) => i < 0)) return null;
    if (indices.some((i) => commits[i].refs.some((ref) => ref.kind === 'stash'))) return null;
    return { base: commits[Math.max(...indices)].oid, head: commits[Math.min(...indices)].oid };
  }, [menu, selectedOids, commits, version]);

  const pickSelection = useMemo(() => {
    if (!menu || selectedOids.length < 2 || !selectedOids.includes(menu.commit.oid)) return null;
    const indices = selectedOids.map((oid) => commits.findIndex((c) => c.oid === oid));
    if (indices.some((i) => i < 0)) return null;
    if (indices.some((i) => commits[i].parents.length > 1)) return null;
    return [...indices].sort((a, b) => b - a).map((i) => commits[i].oid);
  }, [menu, selectedOids, commits, version]);

  const checkoutRef = useCallback(
    (ref: RefInfo) => {
      const held =
        ref.kind === 'localBranch'
          ? useRepo.getState().worktrees.find((w) => w.branch === ref.shorthand && !w.isCurrent)
          : undefined;
      if (held && !held.isMissing) {
        void useRepo
          .getState()
          .open(held.path)
          .catch((error) =>
            toast.error(`Could not open ${held.displayName}: ${(error as { message?: string }).message ?? error}`),
          );
        return;
      }
      void act(`Checkout ${ref.shorthand}`, () => ipc.checkout(path, ref.shorthand), {
        kind: 'checkout',
      });
    },
    [act, path],
  );

  const onRefMenu = useCallback((event: React.MouseEvent, ref: RefInfo, commit: CommitInfo) => {
    setRefMenu({ x: event.clientX, y: event.clientY, ref, commit });
  }, []);

  useEffect(() => {
    if (dragging === null) setDropTarget(null);
  }, [dragging]);

  useEffect(() => {
    setDropAction(null);
  }, [path]);

  const onBranchDragStart = useCallback(
    (branch: string, event: React.DragEvent) => {
      startBranchDrag(branch, false, 'graph');
      event.dataTransfer.setData(BRANCH_DRAG_MIME, branch);
      event.dataTransfer.effectAllowed = 'link';
    },
    [startBranchDrag],
  );

  const onBranchDragEnd = useCallback(() => {
    clearBranchDrag();
    setDropTarget(null);
  }, [clearBranchDrag]);

  const onBranchDragOver = useCallback((branch: string, event: React.DragEvent) => {
    const active = useBranchDrag.getState();
    if (!canAcceptBranchDrag(active.branch, active.isRemote, branch, false)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'link';
    setDropTarget((cur) => (cur === branch ? cur : branch));
  }, []);

  const onBranchDragLeave = useCallback((branch: string) => {
    setDropTarget((cur) => (cur === branch ? null : cur));
  }, []);

  const onBranchDrop = useCallback(
    (target: string, event: React.DragEvent) => {
      event.preventDefault();
      const source = event.dataTransfer.getData(BRANCH_DRAG_MIME) || useBranchDrag.getState().branch || '';
      setDropTarget(null);
      clearBranchDrag();
      const currentRepo = useRepo.getState().repo;
      const check = validateBranchDrop({
        source,
        target,
        branches: useRepo.getState().branches,
        headBranch: currentRepo?.headBranch ?? null,
        isDetached: currentRepo?.isDetached ?? false,
        repoState: currentRepo?.state ?? 'clean',
        allowRemoteSource: false,
      });
      if (!check.ok) {
        toastBranchDropGuard(check);
        return;
      }
      setDropAction({
        source: check.source,
        target: check.target,
        sourceIsRemote: check.sourceIsRemote,
      });
      void ipc
        .mergeCanFastForward(path, check.target, check.source)
        .then((canFf) => {
          setDropAction((cur) =>
            cur && cur.source === check.source && cur.target === check.target ? { ...cur, canFf } : cur,
          );
        })
        .catch(() => undefined);
    },
    [clearBranchDrag, path],
  );

  const handleDropSelect = useCallback(
    async (action: BranchDropActionKind) => {
      if (!dropAction) return;
      const outcome = await executeBranchDropAction(action, dropAction.source, dropAction.target);
      if (outcome === 'blocked') return;
      setDropAction(null);
      if (outcome === 'ok') {
        await refresh();
        await reload(path);
      }
    },
    [dropAction, path, refresh, reload],
  );

  const resetToRemote = useCallback(
    (ref: RefInfo, commit: CommitInfo) => {
      const name = ref.shorthand.split('/').slice(1).join('/');
      const { branches: currentBranches, worktrees: currentWorktrees } = useRepo.getState();
      const local = currentBranches.find((b) => !b.isRemote && b.name === name);
      if (!local) return;
      const held = currentWorktrees.find((w) => w.branch === name && !w.isCurrent);
      if (held) {
        toast.error(`${name} is checked out in worktree ${held.displayName} — reset it from there`);
        return;
      }
      const losing =
        local.upstream === ref.shorthand && local.ahead > 0
          ? ` ${local.ahead} commit${local.ahead === 1 ? '' : 's'} only on the local branch will be lost.`
          : '';
      void confirmDialog({
        title: 'Reset branch to its remote?',
        description: local.isHead
          ? `Hard reset to ${ref.shorthand} (${commit.shortOid}).${losing} Uncommitted changes are discarded and cannot be recovered.`
          : `This branch is not checked out. It is checked out first, then hard reset to ${ref.shorthand} (${commit.shortOid}).${losing} Uncommitted changes are discarded and cannot be recovered.`,
        path: name,
        confirmLabel: 'Reset branch',
        destructive: true,
      }).then(async (ok) => {
        if (!ok) return;
        if (!local.isHead) {
          try {
            await useUndo.getState().tracked({
              path,
              kind: 'checkout',
              label: `Checkout ${name}`,
              action: () => ipc.checkout(path, name),
            });
          } catch (error) {
            failToast(`Checkout ${name}`, error);
            return;
          }
        }
        await act(`Reset ${name} to ${ref.shorthand}`, () => ipc.reset(path, commit.oid, 'hard'), {
          kind: 'reset',
        });
      });
    },
    [act, path],
  );

  const localBranchKey = branches
    .filter((b) => !b.isRemote && b.ahead > 0)
    .map((b) => b.name)
    .join('\n');
  const localBranchNames = useMemo<ReadonlySet<string>>(
    () => new Set(localBranchKey ? localBranchKey.split('\n') : []),
    [localBranchKey],
  );

  const headBranch = useMemo(() => branches.find((b) => b.isHead && !b.isRemote)?.name ?? null, [branches]);

  const refMenuResetTarget = (() => {
    if (!refMenu || refMenu.ref.kind !== 'remoteBranch') return null;
    const name = localNameOf(refMenu.ref);
    if (!localBranchNames.has(name)) return null;
    if (refMenu.commit.refs.some((r) => r.kind === 'localBranch' && r.shorthand === name)) return null;
    return name;
  })();

  const resetChordArmed = useMenuResetChord(!!menu || !!refMenu, (mode) => {
    if (refMenu) {
      const target = refMenu;
      const toRemote = mode === 'hard' && refMenuResetTarget !== null;
      setRefMenu(null);
      if (toRemote) {
        resetToRemote(target.ref, target.commit);
        return;
      }
      if (mode === 'hard') {
        setResetPending(null);
        resetHard(target.commit);
      } else if (mode === 'soft') void resetSoft(target.commit);
      else void resetMixed(target.commit);
      return;
    }
    if (!menu) return;
    const target = menu;
    setMenu(null);
    if (mode === 'hard') {
      setResetPending(null);
      resetHard(target.commit);
    } else if (mode === 'soft') void resetSoft(target.commit);
    else void resetMixed(target.commit);
  });

  const menuEditBlocker = menu ? editMessageBlocker(menu.commit) : null;
  const menuEditHint = menu
    ? (menuEditBlocker ?? editMessagePublishedHint(menu.commit) ?? undefined)
    : undefined;

  const bisectMarkHere = useCallback(
    (commit: CommitInfo, action: 'good' | 'bad') => {
      const state = useBisect.getState();
      if (!state.bisect?.active) {
        if (action === 'bad') {
          state.setPendingBad(commit.oid);
          toast.info(
            `Marked ${commit.shortOid} as bad — right-click a known-good commit and mark it good`,
          );
          return;
        }
        const pending = state.pendingBad;
        if (!pending) {
          toast.info('Right-click the broken commit first and mark it as bad');
          return;
        }
        void (async () => {
          try {
            await state.start(path, pending, commit.oid);
            toast.success('Bisect started');
          } catch (error) {
            failToast('Start bisect', error);
          }
        })();
        return;
      }
      void (async () => {
        try {
          await state.mark(path, action, commit.oid);
          toast.success(`Marked ${commit.shortOid} as ${action}`);
        } catch (error) {
          failToast(`Mark ${action}`, error);
        }
      })();
    },
    [path],
  );

  return (
    <section ref={sectionRef} className="relative flex h-full flex-col overflow-hidden bg-background" aria-label="Commit history">
      <GraphTailDefs />
      {aiActivity && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-background/85 backdrop-blur-[2px]">
          <RunesLoader size={30} />
          <span className="text-sm text-muted">AI Assistant is working for you</span>
        </div>
      )}
      <div className="graph-backdrop" aria-hidden="true">
        {projectLogo ? (
          <img
            src={projectLogo}
            alt=""
            draggable={false}
            className="w-[min(52rem,80%)] object-contain opacity-[0.08] saturate-150"
          />
        ) : (
          <Logo size={480} className="opacity-[0.06]" />
        )}
        <div className="graph-backdrop-fade" />
      </div>
      <div className="glass-bar relative z-10 flex shrink-0 items-center gap-2 border-b border-border-subtle px-3 py-2">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            ref={searchInputRef}
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onKeyDown={onFindKeyDown(searchDraft, () => setSearchDraft(''))}
            placeholder="Search commits…"
            className="h-7 pl-8 text-xs"
          />
        </div>
        {find &&
          (find.loading && find.matches.length === 0 ? (
            <Spinner className="size-3.5 text-faint" />
          ) : find.matches.length === 0 ? (
            <span className="text-xs text-danger">No matches</span>
          ) : (
            <span
              className="flex items-center gap-0.5 rounded-md border border-border-subtle bg-surface-raised/60 px-1"
              aria-label={`Match ${find.active + 1} of ${find.matches.length}${find.truncated ? ' or more' : ''}`}
            >
              <Hint label="Previous match (Shift+Enter)">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-5 w-5"
                  aria-label="Previous match"
                  onClick={() => void stepFind(path, -1)}
                >
                  <ChevronUp className="size-3.5" />
                </Button>
              </Hint>
              <span className="whitespace-nowrap px-1 text-[10px] font-medium tabular-nums text-muted">
                {find.active + 1} of {find.matches.length}
                {find.truncated ? '+' : ''}
              </span>
              <Hint label="Next match (Enter)">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-5 w-5"
                  aria-label="Next match"
                  onClick={() => void stepFind(path, 1)}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </Hint>
            </span>
          ))}
        <Hint label={filters.matchesOnly ? 'Showing only matching commits' : 'Show only matching commits'}>
          <Button
            variant={filters.matchesOnly ? 'secondary' : 'ghost'}
            size="icon-sm"
            className="h-7 w-7"
            aria-label="Show only commits matching the search"
            aria-pressed={filters.matchesOnly}
            onClick={() => setFilters(path, { matchesOnly: !filters.matchesOnly })}
          >
            <ListFilter className="size-3.5" />
          </Button>
        </Hint>
        <div className="relative w-44">
          <User className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            value={authorDraft}
            onChange={(e) => setAuthorDraft(e.target.value)}
            onKeyDown={onFindKeyDown(authorDraft, () => setAuthorDraft(''))}
            placeholder="Find author…"
            className="h-7 pl-8 text-xs"
          />
        </div>
        <GraphFindFilters value={filterDraft} onChange={setFilterDraft} />
        {filters.branch && (
          <span className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs text-primary">
            <Filter className="size-3" />
            {filters.branch}
            <button aria-label="Clear branch filter" onClick={() => setFilters(path, { branch: '' })}>
              <X className="size-3" />
            </button>
          </span>
        )}
        {hiddenRefs.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1 rounded-full border border-border-subtle bg-surface-raised px-2 py-0.5 text-xs text-muted hover:text-foreground">
                <EyeOff className="size-3" />
                {hiddenRefs.length} hidden
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Hidden from the graph</DropdownMenuLabel>
              {hiddenRefs.map((name) => (
                <DropdownMenuItem
                  key={name}
                  onClick={() => {
                    useHiddenRefs.getState().show(path, name);
                    void reload(path);
                  }}
                >
                  <Eye /> <span className="max-w-64 truncate font-mono">{name}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  useHiddenRefs.getState().showAll(path);
                  void reload(path);
                }}
              >
                <Eye /> Show all
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <div className="ml-auto flex items-center gap-2 text-xs text-faint">
          {loading && <Spinner className="size-3.5" />}
          <span>
            {commits.length.toLocaleString()}
            {hasMore ? '+' : ''} commit{commits.length === 1 && !hasMore ? '' : 's'}
          </span>
          <DropdownMenu>
            <Hint label="Graph display">
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Graph display options">
                  <Settings2 className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Show in graph</DropdownMenuLabel>
              {(
                [
                  ['refs', 'Branches and tags'],
                  ['message', 'Commit message'],
                  ['author', 'Author'],
                  ['hash', 'Hash'],
                  ['date', 'Date'],
                ] as const
              ).map(([key, label]) => (
                <DropdownMenuCheckboxItem
                  key={key}
                  checked={graphColumns[key]}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(checked) => setGraphColumn(key, checked === true)}
                >
                  {label}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuCheckboxItem
                checked={graphTail}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(checked) => setGraphTail(checked === true)}
              >
                Lane color band
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {resetPending && (
        <div
          className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-primary/10 px-3 py-1.5 text-xs text-primary"
          role="status"
          aria-label={`Reset ${resetPending.mode} armed — pick a target commit on the graph`}
        >
          <RotateCcw className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            Reset {resetPending.mode} armed — click a commit to reset to it
          </span>
          <button className="shrink-0 underline underline-offset-2" onClick={() => setResetPending(null)}>
            Cancel
          </button>
        </div>
      )}
      {path !== '' && <BisectBanner path={path} />}
      <div
        className={cn(
          'glass-bar relative z-10 flex h-6 shrink-0 select-none items-center gap-2 border-b border-border-subtle pr-4 text-[10px] font-semibold uppercase tracking-wide text-faint',
          graphColumns.refs ? 'pl-1' : 'pl-4',
        )}
        aria-hidden
      >
        {graphColumns.refs && (
          <span className="relative -mr-2 shrink-0 truncate" style={{ width: refWidth }}>
            Branch / tag
            <span
              className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-primary/40"
              title="Drag to resize the branch/tag column, double-click to reset"
              onPointerDown={(e) => beginResize(e, refWidth, clampRefsWidth, setDragRefsWidth, setRefsWidth, () => setDragRefsWidth(null))}
              onDoubleClick={() => setRefsWidth(null)}
            />
          </span>
        )}
        <span className="relative h-full shrink-0 leading-6" style={{ width: gutterWidth, marginRight: GUTTER_GAP }}>
          <span className="block truncate pr-2">Graph</span>
          <span
            ref={thumbRef}
            className="pointer-events-none absolute bottom-0 h-0.5 rounded-full bg-primary/60"
            style={{ display: 'none' }}
          />
          <span
            className="absolute -right-1 top-0 h-full w-2 cursor-col-resize touch-none hover:bg-primary/40"
            title="Drag to resize the graph column, double-click to reset"
            onPointerDown={(e) => beginResize(e, gutterWidth, clampGraphWidth, setDragWidth, setGraphWidth, () => setDragWidth(null))}
            onDoubleClick={() => setGraphWidth(null)}
          />
        </span>
        {graphColumns.message && (
          <span className="min-w-0 flex-1 truncate">
            Message
          </span>
        )}
        {graphColumns.author && (
          <span className="relative shrink-0 truncate" style={{ width: authorWidth }}>
            Author
            <span
              className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-primary/40"
              title="Drag to resize the author column, double-click to reset"
              onPointerDown={(e) => beginResize(e, authorWidth, clampAuthorWidth, setDragAuthorWidth, setAuthorWidth, () => setDragAuthorWidth(null))}
              onDoubleClick={() => setAuthorWidth(null)}
            />
          </span>
        )}
        {graphColumns.hash && (
          <span className={cn('w-14 shrink-0', graphColumns.message ? 'text-right' : 'text-left')}>Hash</span>
        )}
        {graphColumns.date && (
          <span className={cn('w-[4.5rem] shrink-0', graphColumns.message ? 'text-right' : 'text-left')}>Date</span>
        )}
        {!graphColumns.message && <span className="min-w-0 flex-1" />}
      </div>
      <div ref={scrollRef} tabIndex={-1} className="relative z-[1] min-h-0 flex-1 overflow-y-auto bg-transparent outline-none" role="table" aria-label="Commits">
        <WipRow
          gutterWidth={gutterWidth}
          contentWidth={contentWidth}
          laneWidth={laneWidth}
          headLane={headWipAnchor.lane}
          passing={headWipAnchor.passing}
          headDirectlyBelow={headWipAnchor.directlyBelow}
          showRefs={graphColumns.refs}
          refWidth={refWidth}
        />
        {rows.length === 0 && !loading ? (
          error ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-danger">
              <span className="[overflow-wrap:anywhere]">Could not load the history: {error}</span>
              <Button variant="ghost" size="sm" onClick={() => void reload(path)}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-faint">
              <span>{filtersActive ? EMPTY.commitsFiltered : EMPTY.commits}</span>
              {filtersActive && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFilters(path, { branch: '', matchesOnly: false })}
                >
                  Clear filters
                </Button>
              )}
            </div>
          )
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {items.map((item) => {
              const row = rows[item.index];
              const commit = commits[item.index];
              if (!row || !commit) return null;
              return (
                <div
                  key={commit.oid}
                  className={cn(
                    locatedOid === commit.oid
                      ? 'animate-locate rounded-md bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]'
                      : matchOids.has(commit.oid) && 'shadow-[inset_2px_0_0_hsl(var(--primary)/0.45)]',
                  )}
                  data-search-match={matchOids.has(commit.oid) ? (locatedOid === commit.oid ? 'active' : 'true') : undefined}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  <CommitRow
                    commit={commit}
                    row={row}
                    gutterWidth={gutterWidth}
                    contentWidth={contentWidth}
                    selected={selectedOid === commit.oid || selectedOids.includes(commit.oid)}
                    laneWidth={laneWidth}
                    columns={graphColumns}
                    refWidth={refWidth}
                    authorWidth={authorWidth}
                    showTail={graphTail}
                    headBranch={headBranch}
                    worktrees={worktreeBranches}
                    resettableBranches={localBranchNames}
                    prByBranch={prByBranch}
                    onPullRequestOpen={openPrDetail}
                    bisectMark={bisectMarkOf.get(commit.oid) ?? null}
                    draggingBranch={
                      dragging && commit.refs.some((r) => r.kind === 'localBranch' && r.shorthand === dragging)
                        ? dragging
                        : null
                    }
                    dropTargetBranch={
                      dropTarget && commit.refs.some((r) => r.kind === 'localBranch' && r.shorthand === dropTarget)
                        ? dropTarget
                        : null
                    }
                    onSelect={onRowSelect}
                    onContextMenu={onContextMenu}
                    onCheckoutRef={checkoutRef}
                    onRefMenu={onRefMenu}
                    onResetToRemote={resetToRemote}
                    onBranchDragStart={onBranchDragStart}
                    onBranchDragEnd={onBranchDragEnd}
                    onBranchDragOver={onBranchDragOver}
                    onBranchDragLeave={onBranchDragLeave}
                    onBranchDrop={onBranchDrop}
                  />
                </div>
              );
            })}
          </div>
        )}
        {error && rows.length > 0 && !loading && (
          <div className="flex items-center justify-center gap-2 px-3 py-2 text-xs text-danger">
            <span className="[overflow-wrap:anywhere]">Could not load more commits: {error}</span>
            <button className="shrink-0 underline underline-offset-2" onClick={() => void reload(path)}>
              Retry
            </button>
          </div>
        )}
      </div>

      {refMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setRefMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: refMenu.x, top: refMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className={cn('max-w-64 truncate', refMenu.ref.kind === 'stash' ? 'font-normal' : 'font-mono')}>
              {refMenu.ref.shorthand}
            </DropdownMenuLabel>
            {refMenu.ref.kind === 'stash' && (
              <>
                <DropdownMenuItem
                  onClick={() => void act('Apply stash', () => ipc.stashApply(path, stashIndexOf(refMenu.ref)))}
                >
                  <Archive /> <ShortcutLabel text="Apply stash (keep it)" shortcutKey="a" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => void act('Pop stash', () => ipc.stashPop(path, stashIndexOf(refMenu.ref)))}
                >
                  <ArchiveRestore /> <ShortcutLabel text="Pop stash" shortcutKey="p" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  destructive
                  onClick={() => {
                    const ref = refMenu.ref;
                    void confirmDialog({
                      title: 'Drop this stash?',
                      description: 'The stashed changes are deleted and cannot be recovered.',
                      path: ref.shorthand,
                      confirmLabel: 'Drop stash',
                      destructive: true,
                    }).then((ok) => {
                      if (ok) void act('Drop stash', () => ipc.stashDrop(path, stashIndexOf(ref)));
                    });
                  }}
                >
                  <Trash2 /> <ShortcutLabel text="Drop stash…" shortcutKey="d" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    const ref = refMenu.ref;
                    const base = refMenu.commit.parents[0];
                    if (!base) return;
                    openDialog('stashBranch', {
                      index: stashIndexOf(ref),
                      oid: base,
                      message: ref.shorthand,
                    });
                  }}
                >
                  <GitBranchPlus /> <ShortcutLabel text="Create branch from stash…" shortcutKey="b" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    openDialog('stashRename', {
                      index: stashIndexOf(refMenu.ref),
                      message: refMenu.ref.shorthand,
                    })
                  }
                >
                  <Pencil /> <ShortcutLabel text="Rename stash…" shortcutKey="n" />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {refMenu.ref.kind !== 'stash' && (
              <>
                {refMenu.ref.kind !== 'tag' && (
                  <DropdownMenuItem onClick={() => setFilters(path, { branch: refMenu.ref.shorthand })}>
                    <Filter /> <ShortcutLabel text="Show only this branch" shortcutKey="y" />
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  disabled={refMenu.ref.shorthand === repo?.headBranch}
                  onClick={() => {
                    useHiddenRefs.getState().hide(path, refMenu.ref.shorthand);
                    void reload(path);
                  }}
                >
                  <EyeOff /> <ShortcutLabel text="Hide from graph" shortcutKey="h" />
                </DropdownMenuItem>
                {refMenu.ref.kind !== 'tag' && <DropdownMenuSeparator />}
              </>
            )}
            {refMenu.ref.kind !== 'tag' && refMenu.ref.kind !== 'stash' && (
              <>
                <DropdownMenuItem onClick={() => checkoutRef(refMenu.ref)}>
                  <Check /> <ShortcutLabel text="Checkout" shortcutKey="c" /> {refMenu.ref.shorthand}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!repo?.headBranch || refMenu.ref.shorthand === repo.headBranch}
                  onClick={() => {
                    if (repo?.headBranch) useCompare.getState().openCompare(repo.headBranch, refMenu.ref.shorthand);
                  }}
                >
                  <GitCompareArrows /> <ShortcutLabel text="Compare with current…" shortcutKey="a" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    void act(`Merge ${refMenu.ref.shorthand}`, () => ipc.merge(path, refMenu.ref.shorthand, true), {
                      kind: 'merge',
                      extra: { branch: refMenu.ref.shorthand },
                    })
                  }
                >
                  <GitMerge /> <ShortcutLabel text="Merge" shortcutKey="m" /> into current branch
                  <MenuShortcut id="git.mergeIntoCurrent" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={refMenuFf !== true}
                  onClick={() =>
                    void act(`Fast-forward to ${refMenu.ref.shorthand}`, () => ipc.merge(path, refMenu.ref.shorthand, false), {
                      kind: 'merge',
                      extra: { branch: refMenu.ref.shorthand },
                    })
                  }
                >
                  <FastForward /> <ShortcutLabel text="Fast-forward current branch to this" shortcutKey="f" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    void act(`Rebase onto ${refMenu.ref.shorthand}`, () => ipc.rebase(path, refMenu.ref.shorthand), {
                      kind: 'rebase',
                    })
                  }
                >
                  <ListRestart /> <ShortcutLabel text="Rebase" shortcutKey="r" /> current branch onto this
                </DropdownMenuItem>
                {refMenuResetTarget && (
                  <DropdownMenuItem
                    destructive
                    className={resetChordArmed ? 'bg-surface-raised' : undefined}
                    onClick={() => resetToRemote(refMenu.ref, refMenu.commit)}
                  >
                    <RotateCcw /> <ShortcutLabel text="Reset" shortcutKey="r" /> {refMenuResetTarget} to this…
                    <MenuShortcut id="git.resetHard" />
                  </DropdownMenuItem>
                )}
                {refMenu.ref.kind === 'localBranch' && (
                  <>
                    <DropdownMenuItem
                      onClick={() =>
                        void act(`Pull ${refMenu.ref.shorthand}`, () =>
                          ipc.pullBranch(path, refMenu.ref.shorthand),
                        )
                      }
                    >
                      <ArrowDownToLine /> <ShortcutLabel text="Pull" shortcutKey="u" />
                      <MenuShortcut id="git.pull" />
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void pushBranch(refMenu.ref.shorthand)}>
                      <ArrowUpFromLine /> <ShortcutLabel text="Push" shortcutKey="p" />
                      <MenuShortcut id="git.push" />
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openDialog('rename', refMenu.ref.shorthand)}>
                      <Pencil /> <ShortcutLabel text="Rename…" shortcutKey="n" />
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(refMenu.ref.shorthand);
                toast.success('Name copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy name" shortcutKey="o" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {menu && (
        <DropdownMenu open onOpenChange={(o) => !o && setMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: menu.x, top: menu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="font-mono">{menu.commit.shortOid}</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => void act(`Checkout ${menu.commit.shortOid}`, () => ipc.checkoutDetached(path, menu.commit.oid), { kind: 'checkout' })}
            >
              <ShortcutLabel text="Checkout commit (detached)" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openDialog('createBranch', menu.commit.oid)}>
              <GitBranchPlus /> <ShortcutLabel text="Create branch here…" shortcutKey="b" />
              <MenuShortcut id="git.branch" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openDialog('createTag', menu.commit.oid)}>
              <TagIcon /> <ShortcutLabel text="Create tag here…" shortcutKey="t" />
              <MenuShortcut id="git.tag" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openDialog('createWorktree', { oid: menu.commit.oid })}>
              <FolderTree /> <ShortcutLabel text="New worktree from here…" shortcutKey="w" />
              <MenuShortcut id="git.worktree" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {menu.commit.refs.some((ref) => ref.kind === 'localBranch') && (
              <>
                {menu.commit.refs
                  .filter((ref) => ref.kind === 'localBranch')
                  .map((ref) => (
                    <DropdownMenuItem key={ref.name} onClick={() => void pushBranch(ref.shorthand)}>
                      <ArrowUpFromLine />
                      <span className="max-w-64 truncate"><ShortcutLabel text="Push" shortcutKey="p" /> {ref.shorthand}</span>
                      {aheadOf(ref.shorthand) > 0 && (
                        <span className="pl-3 text-[11px] tabular-nums text-muted">↑{aheadOf(ref.shorthand)}</span>
                      )}
                      <MenuShortcut id="git.push" />
                    </DropdownMenuItem>
                  ))}
                <DropdownMenuSeparator />
              </>
            )}
            {pickSelection ? (
              <DropdownMenuItem onClick={() => openDialog('cherryPick', { oids: pickSelection })}>
                <ListRestart /> <ShortcutLabel text="Cherry-pick" shortcutKey="k" /> {pickSelection.length} commits onto current branch…
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => openDialog('cherryPick', menu.commit.oid)}>
                <ListRestart /> <ShortcutLabel text="Cherry-pick onto current branch…" shortcutKey="k" />
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() =>
                void act(`Revert ${menu.commit.shortOid}`, () => ipc.revert(path, menu.commit.oid), {
                  kind: 'revert',
                })
              }
            >
              <Undo2 /> <ShortcutLabel text="Revert commit" shortcutKey="v" />
            </DropdownMenuItem>
            {compareSelection && (
              <DropdownMenuItem
                onClick={() => useCompare.getState().openCompare(compareSelection.base, compareSelection.head)}
              >
                <GitCompareArrows /> Compare these 2 commits…
              </DropdownMenuItem>
            )}
            {multiSelection?.contiguous && (
              <DropdownMenuItem
                onClick={() =>
                  openDialog('interactiveRebase', {
                    baseOid: multiSelection.baseOid,
                    squashOids: selectedOids,
                  })
                }
              >
                <Combine /> <ShortcutLabel text="Squash" shortcutKey="s" /> {multiSelection.count} commits
              </DropdownMenuItem>
            )}
            {multiSelection && (
              <DropdownMenuItem
                destructive
                onClick={() =>
                  openDialog('interactiveRebase', {
                    baseOid: multiSelection.baseOid,
                    dropOids: selectedOids,
                  })
                }
              >
                <Trash2 /> <ShortcutLabel text="Drop" shortcutKey="d" /> {multiSelection.count} commits
              </DropdownMenuItem>
            )}
            {!menu.commit.isHead && (
              <DropdownMenuItem onClick={() => openDialog('interactiveRebase', menu.commit.oid)}>
                <ListOrdered /> <ShortcutLabel text="Interactively rebase onto here…" shortcutKey="i" />
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={!hasStaged || menu.commit.parents.length > 1}
              title={hasStaged ? undefined : 'Stage some changes first'}
              onClick={() =>
                void act(
                  `Fixup for ${menu.commit.shortOid}`,
                  () => commitWithLfsGuard(path, `fixup! ${menu.commit.summary}`, false),
                  { kind: 'commit' },
                )
              }
            >
              <Combine /> Create fixup commit for this
            </DropdownMenuItem>
            {!menu.commit.isHead && (
              <DropdownMenuItem
                onClick={() => openDialog('interactiveRebase', { baseOid: menu.commit.oid, autosquash: true })}
              >
                <Combine /> Autosquash onto here…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={menuEditBlocker !== null}
              title={menuEditHint}
              onClick={() => openDialog('editCommitMessage', { oid: menu.commit.oid })}
            >
              <Pencil /> <ShortcutLabel text="Edit message…" shortcutKey="e" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => bisectMarkHere(menu.commit, 'bad')}>
              <X /> <ShortcutLabel text={bisect?.active ? 'Bisect: mark bad here' : 'Bisect: start here as bad…'} shortcutKey="x" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => bisectMarkHere(menu.commit, 'good')}>
              <Check /> <ShortcutLabel text={bisect?.active ? 'Bisect: mark good here' : 'Bisect: mark good here (starts bisect)'} shortcutKey="k" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(menu.commit.oid);
                toast.success('Hash copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy hash" shortcutKey="h" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(menu.commit.shortOid);
                toast.success('Short hash copied');
              }}
            >
              <Copy /> Copy short hash
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const text = menu.commit.body ? `${menu.commit.summary}\n\n${menu.commit.body}` : menu.commit.summary;
                void navigator.clipboard.writeText(text);
                toast.success('Message copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy message" shortcutKey="m" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const multi = selectedOids.length > 1 && selectedOids.includes(menu.commit.oid);
                const oids = pickSelection
                  ? pickSelection
                  : multi
                    ? selectedOids
                        .map((oid) => commits.findIndex((c) => c.oid === oid))
                        .filter((i) => i >= 0)
                        .sort((a, b) => b - a)
                        .map((i) => commits[i].oid)
                    : [menu.commit.oid];
                void ipc
                  .patchFormat(path, oids)
                  .then((patch) => navigator.clipboard.writeText(patch))
                  .then(() => toast.success(oids.length > 1 ? `${oids.length} patches copied` : 'Patch copied'))
                  .catch((error) => failToast('Copy patch', error));
              }}
            >
              <FileDiff /> <ShortcutLabel text="Copy as patch" shortcutKey="a" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void openCommitOnForge(menu.commit.oid)}>
              <ExternalLink /> <ShortcutLabel text="Open on forge" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => void resetSoft(menu.commit)}
            >
              <RotateCcw /> <ShortcutLabel text="Reset here (soft)" shortcutIndex={0} />
              <MenuShortcut id="git.resetSoft" />
            </DropdownMenuItem>
            <DropdownMenuItem
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => void resetMixed(menu.commit)}
            >
              <RotateCcw /> <ShortcutLabel text="Reset here (mixed)" shortcutIndex={0} />
              <MenuShortcut id="git.resetMixed" />
            </DropdownMenuItem>
            <DropdownMenuItem
              destructive
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => {
                useUi.getState().setResetPending(null);
                resetHard(menu.commit);
              }}
            >
              <RotateCcw /> <ShortcutLabel text="Reset here (hard)" shortcutIndex={0} />
              <MenuShortcut id="git.resetHard" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <BranchDropDialog
        drop={dropAction}
        headBranch={repo?.headBranch ?? null}
        onClose={() => setDropAction(null)}
        onSelect={(action) => void handleDropSelect(action)}
      />
    </section>
  );
}
