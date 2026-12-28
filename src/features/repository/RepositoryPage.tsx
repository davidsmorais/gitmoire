import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useRepo } from './store';
import { failToast } from '@/shared/copy';
import { activateRepoJumpSlot, cycleRepoTab, requestCloseRepo } from './repoActions';
import { useGraph } from '@/features/graph/store';
import { sidebarVisible, useUi } from '@/features/ui/store';
import { RepoTabs } from '@/components/RepoTabs';
import { StatusBar } from '@/components/StatusBar';
import { Toolbar } from '@/components/Toolbar';
import { CenterTabs, editorSaveAction } from '@/components/CenterTabs';
import { Sidebar } from '@/features/sidebar/Sidebar';
import { CommitGraph } from '@/features/graph/CommitGraph';
import { InteractiveRebaseDialog } from '@/features/graph/InteractiveRebaseDialog';
import { EditCommitMessageDialog } from '@/features/commit/EditCommitMessageDialog';
import { DiffPanel } from '@/features/diff/DiffPanel';
import { EditorPanel, editorCloseShortcut } from '@/features/editor/EditorPanel';
import { useEditorStore } from '@/features/editor/editorStore';
import { commitShortcut, atomicCommitShortcut } from '@/features/commit/WorkingCopyPanel';
import { closeActiveInFileFind } from '@/features/find/findEscape';
import { FileHistoryPanel } from '@/features/history/FileHistoryPanel';
import { Inspector } from '@/features/inspector/Inspector';
const TerminalPanel = lazy(() =>
  import('@/features/terminal/TerminalPanel').then((m) => ({ default: m.TerminalPanel })),
);
import { useActionSummonShortcuts } from '@/features/actions/useActionSummon';
import { terminalClosePaneAction, terminalFocusPaneAction, terminalSplitAction } from '@/features/terminal/sessions';
import { CommandPalette } from '@/components/CommandPalette';
const ConflictResolver = lazy(() =>
  import('@/features/conflicts/ConflictResolver').then((m) => ({ default: m.ConflictResolver })),
);
import { RepoDialogs } from './RepoDialogs';
import { AddSubmoduleDialog } from './AddSubmoduleDialog';
import { CloneDialog } from './CloneDialog';
const LazyReviewWorkspace = lazy(() =>
  import('@/features/review/ReviewWorkspace').then((m) => ({ default: m.ReviewWorkspace })),
);
const LazyReviewStartDialog = lazy(() =>
  import('@/features/review/ReviewStartDialog').then((m) => ({ default: m.ReviewStartDialog })),
);
import { lazyDialog } from '@/components/LazyDialog';
import { useClosedTabs } from '@/features/ui/closedTabs';
import { useReflog } from '@/features/reflog/store';
import { usePatch } from '@/features/patch/store';
import { useCompare } from '@/features/compare/store';

const SettingsDialog = lazyDialog(
  () => import('@/features/settings/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
  () => useUi((s) => s.dialog === 'settings'),
);
const ReflogDialog = lazyDialog(
  () => import('@/features/reflog/ReflogDialog').then((m) => ({ default: m.ReflogDialog })),
  () => useReflog((s) => s.open),
);
const ApplyPatchDialog = lazyDialog(
  () => import('@/features/patch/ApplyPatchDialog').then((m) => ({ default: m.ApplyPatchDialog })),
  () => usePatch((s) => s.open),
);
const CompareDialog = lazyDialog(
  () => import('@/features/compare/CompareDialog').then((m) => ({ default: m.CompareDialog })),
  () => useCompare((s) => s.open),
);
const CreatePrDialog = lazyDialog(
  () => import('@/features/forge/CreatePrDialog').then((m) => ({ default: m.CreatePrDialog })),
  () => useUi((s) => s.dialog === 'createPullRequest'),
);
const CreateWorktreeDialog = lazyDialog(
  () => import('@/features/worktrees/CreateWorktreeDialog').then((m) => ({ default: m.CreateWorktreeDialog })),
  () => useUi((s) => s.dialog === 'createWorktree'),
);
const ManageWorktreesDialog = lazyDialog(
  () => import('@/features/worktrees/ManageWorktreesDialog').then((m) => ({ default: m.ManageWorktreesDialog })),
  () => useUi((s) => s.dialog === 'manageWorktrees'),
);
import { useForge } from '@/features/forge/store';
import { useReview } from '@/features/review/store';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { fetchAllRemotes, pullDefault, pushDefault, pushForceDefault, pushTagsDefault, requestMergePicker, requestResetArm } from './syncActions';
import { abortMergeFlow, abortRebaseFlow } from './merge';
import { useCommitDraft } from '@/features/commit/draftStore';
import { requestDiscardAllUnstaged, stageAllChanges, toggleAmend, toggleCommitFocus, yoloAmend } from '@/features/commit/workingCopyActions';
import { useUndo } from '@/features/history/undoStore';
import { useSettings } from '@/features/settings/store';
import { ipc, listen } from '@/core/ipc';
import { Button, Hint, Kbd, Logo, cn } from '@darkmagicstudios/design-system';
import { basename, modKey } from '@/shared/utils';

const OVERLAY_SHOW_DELAY = 250;
const OVERLAY_MIN_VISIBLE = 450;
const SIDEBAR_DEFAULT_SIZE = 18;
const INSPECTOR_DEFAULT_SIZE = 28;
const INSPECTOR_MIN_SIZE = 20;

function useRepoLoadingOverlay(): boolean {
  const active = useRepo((s) => s.opening !== null || s.refreshing);
  const [visible, setVisible] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    if (active) {
      if (visible) return;
      const timer = window.setTimeout(() => {
        shownAt.current = Date.now();
        setVisible(true);
      }, OVERLAY_SHOW_DELAY);
      return () => window.clearTimeout(timer);
    }
    if (!visible) return;
    const remaining = Math.max(0, OVERLAY_MIN_VISIBLE - (Date.now() - shownAt.current));
    const timer = window.setTimeout(() => setVisible(false), remaining);
    return () => window.clearTimeout(timer);
  }, [active, visible]);
  return visible;
}

function focusInTerminalPane(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active?.closest?.('.terminal-host, .xterm')) return false;
  return !active.closest('[data-agent-pane]');
}

function RepoLoadingOverlay() {
  const visible = useRepoLoadingOverlay();
  const opening = useRepo((s) => s.opening);
  const repoName = useRepo((s) => s.repo?.name ?? '');
  if (!visible) return null;
  const name = opening ? basename(opening) : repoName;
  return (
    <div className="animate-fade-in absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background/95 backdrop-blur-sm">
      <Logo size={64} animated="loop" className="logo-draw-loop text-primary" />
      {name && (
        <span className="max-w-md truncate text-sm text-muted">Opening {name}…</span>
      )}
    </div>
  );
}

export function RepositoryPage() {
  const repo = useRepo((s) => s.repo);
  const refresh = useRepo((s) => s.refresh);
  const reload = useGraph((s) => s.reload);
  const navigate = useNavigate();
  const toggleTerminal = useUi((s) => s.toggleTerminal);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const sidebarOpen = useUi(sidebarVisible);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const openPalette = useUi((s) => s.openPalette);
  const terminalOpen = useUi((s) => s.terminalOpen);
  const conflictFile = useUi((s) => s.conflictFile);
  const centerDiff = useUi((s) => s.centerDiff);
  const centerEditor = useUi((s) => s.centerEditor);
  const centerFileHistory = useUi((s) => s.centerFileHistory);
  const centerTabs = useUi((s) => s.centerTabs);
  const activeCenterTabId = useUi((s) => s.activeCenterTabId);
  const closeCenterDiff = useUi((s) => s.closeCenterDiff);
  const reviewOpen = useReview((s) => s.workspaceOpen);
  const repoPath = repo?.path ?? null;
  useEffect(() => {
    if (!repoPath) {
      navigate('/welcome', { replace: true });
      return;
    }
    useGraph.getState().select(null);
    useReview.getState().closeWorkspace();
    const ui = useUi.getState();
    ui.closeAllCenterTabs();
    useClosedTabs.getState().setContextRepoPath(repoPath);
    useEditorStore.getState().clearAllDrafts();
    ui.selectFile(null);
    ui.openConflict(null);

    let unlisten: (() => void) | undefined;
    let cancelled = false;
    let refreshing = false;
    let pending = false;
    let refsFingerprint: string | null = null;
    const stillCurrent = () => !cancelled && useRepo.getState().repo?.path === repoPath;
    void ipc
      .refFingerprint(repoPath)
      .then((fingerprint) => {
        if (stillCurrent() && refsFingerprint === null) refsFingerprint = fingerprint;
      })
      .catch(() => undefined);
    const handleChange = async () => {
      if (refreshing) {
        pending = true;
        return;
      }
      refreshing = true;
      try {
        do {
          pending = false;
          if (!stillCurrent()) return;
          const fingerprint = await ipc.refFingerprint(repoPath);
          if (!stillCurrent()) return;
          const refsChanged = refsFingerprint !== fingerprint;
          refsFingerprint = fingerprint;
          if (refsChanged) {
            await useRepo.getState().refresh();
            if (!stillCurrent()) return;
            await useGraph.getState().reload(repoPath);
          } else {
            await useRepo.getState().refreshStatus({ includeLfs: true });
          }
          if (!stillCurrent()) return;
          await import('@/features/bisect/store').then(({ useBisect }) => {
            if (!stillCurrent()) return;
            if (!refsChanged && !useBisect.getState().bisect?.active) return;
            return useBisect.getState().refresh(repoPath);
          });
        } while (pending && stillCurrent());
      } finally {
        refreshing = false;
      }
    };
    void ipc.watchRepo(repoPath).catch((error) => {
      if (stillCurrent()) failToast('Watching for changes', error);
    });
    void listen('repo-changed', () => {
      void handleChange().catch(() => undefined);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });

    return () => {
      cancelled = true;
      unlisten?.();
      void ipc.watchStop();
    };
  }, [repoPath, reload, navigate]);

  const repoRemotes = useRepo((s) => s.remotes);
  const repoBranches = useRepo((s) => s.branches);
  const forgeKey = useMemo(() => {
    if (repoRemotes.length === 0) return '';
    const upstream = repoBranches.find((b) => !b.isRemote && b.isHead)?.upstream ?? '';
    return `${repoRemotes.map((r) => `${r.name}=${r.url}`).join(',')}|${upstream}`;
  }, [repoRemotes, repoBranches]);
  const showPullRequests = useSettings((s) => s.showPullRequests);
  const showIssues = useSettings((s) => s.showIssues);
  const showForge = showPullRequests || showIssues;
  useEffect(() => {
    if (repoPath && forgeKey && showForge) void useForge.getState().load();
    else useForge.getState().reset();
  }, [repoPath, forgeKey, showForge]);

  const settingsOpen = useUi((s) => s.dialog === 'settings');
  const settingsWasOpen = useRef(false);
  useEffect(() => {
    if (settingsOpen) {
      settingsWasOpen.current = true;
      return;
    }
    if (!settingsWasOpen.current) return;
    settingsWasOpen.current = false;
    if (repoPath && forgeKey && showForge && !useForge.getState().hasAccount) {
      void useForge.getState().load(true);
    }
  }, [settingsOpen, repoPath, forgeKey, showForge]);

  const autoFetchMinutes = useSettings((s) => s.autoFetchMinutes);
  const autoFetchRemotes = useRepo((s) => s.remotes.map((remote) => remote.name).join('\n'));
  useEffect(() => {
    if (!repoPath || !autoFetchMinutes || !autoFetchRemotes) return;
    let fetching = false;
    let lastFetch = 0;
    const tick = async () => {
      if (fetching || document.hidden) return;
      if (Date.now() - lastFetch < 30_000) return;
      const state = useRepo.getState();
      if (state.busy || state.repo?.path !== repoPath) return;
      const remoteNames = state.remotes.map((remote) => remote.name);
      if (remoteNames.length === 0) return;
      fetching = true;
      lastFetch = Date.now();
      try {
        for (const remote of remoteNames) await ipc.fetch(repoPath, remote, true, false);
        if (useRepo.getState().repo?.path === repoPath) useRepo.getState().markFetched();
      } catch {
        lastFetch = Date.now() + 4 * 60_000;
      } finally {
        fetching = false;
      }
    };
    const id = window.setInterval(() => void tick(), autoFetchMinutes * 60_000);
    const onFocus = () => void tick();
    window.addEventListener('focus', onFocus);
    void tick();
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [repoPath, autoFetchMinutes, autoFetchRemotes]);

  useEffect(() => {
    if (!repoPath) return;
    let lastRefresh = 0;
    const refreshOnReturn = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastRefresh < 3_000) return;
      const state = useRepo.getState();
      if (state.busy || state.repo?.path !== repoPath) return;
      if (!state.worktrees.some((wt) => !wt.isCurrent && !wt.isMissing)) return;
      lastRefresh = now;
      void state.refreshWorktrees();
    };
    const onVisibility = () => {
      if (!document.hidden) refreshOnReturn();
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [repoPath]);

  const refreshAll = useCallback(async () => {
    if (!repo) return;
    await refresh();
    await reload(repo.path);
  }, [repo, refresh, reload]);

  const handleCloseTab = useCallback(() => {
    const ui = useUi.getState();
    if (ui.activeCenterTabId !== 'graph') {
      if (ui.centerEditor) editorCloseShortcut.current?.();
      else ui.closeCenterTab(ui.activeCenterTabId);
      return;
    }
    const path = useRepo.getState().repo?.path;
    if (path && ui.centerTabs.length === 0) void requestCloseRepo(path);
  }, []);

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      {
        id: 'repo.palette',
        handler: (event: KeyboardEvent) => {
          if (event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'p') return;
          setPaletteOpen(true);
        },
      },
      { id: 'repo.openFile', handler: () => openPalette('openFile') },
      { id: 'repo.toggleTerminal', handler: () => toggleTerminal() },
      {
        id: 'terminal.split',
        allowInInput: true,
        handler: () => {
          if (!useUi.getState().terminalOpen) toggleTerminal();
          else terminalSplitAction.current?.();
        },
      },
      {
        id: 'terminal.closePane',
        allowInInput: true,
        handler: () => {
          if (terminalClosePaneAction.current?.()) return;
          handleCloseTab();
        },
      },
      {
        id: 'terminal.prevPane',
        allowInInput: true,
        handler: () => terminalFocusPaneAction.current?.(-1),
      },
      {
        id: 'terminal.nextPane',
        allowInInput: true,
        handler: () => terminalFocusPaneAction.current?.(1),
      },
      {
        id: 'agent.closeTab',
        allowInInput: true,
        handler: () => {
          if (focusInTerminalPane() && terminalClosePaneAction.current?.()) return;
          handleCloseTab();
        },
      },
      { id: 'repo.toggleSidebar', handler: () => toggleSidebar() },
      { id: 'repo.toggleInspector', handler: () => useUi.getState().toggleInspector() },
      { id: 'repo.toggleExplorer', handler: () => useUi.getState().toggleFileExplorer() },
      {
        id: 'repo.undo',
        skipInInput: true,
        handler: () => {
          const path = useRepo.getState().repo?.path;
          if (path) void useUndo.getState().undo(path).then((ok) => {
              if (ok) void refreshAll();
            });
        },
      },
      {
        id: 'repo.redo',
        skipInInput: true,
        handler: () => {
          const path = useRepo.getState().repo?.path;
          if (path) void useUndo.getState().redo(path).then((ok) => {
              if (ok) void refreshAll();
            });
        },
      },
      { id: 'repo.refresh', handler: () => void refreshAll() },
      { id: 'repo.commit', handler: () => commitShortcut.current?.() },
      {
        id: 'repo.save',
        handler: () => {
          void editorSaveAction.current?.();
        },
      },
      {
        id: 'repo.close',
        handler: () => handleCloseTab(),
      },
      {
        id: 'repo.openRepo',
        handler: () => useUi.getState().openDialog('openRepo'),
      },
      {
        id: 'repo.switchRepo',
        handler: (event: KeyboardEvent) => {
          const active = document.activeElement as HTMLElement | null;
          if (active?.closest?.('.terminal-host, .xterm')) return;
          activateRepoJumpSlot(Number(event.key));
        },
      },
      {
        id: 'repo.prevRepo',
        handler: () => cycleRepoTab(-1),
      },
      {
        id: 'repo.nextRepo',
        handler: () => cycleRepoTab(1),
      },
      {
        id: 'repo.prevTab',
        allowInInput: true,
        handler: () => useUi.getState().cycleCenterTab(-1),
      },
      {
        id: 'repo.nextTab',
        allowInInput: true,
        handler: () => useUi.getState().cycleCenterTab(1),
      },
      {
        id: 'repo.settings',
        handler: () => useUi.getState().openDialog('settings', { section: 'appearance', focusSearch: true }),
      },
      {
        id: 'repo.escape',
        handler: () => {
          if (closeActiveInFileFind()) return;
          if (useReview.getState().workspaceOpen) {
            useReview.getState().closeWorkspace();
            return;
          }
          const ui = useUi.getState();
          if (ui.resetPending) {
            ui.setResetPending(null);
            return;
          }
          if (ui.dialog || ui.paletteOpen) return;
          if (useGraph.getState().selectedOid) {
            ui.closeCenterDiff();
            useGraph.getState().select(null);
            ui.focusInspector();
            return;
          }
          if (ui.conflictFile) return;
          if (ui.centerEditor) editorCloseShortcut.current?.();
          else if (ui.activeCenterTabId !== 'graph') ui.closeCenterTab(ui.activeCenterTabId);
        },
      },
    ],
    [setPaletteOpen, openPalette, toggleTerminal, toggleSidebar, refreshAll, closeCenterDiff, handleCloseTab],
  );
  useShortcuts(shortcuts);
  useActionSummonShortcuts();

  const gitFlow = useMemo<Shortcut[]>(() => {
    const suspended = () => {
      const ui = useUi.getState();
      if (ui.centerDiff || ui.centerEditor || ui.centerFileHistory || ui.paletteOpen || ui.dialog || ui.conflictFile)
        return true;
      const active = document.activeElement as HTMLElement | null;
      return !!active?.closest?.('.terminal-host, .xterm, [role="menu"]');
    };
    const suspendedWithoutTerminal = () => {
      const ui = useUi.getState();
      if (ui.centerDiff || ui.centerEditor || ui.centerFileHistory || ui.paletteOpen || ui.dialog || ui.conflictFile)
        return true;
      const active = document.activeElement as HTMLElement | null;
      return !!active?.closest?.('[role="menu"]');
    };
    return [
      { id: 'git.fetch', handler: () => { if (!suspended()) void fetchAllRemotes(refreshAll); } },
      { id: 'git.pull', handler: () => { if (!suspended()) void pullDefault(refreshAll); } },
      { id: 'git.push', handler: () => { if (!suspendedWithoutTerminal()) void pushDefault(refreshAll); } },
      { id: 'git.forcePush', handler: () => { if (!suspended()) void pushForceDefault(refreshAll); } },
      { id: 'git.pushTags', skipInInput: true, handler: () => { if (!suspended()) void pushTagsDefault(refreshAll); } },
      { id: 'git.stageAll', handler: () => { if (!suspendedWithoutTerminal()) void stageAllChanges(); } },
      { id: 'git.discard', handler: () => { if (!suspended()) void requestDiscardAllUnstaged(); } },
      { id: 'git.commitBox', handler: () => { if (!suspended()) toggleCommitFocus(); } },
      { id: 'git.atomicCommits', handler: () => { if (!suspended()) atomicCommitShortcut.current?.(); } },
      { id: 'repo.quickCommits', handler: () => { if (!suspended()) openPalette('quickCommits'); } },
      { id: 'git.amend', handler: () => { if (!suspended()) toggleAmend(); } },
      {
        id: 'git.abortOperation',
        skipInInput: true,
        handler: () => {
          const active = document.activeElement as HTMLElement | null;
          if (active?.closest?.('.terminal-host, .xterm, [role="menu"]')) return;
          const ui = useUi.getState();
          if (ui.dialog || ui.paletteOpen || ui.conflictFile) return;
          if ((window.getSelection()?.toString() ?? '') !== '') return;
          const repo = useRepo.getState().repo;
          if (!repo) return;
          if (repo.state === 'merge' || repo.state === 'cherrypick' || repo.squashPending) {
            void abortMergeFlow(repo.path);
          }
          else if (repo.state === 'rebase') void abortRebaseFlow(repo.path);
          else if (useCommitDraft.getState().amendFor === repo.path) {
            useCommitDraft.getState().setAmend(repo.path, false);
            toast.info('Amend cancelled');
          }
        },
      },
      { id: 'git.yoloAmend', handler: () => { if (!suspended()) void yoloAmend(refreshAll); } },
      { id: 'git.reset', handler: () => { if (!suspended()) requestResetArm(); } },
      { id: 'git.mergeIntoCurrent', handler: () => { if (!suspended()) requestMergePicker('intoCurrent'); } },
      { id: 'git.mergeIntoTarget', handler: () => { if (!suspended()) requestMergePicker('intoTarget'); } },
      { id: 'git.branch', handler: () => { if (!suspended()) useUi.getState().openDialog('createBranch'); } },
      { id: 'git.worktree', handler: () => { if (!suspended()) useUi.getState().openDialog('createWorktree'); } },
      { id: 'git.worktrees', handler: () => { if (!suspended()) useUi.getState().openDialog('manageWorktrees'); } },
      { id: 'git.tag', handler: () => { if (!suspended()) useUi.getState().openDialog('createTag'); } },
      { id: 'git.home', handler: () => { if (!suspended()) navigate('/welcome'); } },
    ];
  }, [refreshAll, navigate]);
  useShortcuts(gitFlow);

  const focusMode = !!centerFileHistory && !centerEditor && !centerDiff;
  const showSidebar = sidebarOpen && !focusMode;
  const showInspector = inspectorOpen && !focusMode;
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;
  const showSidebarRef = useRef(showSidebar);
  showSidebarRef.current = showSidebar;
  const sidebarDragging = useRef(false);
  const sidebarPanel = useRef<ImperativePanelHandle>(null);
  const inspectorPanel = useRef<ImperativePanelHandle>(null);
  const inspectorSizeBeforeCollapse = useRef<number | null>(null);
  useEffect(() => {
    const panel = sidebarPanel.current;
    if (!panel) return;
    if (showSidebar) {
      if (panel.isCollapsed()) panel.expand(SIDEBAR_DEFAULT_SIZE);
    } else if (!panel.isCollapsed()) {
      panel.collapse();
    }
  }, [showSidebar, repo]);
  useLayoutEffect(() => {
    const panel = inspectorPanel.current;
    if (!panel) return;
    if (showInspector) {
      if (panel.isCollapsed()) panel.resize(inspectorSizeBeforeCollapse.current ?? INSPECTOR_DEFAULT_SIZE);
      inspectorSizeBeforeCollapse.current = null;
    } else if (!panel.isCollapsed()) {
      inspectorSizeBeforeCollapse.current = panel.getSize();
      panel.collapse();
    }
  }, [showInspector, repo]);

  if (!repo) return null;

  return (
    <motion.div
      className="flex h-full flex-col"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
    >
      <RepoTabs />
      <Toolbar onRefresh={refreshAll} />
      <div className="relative flex min-h-0 flex-1">
        <RepoLoadingOverlay />
        <PanelGroup direction="horizontal" autoSaveId="gitmoire-main-v2" className="min-w-0 flex-1">
          <Panel
            ref={sidebarPanel}
            id="sidebar"
            order={1}
            defaultSize={SIDEBAR_DEFAULT_SIZE}
            minSize={13}
            maxSize={30}
            collapsible
            collapsedSize={0}
            onCollapse={() => {
              if (sidebarDragging.current) {
                const ui = useUi.getState();
                if (ui.sidebarOpen && !ui.sidebarHiddenForDiff && !focusModeRef.current) ui.setSidebarOpen(false);
                return;
              }
              if (showSidebarRef.current) {
                requestAnimationFrame(() => {
                  const panel = sidebarPanel.current;
                  if (panel && showSidebarRef.current && panel.isCollapsed()) panel.expand(SIDEBAR_DEFAULT_SIZE);
                });
              }
            }}
            onExpand={() => {
              if (!sidebarDragging.current) return;
              const ui = useUi.getState();
              if (!ui.sidebarOpen && !ui.sidebarHiddenForDiff && !focusModeRef.current) ui.setSidebarOpen(true);
            }}
          >
            {showSidebar && <Sidebar />}
          </Panel>
          <PanelResizeHandle
            className={cn('w-px bg-border-subtle', !showSidebar && 'hidden')}
            onDragging={(dragging) => {
              sidebarDragging.current = dragging;
            }}
          />
          <Panel id="center" order={2} defaultSize={54} minSize={30}>
            <PanelGroup direction="vertical" autoSaveId="gitmoire-center">
              <Panel minSize={30}>
                <PanelGroup direction="horizontal" autoSaveId="gitmoire-center-top">
                  <Panel minSize={20}>
                    <div className="flex h-full flex-col">
                      {!reviewOpen && centerTabs.length > 0 && <CenterTabs />}
                      <div className="relative min-h-0 flex-1">
                        {reviewOpen ? (
                          <Suspense fallback={null}>
                            <LazyReviewWorkspace />
                          </Suspense>
                        ) : (
                          <>
                            <div className={activeCenterTabId === 'graph' ? 'h-full' : 'hidden'}>
                              <CommitGraph key={repo.path} />
                            </div>
                            {centerEditor ? (
                              <EditorPanel key={centerEditor} file={centerEditor} />
                            ) : centerDiff ? (
                              <DiffPanel target={centerDiff} />
                            ) : (
                              centerFileHistory && (
                                <FileHistoryPanel key={centerFileHistory} file={centerFileHistory} />
                              )
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </Panel>
                </PanelGroup>
              </Panel>
              {terminalOpen && (
                <>
                  <PanelResizeHandle className="h-px bg-border-subtle" />
                  <Panel defaultSize={30} minSize={12} maxSize={60}>
                    <Suspense fallback={null}>
                      <TerminalPanel />
                    </Suspense>
                  </Panel>
                </>
              )}
            </PanelGroup>
          </Panel>
          <PanelResizeHandle className={cn('w-px bg-border-subtle', !showInspector && 'hidden')} />
          <Panel
            ref={inspectorPanel}
            id="inspector"
            order={3}
            defaultSize={INSPECTOR_DEFAULT_SIZE}
            minSize={INSPECTOR_MIN_SIZE}
            maxSize={45}
            collapsible={!showInspector}
            collapsedSize={0}
          >
            {showInspector && <Inspector />}
          </Panel>
        </PanelGroup>
        <div className="flex w-8 shrink-0 flex-col items-center border-l border-border-subtle bg-surface/40 pt-1.5">
          <Hint
            side="left"
            label={
              <span className="flex items-center gap-1">
                {showInspector ? 'Hide right sidebar' : 'Show right sidebar'} <Kbd>{modKey()}</Kbd>
                <Kbd>⇧</Kbd>
                <Kbd>B</Kbd>
              </span>
            }
          >
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={showInspector ? 'Hide right sidebar' : 'Show right sidebar'}
              aria-pressed={inspectorOpen}
              onClick={() => useUi.getState().toggleInspector()}
            >
              {showInspector ? (
                <PanelRightClose className="size-4" />
              ) : (
                <PanelRightOpen className="size-4" />
              )}
            </Button>
          </Hint>
        </div>
      </div>
      <StatusBar />

      <CommandPalette onRefresh={refreshAll} />
      <SettingsDialog />
      <RepoDialogs onDone={refreshAll} />
      <ReflogDialog onDone={refreshAll} />
      <ApplyPatchDialog onDone={refreshAll} />
      <CompareDialog />
      <CreatePrDialog />
      <CreateWorktreeDialog />
      <ManageWorktreesDialog />
      <InteractiveRebaseDialog />
      <EditCommitMessageDialog />
      <Suspense fallback={null}>
        <LazyReviewStartDialog />
      </Suspense>
      <AddSubmoduleDialog onDone={refreshAll} />
      <CloneDialog
        onCloned={(path) =>
          void useRepo
            .getState()
            .open(path)
            .catch((error) =>
              toast.error(
                `Could not open repository: ${(error as { message?: string }).message ?? error}`,
              ),
            )
        }
      />
      {conflictFile && (
        <Suspense fallback={null}>
          <ConflictResolver key={conflictFile} file={conflictFile} onResolved={refreshAll} />
        </Suspense>
      )}
    </motion.div>
  );
}
