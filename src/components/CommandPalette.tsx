import { failToast, errorMessage } from '@/shared/copy';
import { commitWithLfsGuard } from '@/features/commit/lfsGuard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  Clapperboard,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Swords,
  Check,
  ChevronsDownUp,
  Code,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileClock,
  FileSearch,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranchPlus,
  GitMerge,
  GitPullRequest,
  Globe,
  History,
  Home,
  Layers,
  Moon,
  Palette,
  PanelLeft,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Settings,
  SquareTerminal,
  GitGraph,
  Sun,
  Tag as TagIcon,
  Trash2,
  Undo2,
  UserRoundSearch,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  ClipboardPaste,
  ClipboardCopy,
  FileDiff,
} from 'lucide-react';
import { Kbd, Spinner, Badge } from '@darkmagicstudios/design-system';
import { ipc, openExternal, pickDirectory, quitApp } from '@/core/ipc';
import { FileIcon } from '@/components/FileIcon';
import { confirmDialog } from '@/components/confirm';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import {
  requestDiscardAllUnstaged,
  stageAllChanges,
  toggleAmend,
  toggleCommitFocus,
  yoloAmend,
  applyQuickCommit,
} from '@/features/commit/workingCopyActions';
import { fetchAllRemotes, pullDefault, pullWithPreview, pushDefault, requestMergePicker, requestResetArm } from '@/features/repository/syncActions';
import { atomicCommitShortcut } from '@/features/commit/WorkingCopyPanel';
import { openReviewStart } from '@/features/review/store';
import { useRepo } from '@/features/repository/store';
import { abortMergeFlow } from '@/features/repository/merge';
import { continueCherryPick } from '@/features/conflicts/continueSequencer';
import { DEFAULT_SIDEBAR_ELEMENTS, SIDEBAR_ELEMENT_LABELS, sidebarVisible, useUi, type SidebarElementsVisibility } from '@/features/ui/store';
import { reopenLastClosedTab } from '@/features/ui/reopenClosedTab';
import { SIDEBAR_SECTIONS } from '@/features/sidebar/Sidebar';
import { applyTheme, effectiveActionsFor, repoActionsKey, THEMES, themeBase, useSettings, type Theme, type ThemeMeta, type ScopedQuickCommit } from '@/features/settings/store';
import { closeAllReposInGroup, openAllReposInGroup } from '@/features/repository/repoGroups';
import { installCliTool } from '@/features/settings/cliTool';
import { openInEditor, preferredEditor, useEditors } from '@/features/settings/editors';
import { continueInteractiveRebase } from '@/features/history/rebaseContinue';
import { useUndo } from '@/features/history/undoStore';
import { useAiWork } from '@/features/ai/workStore';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { fillQuickCommit, hasQuickCommitFields, joinCommitMessage } from '@darkmagicstudios/core';
import { HookFailedDialog } from '@/components/HookFailedDialog';
import { QuickCommitFillDialog } from '@/features/commit/QuickCommitFillDialog';
import { useBisect } from '@/features/bisect/store';
import { useReflog } from '@/features/reflog/store';
import { copyDiagnostics } from '@/features/settings/copyDiagnostics';
import { usePatch } from '@/features/patch/store';
import { useGraph } from '@/features/graph/store';
import { useForge } from '@/features/forge/store';
import { forgeNoun, pickForgeRemote, remoteWebUrl } from '@darkmagicstudios/core';
import type { CliAgentInfo } from '@darkmagicstudios/core';
import { resolveAgentStyle } from '@/features/agents/agentStyle';
import { AgentIcon } from '@/features/agents/AgentIcon';
import type { WizardAvatar } from '@/features/agents/wizard/types';
import { useAgents } from '@/features/agents/store';
import { navigateToAgents } from '@/features/agents/agentsNavigate';
import { useReplay } from '@/features/replay/store';
import { openAgentsShell } from '@/features/agents/openAgentsShell';
import { openPathGraph, openPathTerminal } from '@/features/agents/openRowTarget';
import { formatCombo } from '@/shared/keymap';
import { runCustomAction } from '@/features/actions/run';
import { currentPullRequestUrl, basename, dirname, modKey } from '@/shared/utils';
import type { DialogContext, DialogKind, PaletteMode } from '@/features/ui/store';

export function CommandPalette({
  onRefresh,
  targetPath,
}: {
  onRefresh: () => Promise<void>;
  targetPath?: string | null;
}) {
  const repo = useRepo((s) => s.repo);
  const editorId = useSettings((s) => s.editorId);
  const { editors } = useEditors();
  const editor = preferredEditor(editors, editorId);
  const branches = useRepo((s) => s.branches);
  const remotes = useRepo((s) => s.remotes);
  const recents = useRepo((s) => s.recents);
  const worktrees = useRepo((s) => s.worktrees);
  const stashes = useRepo((s) => s.stashes);
  const open = useRepo((s) => s.open);
  const paletteOpen = useUi((s) => s.paletteOpen);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const toggleTerminal = useUi((s) => s.toggleTerminal);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const sidebarOpen = useUi(sidebarVisible);
  const sidebarElements = useUi((s) => s.sidebarElements);
  const openDialog = useUi((s) => s.openDialog);
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const zoomIn = useSettings((s) => s.zoomIn);
  const zoomOut = useSettings((s) => s.zoomOut);
  const forgeRepoPath = useForge((s) => s.repoPath);
  const forgeKind = useForge((s) => s.remote?.kind ?? null);
  const forgeAccount = useForge((s) => s.hasAccount);
  const undoStack = useUndo((s) => s.undoStack);
  const redoStack = useUndo((s) => s.redoStack);
  const navigate = useNavigate();
  const location = useLocation();
  const inAgentsView = location.pathname === '/agents';

  const path = targetPath ?? repo?.path ?? '';
  const repoState = repo?.state ?? 'clean';
  const squashPending = repo?.squashPending ?? false;
  const fetchLabel = remotes.length > 1 ? 'Fetch all remotes (with tags)' : 'Fetch (with tags)';
  const locals = useMemo(() => branches.filter((b) => !b.isRemote && !b.isHead), [branches]);
  const otherRepos = useMemo(() => recents.filter((r) => r.path !== path).slice(0, 8), [recents, path]);
  const nextUndo = useMemo(() => [...undoStack].reverse().find((e) => e.repoPath === path), [undoStack, path]);
  const nextRedo = useMemo(() => [...redoStack].reverse().find((e) => e.repoPath === path), [redoStack, path]);

  const paletteInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<PaletteMode>('commands');
  const [search, setSearch] = useState('');
  const [themeIndex, setThemeIndex] = useState(0);
  const originalTheme = useRef<Theme | null>(null);
  const themeCommitted = useRef(false);
  const themeItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState(false);
  const filesRequest = useRef(0);
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [openFilesLoading, setOpenFilesLoading] = useState(false);
  const openFilesRequest = useRef(0);
  const paletteInitialMode = useUi((s) => s.paletteInitialMode);
  const globalActions = useSettings((s) => s.customActions);
  const repoCustomActions = useSettings((s) => s.repoCustomActions);
  const customActions = useMemo(
    () => effectiveActionsFor(globalActions, repoCustomActions, repoActionsKey(repo)),
    [globalActions, repoCustomActions, repo],
  );
  const [detectedAgents, setDetectedAgents] = useState<CliAgentInfo[]>([]);
  const hiddenAgents = useAgents((s) => s.hiddenAgents);
  const builtinAgents = useSettings((s) => s.builtinAgents);
  const repositoryGroups = useSettings((s) => s.repositoryGroups);
  const effectiveQuickCommits = useSettings((s) => s.effectiveQuickCommits);
  const quickCommits = useMemo(
    () =>
      effectiveQuickCommits(path || null)
        .slice()
        .sort((a, b) => b.usageCount - a.usageCount || b.createdAt - a.createdAt),
    [effectiveQuickCommits, path],
  );
  const visibleQuickCommits = useMemo(() => {
    if (mode !== 'quickCommits') return [];
    const q = search.trim().toLowerCase();
    if (!q) return quickCommits;
    return quickCommits.filter((c) => `${c.summary}\n${c.body}`.toLowerCase().includes(q));
  }, [mode, quickCommits, search]);
  const [hookFailure, setHookFailure] = useState<{ output: string; item: ScopedQuickCommit } | null>(null);
  const [fillItem, setFillItem] = useState<ScopedQuickCommit | null>(null);
  const profiles = useSettings((s) => s.profiles);
  const profileId = useRepo((s) => s.profileId);
  const fieldHistory = useSettings((s) => s.quickCommitFieldHistory);

  useEffect(() => {
    if (!paletteOpen) return;
    let live = true;
    void useAgents
      .getState()
      .ensureDetected()
      .then((found) => {
        if (live) setDetectedAgents(found);
      })
      .catch(() => {
        if (live) setDetectedAgents([]);
      });
    return () => {
      live = false;
    };
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    setMode(paletteInitialMode);
    setSearch('');
    if (paletteInitialMode === 'theme') {
      const current = useSettings.getState().theme;
      originalTheme.current = current;
      themeCommitted.current = false;
      setThemeIndex(Math.max(0, THEMES.findIndex((t) => t.id === current)));
    } else {
      originalTheme.current = null;
      themeCommitted.current = false;
    }
  }, [paletteOpen, paletteInitialMode]);

  const handleSearchChange = (value: string) => {
    if (mode === 'commands' && value.startsWith('@')) {
      setMode('openFile');
      setSearch(value.slice(1));
      return;
    }
    setSearch(value);
    if (mode === 'theme') setThemeIndex(0);
  };

  useEffect(() => {
    if (!paletteOpen || !path) {
      setOpenFiles([]);
      return;
    }
    const token = ++openFilesRequest.current;
    setOpenFilesLoading(true);
    void ipc
      .repoWorktreeFiles(path)
      .then((list) => {
        if (openFilesRequest.current !== token) return;
        setOpenFiles(list);
        setOpenFilesLoading(false);
      })
      .catch(() => {
        if (openFilesRequest.current !== token) return;
        setOpenFiles([]);
        setOpenFilesLoading(false);
      });
  }, [paletteOpen, path]);

  const enterFilePicker = (picker: 'fileHistory' | 'blame' | 'openFile') => {
    setMode(picker);
    setSearch('');
    if (picker === 'openFile') return;
    setFiles([]);
    setFilesError(false);
    setFilesLoading(true);
    const token = ++filesRequest.current;
    void ipc
      .repoFiles(path)
      .then((list) => {
        if (filesRequest.current !== token) return;
        setFiles(list);
        setFilesLoading(false);
      })
      .catch((error) => {
        if (filesRequest.current !== token) return;
        setFiles([]);
        setFilesError(true);
        setFilesLoading(false);
        failToast('Listing files', error);
      });
  };

  const openFileLists = useMemo(() => {
    if (mode !== 'openFile') return [];
    const q = search.trim().toLowerCase();
    const matches = q ? openFiles.filter((f) => f.toLowerCase().includes(q)) : openFiles;
    return matches.slice(0, 50);
  }, [mode, openFiles, search]);

  const visibleFiles = useMemo(() => {
    if (mode === 'commands') return [];
    const q = search.trim().toLowerCase();
    const matches = q ? files.filter((f) => f.toLowerCase().includes(q)) : files;
    return matches.slice(0, 50);
  }, [mode, files, search]);

  const visibleBranches = useMemo(() => {
    if (mode !== 'commands') return [];
    const q = search.trim().toLowerCase();
    const matches = q ? locals.filter((b) => b.name.toLowerCase().includes(q)) : locals;
    return matches.slice(0, 100);
  }, [mode, locals, search]);

  const inlineFiles = useMemo(() => {
    if (mode !== 'commands') return [];
    const q = search.trim().toLowerCase();
    if (!q || openFiles.length === 0) return [];
    return openFiles.filter((f) => f.toLowerCase().includes(q)).slice(0, 8);
  }, [mode, openFiles, search]);

  const visibleThemes = useMemo(() => {
    if (mode !== 'theme') return [];
    const q = search.trim().toLowerCase();
    return q ? THEMES.filter((t) => t.label.toLowerCase().includes(q)) : THEMES;
  }, [mode, search]);

  useEffect(() => {
    if (mode !== 'theme') return;
    const option = visibleThemes[themeIndex];
    if (option) applyTheme(option.id);
  }, [mode, visibleThemes, themeIndex]);

  useEffect(() => {
    if (mode !== 'theme') return;
    themeItemRefs.current[themeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [mode, themeIndex]);

  const moveTheme = (delta: number) => {
    setThemeIndex((current) => {
      const count = visibleThemes.length;
      if (count === 0) return current;
      return (current + delta + count) % count;
    });
  };

  const openChosenFile = (file: string) => {
    close();
    revealInRepo(() => useUi.getState().openEditor(file));
  };

  const close = () => setPaletteOpen(false);

  const revealInRepo = (apply: () => void) => {
    if (!inAgentsView) {
      apply();
      return;
    }
    navigate('/repo');
    window.setTimeout(apply, 0);
  };

  const openRepoDialog = (dialog: DialogKind, context: DialogContext = null) => {
    close();
    revealInRepo(() => useUi.getState().openDialog(dialog, context));
  };

  const summonAgent = (launch: {
    name: string;
    program: string;
    args?: string[];
    commandId?: string;
    color?: string;
    icon?: string;
    avatar?: WizardAvatar;
  }) => {
    const path = repo?.path ?? useAgents.getState().launchPath;
    if (!path) return;
    close();
    useAgents.getState().focusOrOpenAgent(path, launch);
    navigateToAgents();
  };

  const restorePreviewTheme = () => {
    if (originalTheme.current && !themeCommitted.current) applyTheme(originalTheme.current);
    originalTheme.current = null;
    themeCommitted.current = false;
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) restorePreviewTheme();
    setPaletteOpen(next);
  };

  const enterThemePicker = () => {
    const current = useSettings.getState().theme;
    originalTheme.current = current;
    themeCommitted.current = false;
    setThemeIndex(Math.max(0, THEMES.findIndex((t) => t.id === current)));
    setMode('theme');
    setSearch('');
    requestAnimationFrame(() => paletteInputRef.current?.focus());
  };

  const chooseTheme = (id: Theme) => {
    themeCommitted.current = true;
    originalTheme.current = null;
    setTheme(id);
    close();
  };

  const run = (label: string, op: () => Promise<unknown>) => {
    close();
    void (async () => {
      try {
        const result = (await op()) as { status?: string; message?: string } | undefined;
        if (label === 'Fetch' || label.startsWith('Pull')) useRepo.getState().markFetched();
        toastOutcome(result, `${label} done`);
        await onRefresh();
      } catch (error) {
        failToast(`${label}`, error);
      }
    })();
  };

  const runHistory = (direction: 'undo' | 'redo') => {
    close();
    const fn = direction === 'undo' ? useUndo.getState().undo : useUndo.getState().redo;
    void fn(path).then((ok) => {
      if (ok) void onRefresh();
    });
  };

  const failQuickCommit = (item: ScopedQuickCommit, error: unknown) => {
    if ((error as { code?: string } | null)?.code === 'hook_failed') {
      setHookFailure({ output: errorMessage(error), item });
    } else {
      failToast('Quick commit', error);
    }
  };

  const runQuickCommit = (item: ScopedQuickCommit) => {
    if (hasQuickCommitFields(item.summary, item.body)) {
      close();
      setFillItem(item);
      return;
    }
    close();
    void (async () => {
      try {
        await applyQuickCommit(path, item, onRefresh);
      } catch (error) {
        failQuickCommit(item, error);
      }
    })();
  };

  const fillInitialValues = useMemo(() => {
    if (!fillItem) return {};
    const branch =
      branches.find((entry) => entry.isHead && !entry.isRemote)?.name ??
      repo?.headBranch ??
      '';
    const author =
      profiles.find((entry) => entry.id === profileId)?.name ?? profiles[0]?.name ?? '';
    const builtins: Record<string, string> = {
      branch,
      author,
      date: new Date().toISOString().slice(0, 10),
    };
    const initial: Record<string, string> = {};
    for (const text of [fillItem.summary, fillItem.body]) {
      const matches = text.matchAll(/\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g);
      for (const match of matches) {
        const field = match[1].toLowerCase();
        if (field in initial) continue;
        initial[field] = fieldHistory[field]?.[0] ?? builtins[field] ?? '';
      }
    }
    return initial;
  }, [fillItem, branches, repo?.headBranch, profiles, profileId, fieldHistory]);

  const submitFill = (values: Record<string, string>) => {
    const target = fillItem;
    setFillItem(null);
    if (!target || !path) return;
    const filled = fillQuickCommit(target.summary, target.body, values);
    const filledItem: ScopedQuickCommit = {
      ...target,
      summary: filled.summary,
      body: filled.body,
    };
    void (async () => {
      try {
        await applyQuickCommit(path, filledItem, onRefresh);
        useSettings.getState().recordQuickCommitFieldValues(values);
      } catch (error) {
        failQuickCommit(filledItem, error);
      }
    })();
  };

  const retryQuickCommit = (skipHooks: boolean) => {
    const item = hookFailure?.item;
    setHookFailure(null);
    if (!item || !path) return;
    void (async () => {
      try {
        if (skipHooks) {
          await ensureRepoProfile(path);
          await ipc.stageAll(path);
          const text = joinCommitMessage(item.summary.trim(), item.body.trim());
          const firstLine = item.summary.trim().slice(0, 50);
          await useUndo.getState().tracked({
            path,
            kind: 'commit',
            label: `Quick commit "${firstLine}"`,
            action: () => commitWithLfsGuard(path, text, false),
          });
          toast.success('Committed with quick commit');
          useSettings.getState().bumpQuickCommitUsage(item.id, item.scope === 'repo' ? path : null);
          useAiWork.getState().setReview(path, null);
          void useRepo.getState().refreshLfs();
          await onRefresh();
        } else {
          await applyQuickCommit(path, item, onRefresh);
        }
      } catch (error) {
        failQuickCommit(item, error);
      }
    })();
  };

  const openRepository = () => {
    close();
    void (async () => {
      const dir = await pickDirectory('Open a Git repository');
      if (!dir || dir === path) return;
      await open(dir);
    })().catch((error) =>
      toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`),
    );
  };

  const continueRebase = () => {
    close();
    void (async () => {
      try {
        const outcome = await continueInteractiveRebase(path);
        toastOutcome(outcome, 'Rebase continued');
      } catch (error) {
        failToast('Continue', error);
      }
      await onRefresh();
    })();
  };

  const continuePick = () => {
    close();
    void (async () => {
      try {
        const outcome = await continueCherryPick(path);
        toastOutcome(outcome, 'Cherry-pick continued');
      } catch (error) {
        failToast('Continue', error);
      }
      await onRefresh();
    })();
  };

  const abortRebase = () => {
    close();
    void (async () => {
      const ok = await confirmDialog({
        title: 'Abort rebase?',
        description:
          'This rewinds the branch to where it was before the rebase started. Commits made during the rebase are discarded.',
        confirmLabel: 'Abort rebase',
        destructive: true,
      });
      if (!ok) return;
      try {
        await ipc.rebaseAbort(path);
        toast.success('Rebase aborted');
      } catch (error) {
        failToast('Abort', error);
      }
      await onRefresh();
    })();
  };

  const abortMerge = () => {
    close();
    void abortMergeFlow(path);
  };

  const clearState = () => {
    close();
    void (async () => {
      const ok = await confirmDialog({
        title: `Clear ${repoState} state?`,
        description:
          `Git still marks this repository as mid-${repoState}. Clearing removes that marker and keeps every file and commit exactly as it is now. Use this when the ${repoState} is already finished.`,
        confirmLabel: 'Clear state',
      });
      if (!ok) return;
      try {
        await ipc.stateCleanup(path);
        toast.success('State cleared');
      } catch (error) {
        failToast('Clear', error);
      }
      await onRefresh();
    })();
  };

  return (
    <>
    <Command.Dialog
      open={paletteOpen}
      onOpenChange={handleOpenChange}
      label="Command palette"
      shouldFilter={mode === 'commands'}
      className="fixed left-1/2 top-[min(6rem,10%)] z-50 flex max-h-[80%] w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-primary/25 bg-surface-overlay/70 shadow-soft animate-slide-up"
    >
      <div aria-hidden="true" className="h-0.5 shrink-0 bg-gradient-to-r from-primary/70 via-primary/25 to-transparent" />
      <Command.Input
        ref={paletteInputRef}
        value={search}
        onValueChange={handleSearchChange}
        placeholder={
          mode === 'fileHistory'
            ? 'Search a file to see who changed it…'
            : mode === 'blame'
              ? 'Search a file to blame…'
              : mode === 'openFile'
                ? 'Search files to open…'
                : mode === 'theme'
                  ? 'Search themes…'
                  : mode === 'quickCommits'
                    ? 'Search quick commits…'
                    : 'Type a command, branch name, or @ for files…'
        }
        onKeyDown={(e) => {
          if (mode === 'quickCommits' && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setMode('commands');
            setSearch('');
            return;
          }
          if (mode === 'theme') {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              moveTheme(1);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              moveTheme(-1);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              const option = visibleThemes[themeIndex];
              if (option) chooseTheme(option.id);
              return;
            }
          }
          if (mode !== 'commands' && e.key === 'Backspace' && search === '') {
            e.preventDefault();
            if (mode === 'theme') restorePreviewTheme();
            setMode('commands');
          }
        }}
        className="h-11 w-full shrink-0 border-b border-border-subtle bg-transparent px-4 text-sm text-foreground outline-none placeholder:text-faint"
      />
      <Command.List className="min-h-0 max-h-80 overflow-y-auto p-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-faint">
        {mode !== 'quickCommits' && !(mode !== 'commands' && (filesLoading || filesError)) && (
          <Command.Empty className="py-8 text-center text-sm text-faint">No results.</Command.Empty>
        )}

        {mode === 'quickCommits' && quickCommits.length === 0 && (
          <div className="py-8 text-center text-sm text-faint">
            No quick commits yet — save one from the commit panel.
          </div>
        )}
        {mode === 'quickCommits' && quickCommits.length > 0 && visibleQuickCommits.length === 0 && (
          <div className="py-8 text-center text-sm text-faint">No quick commits match.</div>
        )}
        {mode === 'quickCommits' && visibleQuickCommits.length > 0 && (
          <Command.Group heading="Quick commits">
            {visibleQuickCommits.map((item) => (
              <Command.Item
                key={`${item.scope}:${item.id}`}
                value={`${item.summary} ${item.body}`}
                onSelect={() => runQuickCommit(item)}
                className="flex cursor-default select-none items-center gap-2.5 rounded-md px-2 py-2 text-sm text-foreground data-[selected=true]:bg-primary/10 data-[selected=true]:shadow-[inset_2px_0_0_hsl(var(--primary))] [&_svg]:size-4"
              >
                <span className="flex shrink-0 items-center text-muted">
                  <Zap />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{item.summary}</span>
                  {item.body.trim() && (
                    <span className="truncate text-xs text-faint">{item.body.trim().split('\n')[0]}</span>
                  )}
                </span>
                <Badge tone={item.scope === 'repo' ? 'primary' : 'neutral'}>
                  {item.scope === 'repo' ? 'Repo' : 'Global'}
                </Badge>
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {mode === 'openFile' && openFilesLoading && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-faint">
            <Spinner /> Loading files…
          </div>
        )}
        {mode === 'openFile' && !openFilesLoading && (
          <Command.Group heading="Open file">
            {openFileLists.map((file) => (
              <PaletteItem
                key={file}
                icon={<FileIcon path={file} className="size-4" />}
                label={<FileLabel path={file} />}
                onSelect={() => openChosenFile(file)}
              />
            ))}
          </Command.Group>
        )}

        {mode === 'theme' && (
          <Command.Group heading="Theme">
            {visibleThemes.map((themeOption, index) => (
              <ThemePaletteItem
                key={themeOption.id}
                option={themeOption}
                highlighted={index === themeIndex}
                itemRef={(el) => {
                  themeItemRefs.current[index] = el;
                }}
                onHover={() => setThemeIndex(index)}
                onSelect={() => chooseTheme(themeOption.id)}
              />
            ))}
          </Command.Group>
        )}

        {(mode === 'fileHistory' || mode === 'blame') && filesLoading && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-faint">
            <Spinner /> Loading files…
          </div>
        )}
        {(mode === 'fileHistory' || mode === 'blame') && !filesLoading && filesError && (
          <div className="py-8 text-center text-sm text-faint">Could not list files.</div>
        )}
        {(mode === 'fileHistory' || mode === 'blame') && !filesLoading && !filesError && (
          <Command.Group heading={mode === 'blame' ? 'Blame' : 'File history'}>
            {visibleFiles.map((file) => (
              <PaletteItem
                key={file}
                icon={mode === 'blame' ? <UserRoundSearch /> : <FileClock />}
                label={<FileLabel path={file} />}
                onSelect={() => {
                  close();
                  revealInRepo(() => {
                    if (mode === 'blame') useUi.getState().openBlame(file);
                    else useUi.getState().openFileHistory(file);
                  });
                }}
              />
            ))}
          </Command.Group>
        )}

        {mode === 'commands' && (
        <>
        <Command.Group heading="Actions">
          <PaletteItem
            icon={<FileSearch />}
            label="Open file…"
            keys={['Ctrl', '⇧', 'P']}
            onSelect={() => enterFilePicker('openFile')}
          />
          <PaletteItem icon={<History />} label="File history…" onSelect={() => enterFilePicker('fileHistory')} />
          <PaletteItem icon={<UserRoundSearch />} label="Blame…" onSelect={() => enterFilePicker('blame')} />
          <PaletteItem icon={<ArrowDownToLine />} label={<ShortcutLabel text="Pull" shortcutKey="l" />} bareShortcut="L" onSelect={() => {
            close();
            void pullDefault(onRefresh);
          }} />
          <PaletteItem
            icon={<Plus />}
            label="Stage all changes"
            keys={formatCombo('ctrl+a')}
            onSelect={() => {
              close();
              void stageAllChanges();
            }}
          />
          <PaletteItem
            icon={<Trash2 />}
            label={<ShortcutLabel text="Discard unstaged changes" shortcutKey="d" />}
            bareShortcut="D"
            onSelect={() => {
              close();
              void requestDiscardAllUnstaged();
            }}
          />
          <PaletteItem
            icon={<Pencil />}
            label={<ShortcutLabel text="Commit message" shortcutKey="c" />}
            bareShortcut="C"
            onSelect={() => {
              close();
              revealInRepo(() => toggleCommitFocus());
            }}
          />
          <PaletteItem
            icon={<Layers />}
            label={<ShortcutLabel text="Atomic commits" shortcutKey="x" />}
            bareShortcut="X"
            onSelect={() => {
              close();
              revealInRepo(() => atomicCommitShortcut.current?.());
            }}
          />
          <PaletteItem
            icon={<Undo2 />}
            label={<ShortcutLabel text="Toggle amend" shortcutKey="e" />}
            bareShortcut="E"
            onSelect={() => {
              close();
              toggleAmend();
            }}
          />
          <PaletteItem
            icon={<Zap />}
            label={<ShortcutLabel text="Yolo amend" shortcutKey="y" />}
            bareShortcut="Y"
            onSelect={() => {
              close();
              void yoloAmend(onRefresh);
            }}
          />
          <PaletteItem
            icon={<Zap />}
            label="Quick commits…"
            keys={formatCombo('alt+p')}
            onSelect={() => {
              setMode('quickCommits');
              setSearch('');
            }}
          />
          <PaletteItem
            icon={<ArrowDownToLine />}
            label="Pull with rebase"
            onSelect={() => {
              close();
              void pullWithPreview(onRefresh, 'rebase');
            }}
          />
          <PaletteItem
            icon={<ArrowUpFromLine />}
            label="Push"
            keys={formatCombo('ctrl+p')}
            onSelect={() => {
              close();
              void pushDefault(onRefresh);
            }}
          />
          <PaletteItem
            icon={<RotateCcw />}
            label={<ShortcutLabel text="Reset branch…" shortcutKey="r" />}
            bareShortcut="R"
            onSelect={() => {
              close();
              revealInRepo(() => requestResetArm());
            }}
          />
          <PaletteItem
            icon={<Bot />}
            label="Review working changes with agent…"
            onSelect={() => {
              close();
              openReviewStart({ kind: 'working', label: 'Working changes' });
            }}
          />
          <PaletteItem
            icon={<GitPullRequest />}
            label="Review branch with agent…"
            onSelect={() => {
              close();
              openReviewStart({ kind: 'branch', label: 'Branch changes' });
            }}
          />
          <PaletteItem
            icon={<BarChart3 />}
            label="Open stats"
            onSelect={() => {
              close();
              navigate('/stats');
            }}
          />
          {repo && (
            <PaletteItem
              icon={<Clapperboard />}
              label="Replay history"
              onSelect={() => {
                close();
                useReplay.getState().setOpen(true);
                navigate('/stats');
              }}
            />
          )}
          <PaletteItem
            icon={<History />}
            label="Open Time Machine (reflog)"
            onSelect={() => {
              close();
              revealInRepo(() => useReflog.getState().openDialog());
            }}
          />
          <PaletteItem
            icon={<FileDiff />}
            label="Apply patch…"
            onSelect={() => {
              close();
              revealInRepo(() => usePatch.getState().openDialog());
            }}
          />
          <PaletteItem
            icon={<ClipboardPaste />}
            label="Apply patch from clipboard…"
            onSelect={() => {
              close();
              void navigator.clipboard
                .readText()
                .catch(() => '')
                .then((text) => revealInRepo(() => usePatch.getState().openDialog(text)));
            }}
          />
          <PaletteItem
            icon={<GitMerge />}
            label={<ShortcutLabel text="Merge branch into current…" shortcutKey="m" />}
            bareShortcut="M"
            onSelect={() => {
              close();
              revealInRepo(() => requestMergePicker('intoCurrent'));
            }}
          />
          <PaletteItem
            icon={<GitMerge />}
            label={<ShortcutLabel text="Merge current into branch…" shortcutKey="i" />}
            bareShortcut="I"
            onSelect={() => {
              close();
              revealInRepo(() => requestMergePicker('intoTarget'));
            }}
          />
          {(() => {
            const headUpstream = branches.find((b) => !b.isRemote && b.isHead)?.upstream ?? null;
            const pickedRemote = pickForgeRemote(remotes, headUpstream);
            const prUrl = currentPullRequestUrl(repo, pickedRemote?.url);
            const webUrl = pickedRemote ? remoteWebUrl(pickedRemote.url) : null;
            const forgeCurrent = forgeRepoPath !== null && forgeRepoPath === repo?.path;
            const inApp = forgeCurrent && forgeKind !== null && forgeAccount;
            return (
              <>
                {webUrl && (
                  <PaletteItem
                    icon={<Globe />}
                    label={remotes.length > 1 ? `Open ${pickedRemote?.name} in browser` : 'Open repository in browser'}
                    onSelect={() => {
                      close();
                      void openExternal(webUrl);
                    }}
                  />
                )}
                {prUrl && (
                  <PaletteItem
                    icon={<GitPullRequest />}
                    label={`Create ${forgeNoun(forgeCurrent ? forgeKind : null)}`}
                    onSelect={() => {
                      if (inApp) {
                        openRepoDialog('createPullRequest');
                        return;
                      }
                      close();
                      void openExternal(prUrl);
                    }}
                  />
                )}
              </>
            );
          })()}
          <PaletteItem
            icon={<RefreshCw />}
            bareShortcut="F"
            label={<ShortcutLabel text={fetchLabel} shortcutKey="f" />}
            onSelect={() => {
              close();
              void fetchAllRemotes(onRefresh);
            }}
          />
          <PaletteItem
            icon={<GitBranchPlus />}
            label={<ShortcutLabel text="Create branch…" shortcutKey="b" />}
            bareShortcut="B"
            onSelect={() => openRepoDialog('createBranch')}
          />
          <PaletteItem
            icon={<FolderTree />}
            label={<ShortcutLabel text="New worktree…" shortcutKey="w" />}
            bareShortcut="W"
            onSelect={() => openRepoDialog('createWorktree')}
          />
          <PaletteItem
            icon={<FolderTree />}
            label="Manage worktrees…"
            shortcut="W"
            onSelect={() => openRepoDialog('manageWorktrees')}
          />
          <PaletteItem
            icon={<FolderTree />}
            label="Worktree settings…"
            onSelect={() => {
              close();
              openDialog('settings', { section: 'worktrees' });
            }}
          />
          <PaletteItem
            icon={<TagIcon />}
            label={<ShortcutLabel text="Create tag…" shortcutKey="t" />}
            bareShortcut="T"
            onSelect={() => openRepoDialog('createTag')}
          />
          <PaletteItem
            icon={<Home />}
            label={<ShortcutLabel text="Home" shortcutKey="h" />}
            bareShortcut="H"
            onSelect={() => {
              close();
              navigate('/welcome');
            }}
          />
          <PaletteItem
            icon={<Archive />}
            label="Stash changes…"
            onSelect={() => openRepoDialog('createStash')}
          />
          <BisectPaletteItems path={path} onDone={() => void onRefresh()} />
          {stashes.length > 0 && (
            <PaletteItem
              icon={<ArchiveRestore />}
              label={`Pop latest stash: ${stashes[0].message}`}
              onSelect={() => run('Pop stash', () => ipc.stashPop(path, 0))}
            />
          )}
          {nextUndo && (
            <PaletteItem icon={<Undo2 />} label={`Undo: ${nextUndo.label}`} shortcut="Z" onSelect={() => runHistory('undo')} />
          )}
          {nextRedo && (
            <PaletteItem icon={<Redo2 />} label={`Redo: ${nextRedo.label}`} onSelect={() => runHistory('redo')} />
          )}
          <PaletteItem
            icon={<RefreshCw />}
            label="Refresh"
            onSelect={() => {
              close();
              void onRefresh();
            }}
          />
        </Command.Group>

        {inlineFiles.length > 0 && (
          <Command.Group heading="Files">
            {inlineFiles.map((file) => (
              <PaletteItem
                key={file}
                icon={<FileIcon path={file} className="size-4" />}
                label={<FileLabel path={file} />}
                onSelect={() => openChosenFile(file)}
              />
            ))}
          </Command.Group>
        )}

        <Command.Group heading="Agents">
          <PaletteItem
            icon={<SquareTerminal />}
            label="New tab page…"
            keys={formatCombo('ctrl+t')}
            onSelect={() => {
              close();
              navigateToAgents();
              useAgents.getState().openNewTabPage();
            }}
          />
          <PaletteItem
            icon={<SquareTerminal />}
            label="New terminal tab…"
            keys={formatCombo('ctrl+`')}
            onSelect={() => {
              close();
              openAgentsShell(targetPath);
            }}
          />
          <PaletteItem
            icon={<Bot />}
            label="Add agent…"
            keys={formatCombo('alt+t')}
            onSelect={() => {
              close();
              openDialog('addAgent');
            }}
          />
          <PaletteItem
            icon={<Swords />}
            label="Plan with the orchestrator…"
            keys={formatCombo('alt+o')}
            onSelect={() => {
              close();
              openDialog('orchestrator');
            }}
          />
          {detectedAgents.filter((agent) => !hiddenAgents.includes(agent.id)).map((agent) => {
            const style = resolveAgentStyle(agent.id, builtinAgents[agent.id]);
            const shortcut = builtinAgents[agent.id]?.shortcut;
            return (
              <PaletteItem
                key={`detected:${agent.id}`}
                icon={
                  <AgentIcon
                    color={style.color}
                    icon={style.icon}
                    avatar={style.avatar}
                    commandId={`detected:${agent.id}`}
                    className="size-5 rounded text-[12px]"
                  />
                }
                label={agent.label}
                keys={shortcut ? formatCombo(shortcut) : undefined}
                onSelect={() =>
                  summonAgent({
                    name: agent.label,
                    program: agent.path,
                    args: [],
                    commandId: `detected:${agent.id}`,
                    color: style.color,
                    icon: style.icon,
                    avatar: style.avatar,
                  })
                }
              />
            );
          })}
        </Command.Group>

        {customActions.length > 0 && (
          <Command.Group heading="Commands">
            {customActions.map((action) => (
              <PaletteItem
                key={`action:${action.id}`}
                icon={<Zap />}
                label={action.label}
                keys={action.shortcut ? formatCombo(action.shortcut) : undefined}
                onSelect={() => {
                  close();
                  void runCustomAction(action);
                }}
              />
            ))}
          </Command.Group>
        )}

        {(repoState !== 'clean' || squashPending) && (
          <Command.Group heading="Repository state">
            {repoState === 'rebase' && (
              <>
                <PaletteItem icon={<Redo2 />} label="Continue rebase" onSelect={continueRebase} />
                <PaletteItem icon={<Undo2 />} label="Abort rebase" onSelect={abortRebase} />
              </>
            )}
            {(repoState === 'merge' || squashPending) && (
              <PaletteItem
                icon={<Undo2 />}
                label={squashPending ? 'Abort squash merge' : 'Abort merge'}
                onSelect={abortMerge}
              />
            )}
            {repoState === 'cherrypick' && (
              <>
                <PaletteItem icon={<Redo2 />} label="Continue cherry-pick" onSelect={continuePick} />
                <PaletteItem icon={<Undo2 />} label="Abort cherry-pick" onSelect={abortMerge} />
              </>
            )}
            <PaletteItem icon={<Check />} label="Clear repository state" onSelect={clearState} />
          </Command.Group>
        )}

        <Command.Group heading="Repository">
          <PaletteItem icon={<FolderOpen />} label="Open repository…" onSelect={openRepository} />
          <PaletteItem
            icon={<GitBranchPlus />}
            label="Clone repository…"
            onSelect={() => openRepoDialog('clone')}
          />
          <PaletteItem
            icon={<Home />}
            label="Back to repositories"
            onSelect={() => {
              close();
              navigate('/welcome');
            }}
          />
        </Command.Group>

        {repositoryGroups.length > 0 && (
          <Command.Group heading="Repository groups">
            {repositoryGroups.flatMap((group) => [
              <PaletteItem
                key={`${group.id}-open`}
                icon={<Layers />}
                label={`Open all · ${group.name}`}
                onSelect={() => {
                  close();
                  void openAllReposInGroup(group.id);
                }}
              />,
              <PaletteItem
                key={`${group.id}-close`}
                icon={<X />}
                label={`Close all · ${group.name}`}
                onSelect={() => {
                  close();
                  void closeAllReposInGroup(group.id);
                }}
              />,
            ])}
          </Command.Group>
        )}

        {worktrees.some((w) => !w.isCurrent && !w.isMissing) && (
          <Command.Group heading="Switch worktree">
            {worktrees
              .filter((w) => !w.isCurrent && !w.isMissing)
              .map((w) => (
                <PaletteItem
                  key={w.path}
                  icon={<FolderTree />}
                  label={`${w.name}${w.branch ? ` · ${w.branch}` : ''}`}
                  onSelect={() => {
                    close();
                    void open(w.path).catch((error) =>
                      toast.error(`Could not open worktree: ${(error as { message?: string }).message ?? error}`),
                    );
                  }}
                />
              ))}
          </Command.Group>
        )}

        {worktrees.some((w) => !w.isMissing) && (
          <Command.Group heading="Worktree actions">
            {worktrees
              .filter((w) => !w.isMissing)
              .flatMap((w) => [
                <PaletteItem
                  key={`graph:${w.path}`}
                  icon={<GitGraph />}
                  label={`Open graph · ${w.name}`}
                  onSelect={() => {
                    close();
                    openPathGraph(w.path);
                  }}
                />,
                <PaletteItem
                  key={`term:${w.path}`}
                  icon={<SquareTerminal />}
                  label={`Terminal in ${w.name}`}
                  onSelect={() => {
                    close();
                    openPathTerminal(w.path);
                  }}
                />,
              ])}
          </Command.Group>
        )}

        {otherRepos.length > 0 && (
          <Command.Group heading="Switch repository">
            {otherRepos.map((recent) => (
              <PaletteItem
                key={recent.path}
                icon={<FolderGit2 />}
                label={recent.name}
                onSelect={() => {
                  close();
                  void open(recent.path).catch((error) =>
                    toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`),
                  );
                }}
              />
            ))}
          </Command.Group>
        )}

        <Command.Group heading="Checkout branch">
          {visibleBranches.map((branch) => (
            <PaletteItem
              key={branch.name}
              icon={<Check />}
              label={branch.name}
              onSelect={() =>
                run(`Checkout ${branch.name}`, () =>
                  useUndo.getState().tracked({
                    path,
                    kind: 'checkout',
                    label: `Checkout ${branch.name}`,
                    action: () => ipc.checkout(path, branch.name),
                  }),
                )
              }
            />
          ))}
        </Command.Group>

        <Command.Group heading="View">
          <PaletteItem
            icon={<SquareTerminal />}
            label="Toggle terminal"
            shortcut="`"
            onSelect={() => {
              close();
              toggleTerminal();
            }}
          />
          <PaletteItem
            icon={<PanelLeft />}
            label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            shortcut="B"
            onSelect={() => {
              close();
              toggleSidebar();
            }}
          />
          <PaletteItem
            icon={<ChevronsDownUp />}
            label="Collapse sidebar sections"
            onSelect={() => {
              close();
              useUi.getState().collapseSidebarSections(SIDEBAR_SECTIONS);
            }}
          />
          <PaletteItem
            icon={<RotateCcw />}
            label="Reset sidebar elements"
            onSelect={() => {
              close();
              useUi.getState().resetSidebarElements();
            }}
          />
          {(Object.keys(DEFAULT_SIDEBAR_ELEMENTS) as (keyof SidebarElementsVisibility)[]).map((key) => (
            <PaletteItem
              key={key}
              icon={sidebarElements[key] ? <EyeOff /> : <Eye />}
              label={`${sidebarElements[key] ? 'Hide' : 'Show'} ${SIDEBAR_ELEMENT_LABELS[key]} in sidebar`}
              onSelect={() => {
                close();
                useUi.getState().toggleSidebarElement(key);
              }}
            />
          ))}
          <PaletteItem
            icon={<ZoomIn />}
            label="Zoom in"
            shortcut="+"
            onSelect={() => {
              close();
              zoomIn();
            }}
          />
          <PaletteItem
            icon={<ZoomOut />}
            label="Zoom out"
            shortcut="-"
            onSelect={() => {
              close();
              zoomOut();
            }}
          />
          <PaletteItem
            icon={themeBase(theme) === 'dark' ? <Sun /> : <Moon />}
            label={themeBase(theme) === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onSelect={() => {
              close();
              setTheme(themeBase(theme) === 'dark' ? 'dark-magic-light' : 'dark-magic');
            }}
          />
          <PaletteItem
            icon={<Palette />}
            label="Switch theme…"
            onSelect={enterThemePicker}
          />
          <PaletteItem
            icon={<RotateCcw />}
            label="Reopen last closed tab"
            keys={['Ctrl', '⇧', 'T']}
            onSelect={() => {
              close();
              void reopenLastClosedTab(location.pathname);
            }}
          />
          <PaletteItem
            icon={<Settings />}
            label="Settings"
            shortcut=","
            onSelect={() => {
              close();
              openDialog('settings');
            }}
          />
          <PaletteItem
            icon={<ClipboardCopy />}
            label="Copy diagnostics"
            onSelect={() => {
              close();
              void copyDiagnostics();
            }}
          />
          <PaletteItem
            icon={<SquareTerminal />}
            label="Install command line tool"
            onSelect={() => {
              close();
              void installCliTool().catch((error) =>
                toast.error(
                  `Could not install: ${(error as { message?: string }).message ?? error}`,
                ),
              );
            }}
          />
          {repo && editor && (
            <PaletteItem
              icon={<Code />}
              label={`Open repository in ${editor.label}`}
              onSelect={() => {
                close();
                void openInEditor(editor.id, repo.path);
              }}
            />
          )}
          <PaletteItem
            icon={<Download />}
            label="Check for updates"
            onSelect={() => {
              close();
              void import('@/features/updater/check').then(({ checkForUpdates }) =>
                checkForUpdates({ silent: false }),
              );
            }}
          />
          <PaletteItem
            icon={<X />}
            label="Quit gitmoire"
            shortcut="Q"
            onSelect={() => {
              close();
              void quitApp();
            }}
          />
        </Command.Group>
        </>
        )}
      </Command.List>
    </Command.Dialog>
    <HookFailedDialog
      open={hookFailure !== null}
      output={hookFailure?.output ?? ''}
      onRetry={() => retryQuickCommit(false)}
      onSkip={() => retryQuickCommit(true)}
      onClose={() => setHookFailure(null)}
    />
    {fillItem && (
      <QuickCommitFillDialog
        item={fillItem}
        initialValues={fillInitialValues}
        history={fieldHistory}
        onClose={() => setFillItem(null)}
        onSubmit={submitFill}
      />
    )}
    </>
  );
}

function BisectPaletteItems({ path, onDone }: { path: string; onDone: () => void }) {
  const bisect = useBisect((s) => s.bisect);
  const pendingBad = useBisect((s) => s.pendingBad);
  const selectedOid = useGraph((s) => s.selectedOid);
  const headOid = useRepo((s) => s.repo?.headOid ?? null);
  if (!path) return null;
  const close = () => useUi.getState().setPaletteOpen(false);
  const start = () => {
    const state = useBisect.getState();
    const bad = state.pendingBad ?? headOid;
    const good = selectedOid;
    if (!bad) {
      toast.info('No commits to bisect yet');
      return;
    }
    if (!good || good === bad) {
      toast.info('Select a known-good commit on the graph first, then start the bisect');
      return;
    }
    close();
    void (async () => {
      try {
        await state.start(path, bad, good);
        toast.success('Bisect started');
      } catch (error) {
        failToast('Start bisect', error);
      }
      onDone();
    })();
  };
  const mark = (action: 'good' | 'bad' | 'skip') => {
    close();
    void (async () => {
      try {
        await useBisect.getState().mark(path, action);
        toast.success(action === 'skip' ? 'Commit skipped' : `Marked as ${action}`);
      } catch (error) {
        failToast(`Mark ${action}`, error);
      }
      onDone();
    })();
  };
  const reset = () => {
    close();
    void (async () => {
      try {
        await useBisect.getState().reset(path);
        toast.success('Bisect reset');
      } catch (error) {
        failToast('Reset bisect', error);
      }
      onDone();
    })();
  };
  if (!bisect?.active && !pendingBad) {
    return <PaletteItem icon={<Crosshair />} label="Start bisect…" onSelect={start} />;
  }
  return (
    <>
      {!bisect?.active && pendingBad ? (
        <PaletteItem icon={<Crosshair />} label="Start bisect…" onSelect={start} />
      ) : (
        <>
          <PaletteItem icon={<Check />} label="Bisect: mark current commit good" onSelect={() => mark('good')} />
          <PaletteItem icon={<X />} label="Bisect: mark current commit bad" onSelect={() => mark('bad')} />
          <PaletteItem icon={<ChevronsDownUp />} label="Bisect: skip current commit" onSelect={() => mark('skip')} />
        </>
      )}
      <PaletteItem icon={<RotateCcw />} label="Bisect: reset" onSelect={reset} />
    </>
  );
}

function FileLabel({ path }: { path: string }) {
  const dir = dirname(path);
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
      <span className="max-w-full shrink-0 truncate font-medium">{basename(path)}</span>
      {dir && <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{dir}</span>}
    </span>
  );
}

function PaletteItem({
  icon,
  label,
  shortcut,
  bareShortcut,
  keys,
  onSelect,
}: {
  icon: React.ReactNode;
  label: React.ReactNode;
  shortcut?: string;
  bareShortcut?: string;
  keys?: string[];
  onSelect: () => void;
}) {
  return (
    <Command.Item
      onSelect={onSelect}
      className="flex cursor-default select-none items-center gap-2.5 rounded-md px-2 py-2 text-sm text-foreground data-[selected=true]:bg-primary/10 data-[selected=true]:shadow-[inset_2px_0_0_hsl(var(--primary))] [&_svg]:size-4"
    >
      <span className="flex shrink-0 items-center text-muted">{icon}</span>
      <span className="flex min-w-0 flex-1">{label}</span>
      {bareShortcut && (
        <span className="flex items-center gap-0.5">
          <Kbd>{bareShortcut}</Kbd>
        </span>
      )}
      {shortcut && (
        <span className="flex items-center gap-0.5">
          <Kbd>{modKey()}</Kbd>
          <Kbd>{shortcut}</Kbd>
        </span>
      )}
      {keys && (
        <span className="flex items-center gap-0.5">
          {keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </span>
      )}
    </Command.Item>
  );
}

function ThemePaletteItem({
  option,
  highlighted,
  itemRef,
  onHover,
  onSelect,
}: {
  option: ThemeMeta;
  highlighted: boolean;
  itemRef: (el: HTMLDivElement | null) => void;
  onHover: () => void;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      ref={itemRef}
      value={option.id}
      keywords={[option.label]}
      onMouseEnter={onHover}
      onSelect={onSelect}
      className={`flex cursor-default select-none items-center gap-2.5 rounded-md px-2 py-2 text-sm text-foreground ${
        highlighted ? 'bg-primary/10 shadow-[inset_2px_0_0_hsl(var(--primary))]' : ''
      }`}
    >
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border border-border-subtle"
        style={{ backgroundColor: option.swatch.bg }}
      >
        <span className="flex items-center gap-0.5">
          {option.swatch.dots.map((dot) => (
            <span key={dot} className="size-1 rounded-full" style={{ backgroundColor: dot }} />
          ))}
        </span>
        <span
          className="h-0.5 w-3 rounded-full opacity-60"
          style={{ backgroundColor: option.swatch.fg }}
        />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate">{option.label}</span>
        {option.base === 'dark' ? (
          <Moon className="size-3 shrink-0 text-faint" />
        ) : (
          <Sun className="size-3 shrink-0 text-faint" />
        )}
      </span>
      {highlighted && <Check className="size-4 shrink-0 text-primary" />}
    </Command.Item>
  );
}
