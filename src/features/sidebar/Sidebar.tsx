import { failToast, EMPTY } from '@/shared/copy';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  FileDiff,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Boxes,
  Check,
  ChevronRight,
  ChevronsDownUp,
  Cloud,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  FastForward,
  GitMerge,
  Globe,
  GitPullRequest,
  CircleDot,
  Home,
  ListChecks,
  ListRestart,
  Lock,
  Maximize2,
  MoreHorizontal,
  GitBranchPlus,
  Pencil,
  Play,
  Plus,
  SquareTerminal,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Swords,
  Tag as TagIcon,
  Trash2,
  Undo2,
  X,
  GitCompareArrows,
} from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Hint,
  Input,
  Logo,
  cn,
} from '@darkmagicstudios/design-system';
import { BranchCleanupDialog, type CleanupScope } from './BranchCleanupDialog';
import { SidebarSection, SidebarEmpty, sectionDropPlacement, type SidebarDropPlacement } from '@/components/SidebarSection';
import { collectFolderBranches, rangeSelection, toggleSelection } from './branchSelection';
import { deleteBranchesBatch, toastBranchDeleteResult } from '@/features/repository/deleteBranches';
import { ipc, openExternal } from '@/core/ipc';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { worktreeGroupHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { confirmDialog, confirmGuarded } from '@/components/confirm';
import { MenuShortcut } from '@/components/MenuShortcut';
import { useMenuResetChord, type ResetMode } from '@/shared/resetChord';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { useCompare } from '@/features/compare/store';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { SIDEBAR_ELEMENT_LABELS, moveIdInOrder, orderedIds, useUi } from '@/features/ui/store';
import { displayTitle, useAgents } from '@/features/agents/store';
import { InlineRename } from '@/features/agents/InlineRename';
import { openAgentsShell } from '@/features/agents/openAgentsShell';
import { inventoryBasename } from '@/features/agents/agentsInventory';
import {
  repoSessionScope,
  sessionsInRepoScope,
  worktreeForSession,
} from '@/features/agents/repoScope';
import { useUndo, type UndoKind } from '@/features/history/undoStore';
import { useForge } from '@/features/forge/store';
import { PullRequestDetailDialog } from '@/features/forge/PullRequestDetailDialog';
import { IssueDetailDialog } from '@/features/forge/IssueDetailDialog';
import { useLinear } from '@/features/linear/store';
import { linearIssuePrompt, linearPriorityLabel, suggestLinearBranchName, type LinearIssue } from '@darkmagicstudios/core';
import { forgeIssuePrompt, suggestForgeBranchName } from '@darkmagicstudios/core';
import { useSettings } from '@/features/settings/store';
import { forgeNoun, pullRequestCheckoutSpec, remoteWebUrl } from '@darkmagicstudios/core';
import { detectWorktreeCliAgents, openWorktreeCli } from '@/features/worktrees/openWorktreeAgent';
import { cleanMergedWorktrees, pruneMergedWorktreeEntry } from '@/features/worktrees/worktreeCleanup';
import type { BranchInfo, IssueInfo, PullRequestInfo, RemoteInfo, StashInfo, SubmoduleInfo, TagInfo, WorktreeInfo } from '@darkmagicstudios/core';
import { capCount, isMac } from '@/shared/utils';
import { killTerminalSession } from '@/features/terminal/sessions';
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

interface BranchTreeNode {
  key: string;
  path: string;
  branch?: BranchInfo;
  children: BranchTreeNode[];
}

function buildBranchTree(branches: BranchInfo[]): BranchTreeNode[] {
  const root: BranchTreeNode = { key: '', path: '', children: [] };
  const folders = new Map<string, BranchTreeNode>([['', root]]);
  for (const branch of branches) {
    const segments = branch.name.split('/');
    let parentPath = '';
    for (let i = 0; i < segments.length - 1; i++) {
      const folderPath = parentPath ? `${parentPath}/${segments[i]}` : segments[i];
      if (!folders.has(folderPath)) {
        const node: BranchTreeNode = { key: segments[i], path: folderPath, children: [] };
        folders.get(parentPath)?.children.push(node);
        folders.set(folderPath, node);
      }
      parentPath = folderPath;
    }
    folders.get(parentPath)?.children.push({
      key: segments[segments.length - 1],
      path: branch.name,
      branch,
      children: [],
    });
  }
  const sortNodes = (nodes: BranchTreeNode[]) => {
    nodes.sort((a, b) => (a.branch ? 1 : 0) - (b.branch ? 1 : 0) || a.key.localeCompare(b.key));
    nodes.forEach((n) => sortNodes(n.children));
  };
  sortNodes(root.children);
  return root.children;
}

function leafCount(node: BranchTreeNode): number {
  return node.branch ? 1 : node.children.reduce((sum, child) => sum + leafCount(child), 0);
}

function ancestorFolders(branchName: string): string[] {
  const segments = branchName.split('/');
  segments.pop();
  const paths: string[] = [];
  let acc = '';
  for (const segment of segments) {
    acc = acc ? `${acc}/${segment}` : segment;
    paths.push(acc);
  }
  return paths;
}

function HeadMark({ active }: { active: boolean }) {
  return (
    <span className="flex size-3.5 shrink-0 items-center justify-center">
      {active && <Check className="size-3.5" />}
    </span>
  );
}

const outcomeOk = (result: unknown) => {
  const status = (result as { status?: string } | undefined)?.status;
  return status === undefined || status === 'ok' || status === 'fast_forward';
};

const FLAT_FILTER_CAP = 300;

export const GIT_SIDEBAR_SECTION_DRAG_TYPE = 'text/gitmoire-sidebar-section';

export const SIDEBAR_SECTIONS = [
  'changes',
  'branches',
  'agents',
  'worktrees',
  'pullRequests',
  'issues',
  'remotes',
  'tags',
  'stashes',
  'submodules',
] as const;

export function Sidebar() {
  const navigate = useNavigate();
  const repo = useRepo((s) => s.repo);
  const branches = useRepo((s) => s.branches);
  const tags = useRepo((s) => s.tags);
  const stashes = useRepo((s) => s.stashes);
  const remotes = useRepo((s) => s.remotes);
  const submodules = useRepo((s) => s.submodules);
  const worktrees = useRepo((s) => s.worktrees);
  const status = useRepo((s) => s.status);
  const statusFiles = useRepo((s) => s.status?.files);
  const changedFiles = useMemo(() => statusFiles ?? [], [statusFiles]);
  const refresh = useRepo((s) => s.refresh);
  const repoRefreshing = useRepo((s) => s.refreshing);
  const graphReload = useGraph((s) => s.reload);
  const setFilters = useGraph((s) => s.setFilters);
  const filters = useGraph((s) => s.filters);
  const openDialog = useUi((s) => s.openDialog);
  const agentTabsAll = useAgents((s) => s.tabs);
  const agentActiveId = useAgents((s) => s.activeId);
  const setAgentActive = useAgents((s) => s.setActive);
  const setLaunchPath = useAgents((s) => s.setLaunchPath);
  const closeAgent = useAgents((s) => s.closeAgent);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const sidebarSections = useUi((s) => s.sidebarSections);
  const setSidebarSection = useUi((s) => s.setSidebarSection);
  const sidebarSectionOrder = useUi((s) => s.sidebarSectionOrder);
  const setSidebarSectionOrder = useUi((s) => s.setSidebarSectionOrder);
  const resetSidebarSectionOrder = useUi((s) => s.resetSidebarSectionOrder);
  const [sectionDragId, setSectionDragId] = useState<string | null>(null);
  const [sectionDrop, setSectionDrop] = useState<{ id: string; placement: SidebarDropPlacement } | null>(null);
  const collapseEpoch = useUi((s) => s.sidebarCollapseEpoch);
  const sidebarElements = useUi((s) => s.sidebarElements);
  const setSidebarElement = useUi((s) => s.setSidebarElement);
  const resetSidebarElements = useUi((s) => s.resetSidebarElements);
  const [sectionMenu, setSectionMenu] = useState<{
    x: number;
    y: number;
    sectionId?: (typeof SIDEBAR_SECTIONS)[number] | null;
  } | null>(null);
  const sectionDefaults: Record<(typeof SIDEBAR_SECTIONS)[number], boolean> = {
    changes: true,
    branches: true,
    agents: true,
    worktrees: true,
    pullRequests: true,
    issues: false,
    remotes: false,
    tags: false,
    stashes: stashes.length > 0,
    submodules: false,
  };
  const sectionOpen = (id: (typeof SIDEBAR_SECTIONS)[number]) => sidebarSections[id] ?? sectionDefaults[id];
  const moveSection = (dragged: string, targetId: (typeof SIDEBAR_SECTIONS)[number], placement: SidebarDropPlacement) => {
    if (!SIDEBAR_SECTIONS.includes(dragged as (typeof SIDEBAR_SECTIONS)[number]) || dragged === targetId) return;
    const current = orderedIds(SIDEBAR_SECTIONS, useUi.getState().sidebarSectionOrder);
    useUi.getState().setSidebarSectionOrder(
      moveIdInOrder(current, dragged as (typeof SIDEBAR_SECTIONS)[number], targetId, placement),
    );
  };
  const section = (id: (typeof SIDEBAR_SECTIONS)[number]) => ({
    open: sectionOpen(id),
    onToggle: () => setSidebarSection(id, !sectionOpen(id)),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSectionMenu({ x: e.clientX, y: e.clientY, sectionId: id });
    },
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      e.dataTransfer.setData(GIT_SIDEBAR_SECTION_DRAG_TYPE, id);
      e.dataTransfer.setData('text/plain', id);
      e.dataTransfer.effectAllowed = 'move';
      setSectionDragId(id);
    },
    onDragEnd: () => {
      setSectionDragId(null);
      setSectionDrop(null);
    },
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes(GIT_SIDEBAR_SECTION_DRAG_TYPE) || sectionDragId === id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const placement = sectionDropPlacement(e.currentTarget, e.clientY);
      setSectionDrop((cur) => (cur?.id === id && cur.placement === placement ? cur : { id, placement }));
    },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setSectionDrop((cur) => (cur?.id === id ? null : cur));
      }
    },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      const dragged = e.dataTransfer.getData(GIT_SIDEBAR_SECTION_DRAG_TYPE);
      const placement = sectionDropPlacement(e.currentTarget, e.clientY);
      setSectionDragId(null);
      setSectionDrop(null);
      if (!dragged) return;
      e.preventDefault();
      e.stopPropagation();
      moveSection(dragged, id, placement);
    },
    dropPlacement: sectionDrop?.id === id ? sectionDrop.placement : null,
    dragLabel: `Drag ${SIDEBAR_ELEMENT_LABELS[id]} to reorder`,
  });
  const [query, setQuery] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  useEffect(() => {
    const handle = window.setTimeout(() => setFilterQuery(query), 150);
    return () => window.clearTimeout(handle);
  }, [query]);
  const dragging = useBranchDrag((s) => s.branch);
  const draggingIsRemote = useBranchDrag((s) => s.isRemote);
  const startBranchDrag = useBranchDrag((s) => s.start);
  const clearBranchDrag = useBranchDrag((s) => s.clear);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dropAction, setDropAction] = useState<BranchDropState | null>(null);
  const [branchMenu, setBranchMenu] = useState<{ x: number; y: number; branch: BranchInfo } | null>(null);
  const [branchMenuFf, setBranchMenuFf] = useState<boolean | null>(null);
  const [subMenu, setSubMenu] = useState<{ x: number; y: number; sub: SubmoduleInfo } | null>(null);
  const [remoteMenu, setRemoteMenu] = useState<{ x: number; y: number; remote: RemoteInfo } | null>(null);
  const [worktreeMenu, setWorktreeMenu] = useState<{ x: number; y: number; worktree: WorktreeInfo } | null>(null);
  const [worktreeCliCount, setWorktreeCliCount] = useState<number | null>(null);
  const [worktreeCliName, setWorktreeCliName] = useState('');

  useEffect(() => {
    if (!worktreeMenu) return;
    let live = true;
    setWorktreeCliCount(null);
    void detectWorktreeCliAgents().then((agents) => {
      if (!live) return;
      setWorktreeCliCount(agents.length);
      setWorktreeCliName(agents[0]?.label ?? '');
    });
    return () => {
      live = false;
    };
  }, [worktreeMenu]);
  const [stashMenu, setStashMenu] = useState<{ x: number; y: number; stash: StashInfo } | null>(null);
  const [tagMenu, setTagMenu] = useState<{ x: number; y: number; tag: TagInfo } | null>(null);
  const [prMenu, setPrMenu] = useState<{ x: number; y: number; pr: PullRequestInfo } | null>(null);
  const [issueMenu, setIssueMenu] = useState<{ x: number; y: number; issue: IssueInfo } | null>(null);
  const [linearMenu, setLinearMenu] = useState<{ x: number; y: number; issue: LinearIssue } | null>(null);
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number; folder: string } | null>(null);
  const [selectedBranches, setSelectedBranches] = useState<Set<string>>(new Set());
  const branchAnchor = useRef<string | null>(null);
  const [deletingBranches, setDeletingBranches] = useState(false);
  const [selectedWorktrees, setSelectedWorktrees] = useState<Set<string>>(new Set());
  const [removingWorktrees, setRemovingWorktrees] = useState(false);
  const [renamingWorktree, setRenamingWorktree] = useState<string | null>(null);
  const [remoteForm, setRemoteForm] = useState<{ original: string | null; name: string; url: string } | null>(null);
  const [savingRemote, setSavingRemote] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{ branch: BranchInfo } | null>(null);
  const [deleteLocal, setDeleteLocal] = useState(true);
  const [deleteRemote, setDeleteRemote] = useState(false);
  const [cleanupScope, setCleanupScope] = useState<CleanupScope | null>(null);

  const openSubmodule = (sub: SubmoduleInfo) => {
    void useRepo
      .getState()
      .open(`${path}/${sub.path}`)
      .catch(() =>
        toast.error(
          `Could not open ${sub.path} — the submodule may not be initialized. Run "Update" on it first.`,
        ),
      );
  };

  const path = repo?.path ?? '';
  const mainRepoPath = repo?.mainPath ?? repo?.path ?? '';

  useEffect(() => {
    setSelectedBranches(new Set());
    setSelectedWorktrees(new Set());
    branchAnchor.current = null;
    setDropAction(null);
  }, [path]);
  const agentScope = useMemo(
    () =>
      repoSessionScope(
        mainRepoPath,
        worktrees.filter((worktree) => !worktree.isMissing).map((worktree) => worktree.path),
        worktreeMainPaths,
      ),
    [mainRepoPath, worktrees, worktreeMainPaths],
  );
  const agentTabs = useMemo(
    () => sessionsInRepoScope(agentTabsAll, agentScope),
    [agentTabsAll, agentScope],
  );

  const openAgentsView = () => {
    if (path) setLaunchPath(path);
    navigate('/agents');
  };

  const heldBy = useMemo(() => {
    const map = new Map<string, WorktreeInfo>();
    for (const wt of worktrees) if (wt.branch && !wt.isCurrent) map.set(wt.branch, wt);
    return map;
  }, [worktrees]);
  const worktreeDirty = (wt: WorktreeInfo) =>
    wt.isCurrent ? (status?.files.length ?? 0) > 0 : wt.isDirty === true;
  const openWorktree = (wt: WorktreeInfo) => {
    if (wt.isCurrent || wt.isMissing) return;
    void useRepo
      .getState()
      .open(wt.path)
      .catch((error) =>
        toast.error(`Could not open ${wt.displayName}: ${(error as { message?: string }).message ?? error}`),
      );
  };

  const refreshAll = async () => {
    await refresh();
    await graphReload(path);
  };

  const act = async (
    label: string,
    op: () => Promise<unknown>,
    undoable?: { kind: UndoKind; extra?: Record<string, string> },
  ) => {
    try {
      const result = undoable
        ? await useUndo.getState().tracked({
            path,
            kind: undoable.kind,
            label,
            extra: undoable.extra,
            action: op,
            shouldRecord: outcomeOk,
          })
        : await op();
      toastOutcome(result as { status?: string; message?: string } | undefined, `${label} done`);
      await refreshAll();
    } catch (error) {
      failToast(`${label}`, error);
    }
  };

  const worktreeRenameBlocker = (wt: WorktreeInfo): string | null => {
    if (wt.isMain) return 'The main worktree cannot be renamed.';
    if (wt.isMissing) return 'The worktree folder is missing — forget it instead.';
    if (wt.isLocked) return `Unlock “${wt.displayName}” before renaming it.`;
    const ui = useUi.getState();
    if (ui.repoTabs.includes(wt.path) || useRepo.getState().repo?.path === wt.path) {
      return 'Close this worktree’s tab before renaming it.';
    }
    if (agentTabsAll.some((tab) => tab.repoPath === wt.path)) {
      return 'Close agent sessions in this worktree before renaming it.';
    }
    return null;
  };

  const renameWorktree = async (wt: WorktreeInfo, value: string) => {
    setRenamingWorktree(null);
    const next = value.trim();
    if (!next || next === wt.displayName) return;
    const blocker = worktreeRenameBlocker(wt);
    if (blocker) {
      toast.error(blocker);
      return;
    }
    try {
      const renamedPath = await ipc.worktreeRename(path, wt.name, next);
      useAgents.getState().remapRepoPath(wt.path, renamedPath);
      toast.success(`Renamed worktree to ${next}`);
      await refreshAll();
    } catch (error) {
      failToast('Rename worktree', error);
    }
  };

  const removeWorktree = async (wt: WorktreeInfo) => {
    if (wt.isMain) return;
    if (wt.isMissing) {
      await act(`Forget ${wt.displayName}`, () => ipc.worktreeRemove(path, wt.name, false));
      return;
    }
    const dirty = worktreeDirty(wt);
    const branchNote = wt.branch ? ` The branch ${wt.branch} and its commits stay in the repository.` : ' Commits stay in the repository.';
    const ok = await confirmGuarded(
      {
        title: `Remove worktree "${wt.displayName}"?`,
        description: dirty
          ? `This folder has uncommitted changes. Removing it deletes the folder and everything in it.${branchNote}`
          : `The folder is deleted.${branchNote}`,
        path: wt.path,
        confirmLabel: dirty ? 'Delete changes and remove' : 'Remove worktree',
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmRemoveWorktree,
        onDismiss: () => useSettings.getState().setConfirmRemoveWorktree(false),
      },
    );
    if (!ok) return;
    if (!wt.isCurrent) {
      await act(`Remove worktree ${wt.displayName}`, () => ipc.worktreeRemove(path, wt.name, dirty));
      return;
    }
    const main = worktrees.find((w) => w.isMain);
    if (!main) return;
    try {
      await useRepo.getState().open(main.path);
    } catch (error) {
      toast.error(`Could not switch to ${main.displayName}: ${(error as { message?: string }).message ?? error}`);
      return;
    }
    useUi.getState().closeRepoTab(wt.path);
    killTerminalSession(wt.path);
    useAgents.getState().closeAllForRepo(wt.path);
    try {
      await ipc.worktreeRemove(main.path, wt.name, dirty);
      toast.success(`Removed worktree ${wt.displayName}`);
      await useRepo.getState().refresh();
      await graphReload(main.path);
    } catch (error) {
      failToast('Remove worktree', error);
    }
  };

  const pruneMergedWorktree = async (wt: WorktreeInfo) => {
    if (wt.isMain || wt.isMissing || wt.isDetached || !wt.branch || !wt.isMerged) return;
    const dirty = worktreeDirty(wt);
    const ok = await confirmGuarded(
      {
        title: `Remove worktree "${wt.displayName}" and delete branch "${wt.branch}"?`,
        description: dirty
          ? 'This folder has uncommitted changes. Removing it deletes the folder and everything in it, and the branch is deleted too.'
          : 'The folder is deleted and the branch is deleted too. Merged commits stay reachable from the branch it merged into.',
        path: wt.path,
        confirmLabel: dirty ? 'Delete changes and prune' : 'Remove worktree and delete branch',
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmRemoveWorktree,
        onDismiss: () => useSettings.getState().setConfirmRemoveWorktree(false),
      },
    );
    if (!ok) return;
    await pruneMergedWorktreeEntry(path, wt, dirty, worktrees);
    await refreshAll();
  };

  const cleanMergedWorktreesAction = async () => {
    const targets = worktrees.filter(
      (w) => !w.isMain && !w.isMissing && !w.isDetached && w.branch && w.isMerged,
    );
    if (targets.length === 0) return;
    const ok = await confirmDialog({
      title: `Clean ${targets.length} merged worktree${targets.length === 1 ? '' : 's'}?`,
      description:
        'Each merged worktree folder is removed and its branch is deleted. Unmerged worktrees are skipped.',
      confirmLabel: 'Clean merged worktrees',
      destructive: true,
    });
    if (!ok) return;
    const count = await cleanMergedWorktrees(path, worktrees);
    await refreshAll();
    if (count > 0) toast.success(`Cleaned ${count} merged worktree${count === 1 ? '' : 's'}`);
  };

  const toggleWorktreeSelected = (wtPath: string) => {
    setSelectedWorktrees((s) => toggleSelection(s, wtPath));
  };

  const cleanupRemovedWorktree = (wtPath: string) => {
    useUi.getState().closeRepoTab(wtPath);
    killTerminalSession(wtPath);
    useAgents.getState().closeAllForRepo(wtPath);
  };

  const removeSelectedWorktrees = async () => {
    if (removingWorktrees) return;
    const targets = worktrees.filter(
      (w) => selectedWorktrees.has(w.path) && !w.isMain && !w.isCurrent && !w.isMissing,
    );
    if (targets.length === 0) return;
    const dirtyCount = targets.filter(worktreeDirty).length;
    const ok = await confirmGuarded(
      {
        title: `Remove ${targets.length} worktree${targets.length === 1 ? '' : 's'}?`,
        description:
          dirtyCount > 0
            ? `${dirtyCount} of the folders have uncommitted changes. Removing them deletes the folders and everything in them. Branches and commits stay in the repository.`
            : 'The folders are deleted. Branches and commits stay in the repository.',
        path:
          targets.slice(0, 8).map((w) => w.displayName).join(', ') +
          (targets.length > 8 ? `, +${targets.length - 8} more` : ''),
        confirmLabel: dirtyCount > 0 ? 'Delete changes and remove' : `Remove ${targets.length} worktrees`,
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmRemoveWorktree,
        onDismiss: () => useSettings.getState().setConfirmRemoveWorktree(false),
      },
    );
    if (!ok) return;
    setRemovingWorktrees(true);
    let removed = 0;
    const failed: string[] = [];
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(path, wt.name, worktreeDirty(wt));
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        failed.push(wt.displayName);
      }
    }
    setRemovingWorktrees(false);
    setSelectedWorktrees(new Set());
    if (removed > 0) toast.success(`Removed ${removed} worktree${removed === 1 ? '' : 's'}`);
    for (const name of failed) toast.error(`Could not remove ${name}`);
    await refreshAll();
  };

  const forgetSelectedWorktrees = async () => {
    if (removingWorktrees) return;
    const targets = worktrees.filter((w) => selectedWorktrees.has(w.path) && w.isMissing);
    if (targets.length === 0) return;
    setRemovingWorktrees(true);
    let removed = 0;
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(path, wt.name, false);
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        toast.error(`Could not forget ${wt.displayName}`);
      }
    }
    setRemovingWorktrees(false);
    setSelectedWorktrees(new Set());
    if (removed > 0) {
      toast.success(`Forgot ${removed} missing worktree${removed === 1 ? '' : 's'}`);
      await refreshAll();
    }
  };

  const handleDropSelect = async (action: BranchDropActionKind) => {
    if (!dropAction) return;
    const { source, target } = dropAction;
    const outcome = await executeBranchDropAction(action, source, target);
    if (outcome === 'blocked') return;
    setDropAction(null);
    if (outcome === 'ok') await refreshAll();
  };

  const forgeRepoPath = useForge((s) => s.repoPath);
  const forgeRemote = useForge((s) => s.remote);
  const forgeRemoteName = useForge((s) => s.remoteName);
  const forgeAccount = useForge((s) => s.hasAccount);
  const forgePrs = useForge((s) => s.prs);
  const forgeIssues = useForge((s) => s.issues);
  const forgeIssuesError = useForge((s) => s.issuesError);
  const forgeLoading = useForge((s) => s.loading);
  const forgeError = useForge((s) => s.error);
  const forgeErrorDetail = useForge((s) => s.errorDetail);
  const forgeLoadedAt = useForge((s) => s.loadedAt);
  const showPullRequests = useSettings((s) => s.showPullRequests);
  const showIssues = useSettings((s) => s.showIssues);
  const forgeViewer = useForge((s) => s.viewerLogin);
  const linearProjectByRepo = useSettings((s) => s.linearProjectByRepo);
  const linearMappedProject = mainRepoPath ? (linearProjectByRepo[mainRepoPath] ?? null) : null;
  const linearHasKey = useLinear((s) => s.hasKey);
  const linearIssuesByProject = useLinear((s) => s.issuesByProject);
  const linearLoadingByProject = useLinear((s) => s.issuesLoadingByProject);
  const linearErrorByProject = useLinear((s) => s.issuesErrorByProject);

  const checkoutPullRequest = (pr: PullRequestInfo) => {
    const spec = forgeRemote ? pullRequestCheckoutSpec(forgeRemote.kind, pr) : null;
    if (!spec) {
      toast.error(
        `This ${forgeNoun(forgeRemote?.kind)} cannot be checked out from gitmoire — open it in the browser instead.`,
      );
      return;
    }
    void act(
      `Checkout #${pr.number}`,
      () =>
        ipc.prCheckout(path, forgeRemoteName ?? 'origin', spec.sourceRef, spec.localBranch, spec.track),
      { kind: 'checkout' },
    );
  };

  const worktreeForPullRequest = async (pr: PullRequestInfo) => {
    setPrMenu(null);
    const spec = forgeRemote ? pullRequestCheckoutSpec(forgeRemote.kind, pr) : null;
    if (!spec) {
      toast.error(
        `This ${forgeNoun(forgeRemote?.kind)} cannot be fetched from gitmoire — open it in the browser instead.`,
      );
      return;
    }
    try {
      await ipc.prFetchBranch(path, forgeRemoteName ?? 'origin', spec.sourceRef, spec.localBranch, spec.track);
      await refresh();
      openDialog('createWorktree', { branch: spec.localBranch });
    } catch (error) {
      failToast(`Fetch #${pr.number}`, error);
    }
  };

  const q = sidebarElements.filter ? filterQuery.trim().toLowerCase() : '';
  const locals = useMemo(
    () => branches.filter((b) => !b.isRemote && (!q || b.name.toLowerCase().includes(q))),
    [branches, q],
  );
  const localNames = useMemo(() => locals.map((b) => b.name), [locals]);

  useEffect(() => {
    setSelectedBranches(new Set());
    branchAnchor.current = null;
  }, [path]);

  const deletableSelectedBranches = useMemo(
    () => locals.filter((b) => selectedBranches.has(b.name) && !b.isHead && !heldBy.has(b.name)),
    [locals, selectedBranches, heldBy],
  );
  const skippedSelectedBranches = selectedBranches.size - deletableSelectedBranches.length;

  const toggleBranchSelected = (name: string) => {
    branchAnchor.current = name;
    setSelectedBranches((s) => toggleSelection(s, name));
  };

  const deleteSelectedBranches = async () => {
    if (deletingBranches) return;
    const targets = deletableSelectedBranches;
    if (targets.length === 0) return;
    const ok = await confirmGuarded(
      {
        title: `Delete ${targets.length} branch${targets.length === 1 ? '' : 'es'}?`,
        description:
          'The branch pointers are deleted. Merged commits stay reachable from the branch they merged into; unmerged commits become unreachable unless another ref holds them.',
        path:
          targets.slice(0, 8).map((b) => b.name).join(', ') +
          (targets.length > 8 ? `, +${targets.length - 8} more` : ''),
        confirmLabel: `Delete ${targets.length} branch${targets.length === 1 ? '' : 'es'}`,
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmDeleteBranch,
        onDismiss: () => useSettings.getState().setConfirmDeleteBranch(false),
      },
    );
    if (!ok) return;
    setDeletingBranches(true);
    const result = await deleteBranchesBatch(path, targets);
    setDeletingBranches(false);
    setSelectedBranches(new Set());
    branchAnchor.current = null;
    toastBranchDeleteResult(result);
    await refreshAll();
  };

  const selectFolderBranches = (folder: string) => {
    setFolderMenu(null);
    const names = collectFolderBranches(locals, folder);
    if (names.length === 0) return;
    setSelectedBranches((s) => new Set([...s, ...names]));
  };

  const deleteFolderBranches = async (folder: string) => {
    setFolderMenu(null);
    if (deletingBranches) return;
    const names = collectFolderBranches(locals, folder);
    const nameSet = new Set(names);
    const targets = locals.filter(
      (b) => nameSet.has(b.name) && !b.isHead && !heldBy.has(b.name),
    );
    if (targets.length === 0) {
      toast.info(
        names.length === 0
          ? 'No branches under this folder.'
          : 'Every branch under this folder is checked out — nothing to delete.',
      );
      return;
    }
    const skipped = names.length - targets.length;
    const ok = await confirmGuarded(
      {
        title: `Delete ${targets.length} branch${targets.length === 1 ? '' : 'es'} under "${folder}/"?`,
        description:
          'The branch pointers are deleted. Merged commits stay reachable from the branch they merged into; unmerged commits become unreachable unless another ref holds them.' +
          (skipped > 0 ? ` ${skipped} checked-out branch${skipped === 1 ? ' stays' : 'es stay'} untouched.` : ''),
        path:
          targets.slice(0, 8).map((b) => b.name).join(', ') +
          (targets.length > 8 ? `, +${targets.length - 8} more` : ''),
        confirmLabel: `Delete ${targets.length} branch${targets.length === 1 ? '' : 'es'}`,
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmDeleteBranch,
        onDismiss: () => useSettings.getState().setConfirmDeleteBranch(false),
      },
    );
    if (!ok) return;
    setDeletingBranches(true);
    const result = await deleteBranchesBatch(path, targets);
    setDeletingBranches(false);
    toastBranchDeleteResult(result);
    await refreshAll();
  };
  const remoteBranches = useMemo(
    () => branches.filter((b) => b.isRemote && (!q || b.name.toLowerCase().includes(q))),
    [branches, q],
  );
  const filteredTags = useMemo(() => tags.filter((t) => !q || t.name.toLowerCase().includes(q)), [tags, q]);
  const filteredWorktrees = useMemo(
    () =>
      worktrees.filter(
        (w) => !q || w.displayName.toLowerCase().includes(q) || (w.branch ?? '').toLowerCase().includes(q),
      ),
    [worktrees, q],
  );
  const removableWorktrees = useMemo(
    () =>
      filteredWorktrees.filter(
        (w) => selectedWorktrees.has(w.path) && !w.isMain && !w.isCurrent && !w.isMissing,
      ),
    [filteredWorktrees, selectedWorktrees],
  );
  const forgettableWorktrees = useMemo(
    () => filteredWorktrees.filter((w) => selectedWorktrees.has(w.path) && w.isMissing),
    [filteredWorktrees, selectedWorktrees],
  );
  const filteredPrs = useMemo(
    () =>
      forgePrs.filter(
        (pr) =>
          !q ||
          pr.title.toLowerCase().includes(q) ||
          pr.sourceBranch.toLowerCase().includes(q) ||
          `#${pr.number}`.includes(q),
      ),
    [forgePrs, q],
  );

  const filteredIssues = useMemo(
    () =>
      forgeIssues.filter(
        (issue) =>
          !q ||
          issue.title.toLowerCase().includes(q) ||
          issue.labels.some((label) => label.toLowerCase().includes(q)) ||
          issue.assignees.some((login) => login.toLowerCase().includes(q)) ||
          `#${issue.number}`.includes(q),
      ),
    [forgeIssues, q],
  );

  const assignedIssues = useMemo(() => {
    if (!forgeViewer) return filteredIssues;
    const mine = filteredIssues.filter((issue) =>
      issue.assignees.some((login) => login.toLowerCase() === forgeViewer.toLowerCase()),
    );
    const rest = filteredIssues.filter(
      (issue) => !issue.assignees.some((login) => login.toLowerCase() === forgeViewer.toLowerCase()),
    );
    return [...mine, ...rest];
  }, [filteredIssues, forgeViewer]);

  const isAssignedToViewer = (issue: { assignees: string[] }) =>
    forgeViewer !== null &&
    issue.assignees.some((login) => login.toLowerCase() === forgeViewer.toLowerCase());

  useEffect(() => {
    if (!linearMappedProject) return;
    void useLinear.getState().loadIssues(linearMappedProject.id);
  }, [linearMappedProject?.id]);

  const linearIssues = useMemo(
    () => (linearMappedProject ? (linearIssuesByProject[linearMappedProject.id] ?? []) : []),
    [linearIssuesByProject, linearMappedProject],
  );
  const linearLoading = linearMappedProject ? (linearLoadingByProject[linearMappedProject.id] ?? false) : false;
  const linearError = linearMappedProject ? (linearErrorByProject[linearMappedProject.id] ?? null) : null;
  const filteredLinearIssues = useMemo(
    () =>
      linearIssues.filter(
        (issue) =>
          !q ||
          issue.title.toLowerCase().includes(q) ||
          issue.identifier.toLowerCase().includes(q) ||
          issue.labels.some((label) => label.toLowerCase().includes(q)),
      ),
    [linearIssues, q],
  );

  const startWorktreeFromLinearIssue = (issue: LinearIssue) => {
    setLinearMenu(null);
    openDialog('createWorktree', { branch: suggestLinearBranchName(issue), linearIssueId: issue.id });
  };

  const startWorktreeFromForgeIssue = (issue: IssueInfo) => {
    setIssueMenu(null);
    openDialog('createWorktree', {
      branch: suggestForgeBranchName(issue),
      forgeIssueNumber: issue.number,
    });
  };

  const deliverLinearIssue = (issue: LinearIssue) => {
    setLinearMenu(null);
    openDialog('orchestrator', { issue: { kind: 'linear', id: issue.id } });
  };

  const deliverForgeIssue = (issue: IssueInfo) => {
    setIssueMenu(null);
    openDialog('orchestrator', { issue: { kind: 'forge', id: String(issue.number) } });
  };

  const localTree = useMemo(() => buildBranchTree(locals), [locals]);
  const remoteTree = useMemo(() => buildBranchTree(remoteBranches), [remoteBranches]);

  const noFilterMatches =
    q !== '' &&
    locals.length === 0 &&
    remoteBranches.length === 0 &&
    filteredTags.length === 0 &&
    stashes.length === 0;
  const hasRemoteBranches = branches.some((b) => b.isRemote);

  const submitRemoteForm = async () => {
    const form = remoteForm;
    if (!form || !form.name.trim() || !form.url.trim() || savingRemote) return;
    const name = form.name.trim();
    const url = form.url.trim();
    setSavingRemote(true);
    if (form.original === null) {
      try {
        await ipc.remoteAdd(path, name, url);
      } catch (error) {
        failToast('Add remote', error);
        setSavingRemote(false);
        return;
      }
      try {
        await ipc.fetch(path, name, true, true);
        toast.success(`Added remote ${name}`);
      } catch (error) {
        failToast(`Added remote ${name}, but fetching it`, error);
      }
      try {
        await refreshAll();
      } catch (error) {
        failToast(`Added remote ${name}, but refreshing`, error);
      }
    } else {
      const original = form.original;
      await act(`Update remote ${original}`, () => ipc.remoteEdit(path, original, name, url));
    }
    setSavingRemote(false);
    setRemoteForm(null);
  };

  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  useEffect(() => {
    const head = branches.find((b) => b.isHead);
    if (!head) return;
    const paths = ancestorFolders(head.name);
    if (paths.length > 0) {
      setExpandedFolders((prev) =>
        paths.every((p) => prev.has(p)) ? prev : new Set([...prev, ...paths]),
      );
    }
  }, [branches]);
  useEffect(() => {
    if (collapseEpoch > 0) setExpandedFolders(new Set());
  }, [collapseEpoch]);
  const forgeIssueSupport = forgeRemote?.kind === 'github' || forgeRemote?.kind === 'gitlab' || forgeRemote?.kind === 'bitbucket';
  const showPullRequestSection = Boolean(forgeRemote && showPullRequests && forgeRepoPath === repo?.path);
  const showForgeIssueSection = Boolean(
    forgeRemote && showIssues && forgeIssueSupport && forgeRepoPath === repo?.path,
  );
  const showIssueSection = showForgeIssueSection || linearMappedProject !== null;
  const orderedSectionIds = orderedIds(SIDEBAR_SECTIONS, sidebarSectionOrder);
  const visibleSectionSet = new Set(
    (
      [
        'branches',
        'agents',
        'worktrees',
        ...(showPullRequestSection ? (['pullRequests'] as const) : []),
        ...(showIssueSection ? (['issues'] as const) : []),
        'remotes',
        'tags',
        'stashes',
        'submodules',
      ] as (typeof SIDEBAR_SECTIONS)[number][]
    ).filter((id) => sidebarElements[id]),
  );
  const visibleSections = orderedSectionIds.filter((id) => visibleSectionSet.has(id));
  const anySectionOpen = visibleSections.some(sectionOpen);
  const lastOpenSection = [...visibleSections].reverse().find(sectionOpen) ?? null;
  const spacerAfter = (id: (typeof SIDEBAR_SECTIONS)[number]) =>
    lastOpenSection === id ? <div key={`spacer:${id}`} className="min-h-0 flex-1" /> : null;
  const collapseAll = () => {
    useUi.getState().collapseSidebarSections(SIDEBAR_SECTIONS);
    setExpandedFolders(new Set());
  };
  const toggleFolder = (folderPath: string) =>
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });

  const branchMenuSource = branchMenu?.branch.isHead ? null : (branchMenu?.branch.name ?? null);
  useEffect(() => {
    setBranchMenuFf(null);
    if (!branchMenuSource) return;
    const head = useRepo.getState().repo?.headBranch;
    if (!head) {
      setBranchMenuFf(false);
      return;
    }
    let cancelled = false;
    void ipc
      .mergeCanFastForward(path, head, branchMenuSource)
      .then((ok) => !cancelled && setBranchMenuFf(ok))
      .catch(() => !cancelled && setBranchMenuFf(false));
    return () => {
      cancelled = true;
    };
  }, [path, branchMenuSource]);

  const resetCurrentToBranch = async (mode: ResetMode, branch: BranchInfo) => {
    const state = useRepo.getState().repo?.state ?? 'clean';
    if (state !== 'clean') {
      toast.error(
        `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
      );
      return;
    }
    const short = branch.targetOid.slice(0, 8);
    if (mode === 'hard') {
      const ok = await confirmGuarded(
        {
          title: `Hard reset to ${short}?`,
          description:
            'HEAD, the index and your working tree will all move to this commit. Uncommitted work is discarded and cannot be recovered.',
          confirmLabel: 'Hard reset',
          destructive: true,
        },
        {
          confirmEnabled: () => useSettings.getState().confirmHardReset,
          onDismiss: () => useSettings.getState().setConfirmHardReset(false),
        },
      );
      if (!ok) return;
    }
    const label =
      mode === 'hard' ? `Hard reset to ${branch.name}` : mode === 'soft' ? `Soft reset to ${branch.name}` : `Mixed reset to ${branch.name}`;
    await act(label, () => ipc.reset(path, branch.targetOid, mode), { kind: 'reset' });
  };

  const resetChordArmed = useMenuResetChord(!!branchMenu, (mode) => {
    if (!branchMenu || branchMenu.branch.isHead) return;
    const branch = branchMenu.branch;
    setBranchMenu(null);
    void resetCurrentToBranch(mode, branch);
  });

  if (!repo) return null;

  const branchMenuLocalName = branchMenu
    ? branchMenu.branch.isRemote
      ? branchMenu.branch.name.split('/').slice(1).join('/')
      : branchMenu.branch.name
    : '';
  const branchMenuHeld = branchMenu ? heldBy.get(branchMenuLocalName) : undefined;

  const remoteCounterparts = (localName: string): { remote: string; short: string }[] => {
    const found: { remote: string; short: string }[] = [];
    for (const remote of remotes) {
      if (branches.some((b) => b.isRemote && b.name === `${remote.name}/${localName}`)) {
        found.push({ remote: remote.name, short: localName });
      }
    }
    const upstream = branches.find((b) => !b.isRemote && b.name === localName)?.upstream;
    if (upstream) {
      const slash = upstream.indexOf('/');
      if (slash !== -1) {
        const remote = upstream.slice(0, slash);
        const short = upstream.slice(slash + 1);
        if (!found.some((f) => f.remote === remote && f.short === short)) {
          found.push({ remote, short });
        }
      }
    }
    return found;
  };

  const openDeleteDialog = (branch: BranchInfo) => {
    setBranchMenu(null);
    if (branch.isRemote) {
      setDeleteDialog({ branch });
      setDeleteLocal(false);
      setDeleteRemote(true);
    } else {
      setDeleteDialog({ branch });
      setDeleteLocal(true);
      setDeleteRemote(false);
    }
  };

  const runDeleteDialog = async () => {
    const target = deleteDialog?.branch;
    if (!target || (!deleteLocal && !deleteRemote)) return;
    const isRemoteTarget = target.isRemote;
    const localName = isRemoteTarget ? target.name.split('/').slice(1).join('/') : target.name;
    const counterparts = isRemoteTarget
      ? [{ remote: target.name.split('/')[0] ?? 'origin', short: localName }]
      : remoteCounterparts(target.name);
    const parts: string[] = [];
    if (deleteLocal && !isRemoteTarget) parts.push(`local branch "${target.name}"`);
    if (deleteRemote) {
      for (const c of counterparts) parts.push(`remote branch "${c.short}" on ${c.remote}`);
    }
    if (parts.length === 0) return;
    const ok = await confirmGuarded(
      {
        title: `Delete ${parts.join(' and ')}?`,
        description: deleteRemote
          ? 'Remote deletes cannot be undone. Local deletes drop the branch pointer; merged commits stay reachable.'
          : 'The branch pointer is deleted. Merged commits stay reachable from the branch they merged into.',
        confirmLabel: 'Delete branch',
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmDeleteBranch,
        onDismiss: () => useSettings.getState().setConfirmDeleteBranch(false),
      },
    );
    if (!ok) return;
    setDeleteDialog(null);
    if (deleteLocal && !isRemoteTarget) {
      await act(`Delete branch ${target.name}`, () => ipc.deleteBranch(path, target.name, false), {
        kind: 'branchDelete',
        extra: { branch: target.name, oid: target.targetOid },
      });
    }
    if (deleteRemote) {
      for (const c of counterparts) {
        try {
          const result = await ipc.deleteRemoteBranch(path, c.remote, c.short);
          toastOutcome(result, `Deleted ${c.short} from ${c.remote}`);
        } catch (error) {
          failToast(`Delete ${c.short} from ${c.remote}`, error);
        }
      }
      await refreshAll();
    }
  };

  const projectLogos = useProjects((s) => s.logos);
  const mainLogo = repo ? (logoFromMap(projectLogos, repo.mainPath ?? repo.path) ?? logoFromMap(projectLogos, repo.path)) : undefined;
  const renderWorktree = (wt: WorktreeInfo) => {
    const dirty = worktreeDirty(wt);
    const selected = selectedWorktrees.has(wt.path);
    const canRename = !wt.isMain && !wt.isMissing && !wt.isLocked;
    const subtitle = wt.isMissing
      ? 'folder missing'
      : wt.isDetached
        ? `detached @ ${wt.headOid?.slice(0, 8) ?? '?'}`
        : wt.branch ?? 'no branch';
    const hue = wt.isMain ? 0 : worktreeGroupHueFor(wt.path, repo?.mainPath ?? repo?.path ?? null);
    return (
      <div
        key={wt.path}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          if ((e.metaKey || e.ctrlKey) && !wt.isMain) {
            toggleWorktreeSelected(wt.path);
            return;
          }
          openWorktree(wt);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') openWorktree(wt);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setWorktreeMenu({ x: e.clientX, y: e.clientY, worktree: wt });
        }}
        className={cn(
          'group flex items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised',
          selected && 'bg-primary/10',
          wt.isCurrent ? 'cursor-default text-primary' : wt.isMissing ? 'cursor-default text-muted' : 'cursor-pointer',
        )}
        title={
          wt.isMissing
            ? `${wt.path} — this folder no longer exists`
            : wt.isCurrent
              ? `${wt.path} — open in this tab`
              : `${wt.path} — click to switch to this worktree, ⌘/Ctrl+click to select`
        }
      >
        <span className="relative flex size-3.5 shrink-0 items-center justify-center">
          <span
            className={cn(
              'absolute inset-0 flex items-center justify-center',
              selected && 'opacity-0',
            )}
          >
            <HeadMark active={wt.isCurrent} />
          </span>
          <span
            className={cn(
              'absolute inset-0 items-center justify-center',
              selected ? 'flex' : 'hidden group-hover:flex group-focus-within:flex',
            )}
          >
            <Checkbox
              className="size-3"
              checked={selected}
              aria-label={`Select ${wt.displayName}`}
              onCheckedChange={() => toggleWorktreeSelected(wt.path)}
            />
          </span>
        </span>
        {mainLogo && !wt.isMain && (
          <img
            src={mainLogo}
            alt=""
            className="size-4 shrink-0 rounded-sm object-cover"
            style={{ filter: worktreeLogoFilter(hue) }}
            title={`Project logo · hue +${Math.round(hue)}°`}
          />
        )}
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="flex min-w-0 items-center gap-1.5">
            {renamingWorktree === wt.path ? (
              <InlineRename
                initial={wt.displayName}
                ariaLabel={`Rename worktree ${wt.displayName}`}
                placeholder="Worktree name"
                className="h-4 min-w-0 flex-1 text-[11px]"
                onCommit={(value) => void renameWorktree(wt, value)}
                onCancel={() => setRenamingWorktree(null)}
              />
            ) : (
              <span className="min-w-0 truncate">{wt.displayName}</span>
            )}
            {wt.isMain && <Home className="size-3 shrink-0 text-faint" aria-label="Main worktree" />}
            {wt.isLocked && <Lock className="size-3 shrink-0 text-faint" aria-label="Locked" />}
            {wt.isMerged && (
              <Badge tone="success" className="shrink-0 px-1.5 text-[10px]">
                Merged
              </Badge>
            )}
            {wt.isMissing ? (
              <AlertTriangle className="size-3 shrink-0 text-danger" aria-label="Folder missing" />
            ) : dirty ? (
              <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Uncommitted changes" />
            ) : null}
            {canRename && renamingWorktree !== wt.path && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-4 shrink-0 p-0 text-faint opacity-0 hover:bg-surface hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={`Rename ${wt.displayName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const blocker = worktreeRenameBlocker(wt);
                  if (blocker) {
                    toast.error(blocker);
                    return;
                  }
                  setRenamingWorktree(wt.path);
                }}
              >
                <Pencil className="size-3" />
              </Button>
            )}
          </span>
          <span className="truncate font-mono text-[10px] text-faint">{subtitle}</span>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mr-0.5 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
          aria-label={`${wt.displayName} actions`}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            setWorktreeMenu({ x: rect.left, y: rect.bottom + 4, worktree: wt });
          }}
        >
          <MoreHorizontal className="size-3.5" />
        </Button>
      </div>
    );
  };

  const renderLocalBranch = (branch: BranchInfo, label: string, depth: number) => {
    const selected = selectedBranches.has(branch.name);
    return (
    <div
      key={branch.name}
      draggable
      onDragStart={(e) => {
        startBranchDrag(branch.name, false, 'sidebar');
        e.dataTransfer.setData(BRANCH_DRAG_MIME, branch.name);
        e.dataTransfer.effectAllowed = 'link';
      }}
      onDragEnd={() => {
        clearBranchDrag();
        setDropTarget(null);
      }}
      onDragOver={(e) => {
        if (canAcceptBranchDrag(dragging, draggingIsRemote, branch.name, true)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'link';
          setDropTarget((t) => (t === branch.name ? t : branch.name));
        }
      }}
      onDragLeave={() => setDropTarget((t) => (t === branch.name ? null : t))}
      onDrop={(e) => {
        e.preventDefault();
        const source = e.dataTransfer.getData(BRANCH_DRAG_MIME) || useBranchDrag.getState().branch || '';
        setDropTarget(null);
        clearBranchDrag();
        const currentRepo = useRepo.getState().repo;
        const check = validateBranchDrop({
          source,
          target: branch.name,
          branches: useRepo.getState().branches,
          headBranch: currentRepo?.headBranch ?? null,
          isDetached: currentRepo?.isDetached ?? false,
          repoState: currentRepo?.state ?? 'clean',
          allowRemoteSource: true,
        });
        if (!check.ok) {
          toastBranchDropGuard(check);
          return;
        }
        const target = check.target;
        setDropAction({
          source: check.source,
          target,
          sourceIsRemote: check.sourceIsRemote,
        });
        void ipc
          .mergeCanFastForward(path, target, check.source)
          .then((canFf) => {
            setDropAction((cur) =>
              cur && cur.source === check.source && cur.target === target ? { ...cur, canFf } : cur,
            );
          })
          .catch(() => undefined);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setBranchMenu({ x: e.clientX, y: e.clientY, branch });
      }}
      style={{ paddingLeft: 28 + depth * 14 }}
      className={cn(
        'group relative flex cursor-grab items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-raised active:cursor-grabbing',
        filters.branch === branch.name && 'bg-surface-raised',
        selected && 'bg-primary/10',
        branch.isHead &&
          'font-medium text-primary before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-primary',
        branch.isHead &&
          (filters.branch === branch.name
            ? 'bg-primary/20 hover:bg-primary/25'
            : 'bg-primary/10 hover:bg-primary/15'),
        dragging === branch.name && 'opacity-40',
        dropTarget === branch.name && 'bg-primary/10 ring-1 ring-inset ring-primary/60',
      )}
      title={`${branch.name} — drag onto another branch to merge or rebase, ⌘/Ctrl+click to select`}
    >
      <span className="relative flex size-3.5 shrink-0 items-center justify-center">
        <span
          className={cn(
            'absolute inset-0 flex items-center justify-center',
            selected && 'opacity-0',
          )}
        >
          <HeadMark active={branch.isHead} />
        </span>
        <span
          className={cn(
            'absolute inset-0 items-center justify-center',
            selected ? 'flex' : 'hidden group-hover:flex group-focus-within:flex',
          )}
        >
          <Checkbox
            className="size-3"
            checked={selected}
            aria-label={`Select ${branch.name}`}
            onCheckedChange={() => toggleBranchSelected(branch.name)}
          />
        </span>
      </span>
      <button
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        onDoubleClick={() => {
          const held = heldBy.get(branch.name);
          if (held) openWorktree(held);
          else void act(`Checkout ${branch.name}`, () => ipc.checkout(path, branch.name), { kind: 'checkout' });
        }}
        onClick={(e) => {
          if (e.shiftKey) {
            const range = rangeSelection(localNames, branchAnchor.current, branch.name);
            branchAnchor.current = range.anchor;
            setSelectedBranches(new Set(range.names));
            return;
          }
          if (e.metaKey || e.ctrlKey) {
            toggleBranchSelected(branch.name);
            return;
          }
          setFilters(path, { branch: filters.branch === branch.name ? '' : branch.name });
        }}
        title={
          heldBy.has(branch.name)
            ? `${branch.name} — checked out in worktree ${heldBy.get(branch.name)?.displayName}; double-click to switch there`
            : `${branch.name} — click to filter graph, double-click to checkout, ⌘/Ctrl+click to select`
        }
      >
        <span className="min-w-0 truncate">{label}</span>
        {heldBy.has(branch.name) && (
          <FolderTree
            className="size-3 shrink-0 text-faint"
            aria-label={`Checked out in worktree ${heldBy.get(branch.name)?.displayName}`}
          />
        )}
        {branch.ahead > 0 && <Badge tone="primary">↑{capCount(branch.ahead)}</Badge>}
        {branch.behind > 0 && <Badge tone="info">↓{capCount(branch.behind)}</Badge>}
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        aria-label={`${branch.name} actions`}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          setBranchMenu({ x: rect.left, y: rect.bottom + 4, branch });
        }}
      >
        <MoreHorizontal className="size-3.5" />
      </Button>
    </div>
    );
  };

  const renderRemoteBranch = (branch: BranchInfo, label: string, depth: number) => (
    <div
      key={branch.name}
      draggable
      onDragStart={(e) => {
        startBranchDrag(branch.name, true, 'sidebar');
        e.dataTransfer.setData(BRANCH_DRAG_MIME, branch.name);
        e.dataTransfer.effectAllowed = 'link';
      }}
      onDragEnd={() => {
        clearBranchDrag();
        setDropTarget(null);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setBranchMenu({ x: e.clientX, y: e.clientY, branch });
      }}
      style={{ paddingLeft: 28 + depth * 14 }}
      className={cn(
        'group flex cursor-grab items-center gap-2 rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-raised active:cursor-grabbing',
        dragging === branch.name && 'opacity-40',
      )}
      title={`${branch.name} — drag onto a local branch to merge or rebase`}
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        onDoubleClick={() => void act(`Checkout ${branch.name}`, () => ipc.checkout(path, branch.name), { kind: 'checkout' })}
        title={`${branch.name} — double-click to check out ${branch.name.split('/').slice(1).join('/')} from it (fast-forwards the local branch when it is behind)`}
      >
        <HeadMark active={false} />
        <span className="min-w-0 truncate">{label}</span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        aria-label={`${branch.name} actions`}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          setBranchMenu({ x: rect.left, y: rect.bottom + 4, branch });
        }}
      >
        <MoreHorizontal className="size-3.5" />
      </Button>
    </div>
  );

  const renderTree = (nodes: BranchTreeNode[], depth: number, kind: 'local' | 'remote'): React.ReactNode =>
    nodes.map((node) => {
      if (node.branch) {
        return kind === 'local'
          ? renderLocalBranch(node.branch, node.key, depth)
          : renderRemoteBranch(node.branch, node.key, depth);
      }
      const expanded = expandedFolders.has(node.path);
      const remote = kind === 'remote' && depth === 0 ? remotes.find((r) => r.name === node.key) : undefined;
      return (
        <div key={`folder:${node.path}`}>
          <div
            className="group flex items-center rounded-md hover:bg-surface-raised"
            onContextMenu={
              remote
                ? (e) => {
                    e.preventDefault();
                    setRemoteMenu({ x: e.clientX, y: e.clientY, remote });
                  }
                : (e) => {
                    e.preventDefault();
                    setFolderMenu({ x: e.clientX, y: e.clientY, folder: node.path });
                  }
            }
          >
            <button
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted"
              style={{ paddingLeft: 10 + depth * 14 }}
              onClick={() => toggleFolder(node.path)}
              title={remote ? `${remote.name} — ${remote.url}` : node.path}
            >
              <ChevronRight
                className={cn('size-3.5 shrink-0 text-faint transition-transform duration-150', expanded && 'rotate-90')}
              />
              {remote ? (
                <Cloud className={cn('size-3.5 shrink-0', expanded ? 'text-primary/70' : 'text-faint')} />
              ) : expanded ? (
                <FolderOpen className="size-3.5 shrink-0 text-primary/70" />
              ) : (
                <Folder className="size-3.5 shrink-0 text-faint" />
              )}
              <span className="min-w-0 truncate">{node.key}</span>
              <span className="text-[10px] text-faint">{leafCount(node)}</span>
            </button>
            {remote ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="mr-0.5 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Remote ${remote.name} actions`}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setRemoteMenu({ x: rect.left, y: rect.bottom + 4, remote });
                }}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon-sm"
                className="mr-0.5 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Folder ${node.key} actions`}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setFolderMenu({ x: rect.left, y: rect.bottom + 4, folder: node.path });
                }}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            )}
          </div>
          {expanded && renderTree(node.children, depth + 1, kind)}
        </div>
      );
    });

  const renderBranchlessRemote = (remote: RemoteInfo) => (
    <div
      key={`remote:${remote.name}`}
      className="group flex items-center rounded-md hover:bg-surface-raised"
      onContextMenu={(e) => {
        e.preventDefault();
        setRemoteMenu({ x: e.clientX, y: e.clientY, remote });
      }}
    >
      <div
        className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-sm text-muted"
        style={{ paddingLeft: 10 }}
        title={`${remote.name} — ${remote.url} (no branches fetched yet)`}
      >
        <span className="size-3.5 shrink-0" />
        <Cloud className="size-3.5 shrink-0 text-faint" />
        <span className="min-w-0 truncate">{remote.name}</span>
        <span className="text-[10px] text-faint">0</span>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        className="mr-0.5 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        aria-label={`Remote ${remote.name} actions`}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          setRemoteMenu({ x: rect.left, y: rect.bottom + 4, remote });
        }}
      >
        <MoreHorizontal className="size-3.5" />
      </Button>
    </div>
  );

  const sectionBlocks: Record<(typeof SIDEBAR_SECTIONS)[number], React.ReactNode> = {
    changes: sidebarElements.changes !== false && (
          <SidebarSection
            {...section('changes')}
            icon={<FileDiff className="size-3.5" />}
            title="Changes"
            count={changedFiles.length}
          >
            {changedFiles.length === 0 && !repoRefreshing && (
              <SidebarEmpty icon={<FileDiff />} title="No changes" description="Edited, added and deleted files show up here." />
            )}
            {changedFiles.map((file) => {
              const kind = file.unstaged ?? file.staged;
              const staged = file.unstaged === null && file.staged !== null;
              return (
                <button
                  key={`${file.path}:${staged ? 'staged' : 'unstaged'}`}
                  type="button"
                  title={`${file.path} · ${kind ?? 'changed'}`}
                  onClick={() => {
                    useUi.getState().selectFile({ path: file.path, staged });
                    useUi.getState().openCenterDiff({ path: file.path, staged });
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-muted hover:bg-surface-raised/60 hover:text-foreground"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{file.path}</span>
                  <span className="shrink-0 font-mono text-[10px] uppercase text-faint">{(kind ?? 'M').charAt(0)}</span>
                </button>
              );
            })}
          </SidebarSection>
        ),
    branches: sidebarElements.branches && (
          <>
            <SidebarSection
              {...section('branches')}
              icon={<GitBranch className="size-3.5" />}
              title="Branches"
              count={locals.length}
              action={
                <span className="flex items-center">
                  <Hint label="Clean up branches">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Clean up local branches"
                      onClick={() => setCleanupScope('local')}
                    >
                      <Eraser className="size-3.5" />
                    </Button>
                  </Hint>
                  <Hint label="New branch">
                    <Button variant="ghost" size="icon-sm" aria-label="New branch" onClick={() => openDialog('createBranch')}>
                      <Plus className="size-3.5" />
                    </Button>
                  </Hint>
                </span>
              }
            >
              {repoRefreshing && locals.length === 0 && (
                <div className="flex flex-col gap-1.5 py-1 pl-7 pr-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-4 animate-pulse rounded bg-surface-raised" />
                  ))}
                </div>
              )}
              {q
                ? locals.slice(0, FLAT_FILTER_CAP).map((branch) => renderLocalBranch(branch, branch.name, 0))
                : renderTree(localTree, 0, 'local')}
              {q && locals.length > FLAT_FILTER_CAP && (
                <div className="px-2 py-1 pl-7 text-xs text-faint">+{locals.length - FLAT_FILTER_CAP} more…</div>
              )}
              {noFilterMatches && <div className="px-2 py-1 pl-7 text-xs text-faint">No refs match the filter.</div>}
              {selectedBranches.size > 0 && (
                <div className="sticky bottom-0 z-10 -mx-2 mb-1 flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-raised px-2 py-1.5 shadow-soft">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">
                    {selectedBranches.size} branch{selectedBranches.size === 1 ? '' : 'es'} selected
                    {skippedSelectedBranches > 0 &&
                      ` · ${skippedSelectedBranches} skipped (HEAD or in a worktree)`}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      setSelectedBranches(new Set());
                      branchAnchor.current = null;
                    }}
                  >
                    Clear
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    className="shrink-0"
                    disabled={deletableSelectedBranches.length === 0 || deletingBranches}
                    onClick={() => void deleteSelectedBranches()}
                  >
                    <Trash2 className="size-3.5" />
                    {deletingBranches ? 'Deleting…' : `Delete ${capCount(deletableSelectedBranches.length)}`}
                  </Button>
                </div>
              )}
            </SidebarSection>
            {spacerAfter('branches')}
          </>
        ),
    agents: sidebarElements.agents && (
          <>
            <SidebarSection
              {...section('agents')}
              icon={<Bot className="size-3.5" />}
              title="Agents"
              count={agentTabs.length}
              action={
                <span className="flex items-center">
                  <Hint label="Open Agents view (Alt+A)">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Open Agents view"
                      onClick={openAgentsView}
                    >
                      <Maximize2 className="size-3.5" />
                    </Button>
                  </Hint>
                  <Hint label="Add terminal">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Add terminal"
                      onClick={() => {
                        openAgentsView();
                        openAgentsShell(path);
                      }}
                    >
                      <SquareTerminal className="size-3.5" />
                    </Button>
                  </Hint>
                  <DropdownMenu>
                    <Hint label="New session">
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="New agent or terminal session">
                          <Plus className="size-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                    </Hint>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          openAgentsView();
                          openDialog('addAgent');
                        }}
                      >
                        <Bot className="size-3.5" />
                        Agent session
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          openAgentsView();
                          openAgentsShell(path);
                        }}
                      >
                        <SquareTerminal className="size-3.5" />
                        Terminal
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              }
            >
              {agentTabs.length === 0 && (
                <SidebarEmpty
                  icon={<Bot />}
                  title="Run an agent"
                  description="Open the Agents tab with Alt+A, pick a folder, and start a session."
                  action={
                    <span className="flex w-full flex-col gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full justify-center"
                        onClick={openAgentsView}
                      >
                        <Maximize2 className="size-3.5" /> Open Agents view
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full justify-center"
                        onClick={() => {
                          openAgentsView();
                          openDialog('addAgent');
                        }}
                      >
                        <Plus className="size-3.5" /> Add agent
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full justify-center"
                        onClick={() => {
                          openAgentsView();
                          openAgentsShell(path);
                        }}
                      >
                        <SquareTerminal className="size-3.5" /> Add terminal
                      </Button>
                    </span>
                  }
                />
              )}
              {agentTabs.map((tab) => {
                const title = displayTitle(tab);
                const worktree = worktreeForSession(tab.repoPath, agentScope);
                const subtitle = worktree ? inventoryBasename(worktree) : inventoryBasename(tab.program);
                const location = worktree ?? tab.program;
                return (
                  <div
                    key={tab.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setLaunchPath(tab.repoPath);
                      setAgentActive(tab.id);
                      navigate('/agents');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setLaunchPath(tab.repoPath);
                        setAgentActive(tab.id);
                        navigate('/agents');
                      }
                    }}
                    className={cn(
                      'group flex items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised',
                      agentActiveId === tab.id ? 'text-primary' : 'text-foreground',
                      tab.status === 'attention' && agentActiveId !== tab.id && 'bg-warning/10',
                    )}
                    title={`${title} — ${location}${tab.status === 'attention' ? ' — needs attention' : ''}`}
                  >
                    <HeadMark active={agentActiveId === tab.id} />
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 truncate">{title}</span>
                        {tab.status === 'attention' && agentActiveId !== tab.id && (
                          <span
                            aria-label={`${title} needs attention`}
                            className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning"
                          />
                        )}
                      </span>
                      <span className="flex min-w-0 items-center gap-1 font-mono text-[10px] text-faint">
                        {worktree && (
                          <FolderTree className="size-2.5 shrink-0" aria-label="Worktree" />
                        )}
                        <span className="min-w-0 truncate">{subtitle}</span>
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`Close ${title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeAgent(tab.id);
                      }}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
            </SidebarSection>
            {spacerAfter('agents')}
          </>
        ),
    worktrees: sidebarElements.worktrees && (
          <>
            <SidebarSection
              {...section('worktrees')}
              icon={<FolderTree className="size-3.5" />}
              title="Worktrees"
              count={worktrees.length}
              action={
                <span className="flex items-center">
                  {worktrees.some(
                    (w) => !w.isMain && !w.isMissing && !w.isDetached && w.branch && w.isMerged,
                  ) && (
                    <Hint label="Remove merged worktrees and delete their branches">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Clean merged worktrees"
                        onClick={() => void cleanMergedWorktreesAction()}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </Hint>
                  )}
                  {worktrees.some((w) => w.isMissing) && (
                    <Hint label="Forget worktrees whose folder is gone">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Prune missing worktrees"
                        onClick={() => void act('Prune worktrees', () => ipc.worktreePrune(path))}
                      >
                        <Eraser className="size-3.5" />
                      </Button>
                    </Hint>
                  )}
                  <Hint label="Manage worktrees (Shift+W)">
                    <Button variant="ghost" size="icon-sm" aria-label="Manage worktrees" onClick={() => openDialog('manageWorktrees')}>
                      <FolderTree className="size-3.5" />
                    </Button>
                  </Hint>
                  <Hint label="Worktree settings">
                    <Button variant="ghost" size="icon-sm" aria-label="Worktree settings" onClick={() => openDialog('settings', { section: 'worktrees' })}>
                      <MoreHorizontal className="size-3.5" />
                    </Button>
                  </Hint>
                  <Hint label="New worktree (W)">
                    <Button variant="ghost" size="icon-sm" aria-label="New worktree" onClick={() => openDialog('createWorktree')}>
                      <Plus className="size-3.5" />
                    </Button>
                  </Hint>
                </span>
              }
            >
              {repoRefreshing && worktrees.length === 0 && (
                <div className="flex flex-col gap-1.5 py-1 pl-7 pr-3">
                  {[0, 1].map((i) => (
                    <div key={i} className="h-4 animate-pulse rounded bg-surface-raised" />
                  ))}
                </div>
              )}
              {!repoRefreshing && worktrees.length <= 1 && (
                <SidebarEmpty
                  icon={<FolderTree />}
                  title="Two branches, two folders"
                  description="Fix a bug or run an agent beside your work. No stashing."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => openDialog('createWorktree')}
                    >
                      <Plus className="size-3.5" /> New worktree
                    </Button>
                  }
                />
              )}
              {worktrees.length > 1 && filteredWorktrees.map(renderWorktree)}
              {worktrees.length > 1 && q && filteredWorktrees.length === 0 && (
                <div className="px-2 py-1 pl-7 text-xs text-faint">No worktrees match the filter.</div>
              )}
              {selectedWorktrees.size > 0 && (
                <div className="sticky bottom-0 z-10 -mx-2 mb-1 flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-raised px-2 py-1.5 shadow-soft">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">
                    {selectedWorktrees.size} worktree{selectedWorktrees.size === 1 ? '' : 's'} selected
                    {selectedWorktrees.size - removableWorktrees.length - forgettableWorktrees.length > 0 &&
                      ' · main and current stay'}
                  </span>
                  {forgettableWorktrees.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      disabled={removingWorktrees}
                      onClick={() => void forgetSelectedWorktrees()}
                    >
                      Forget {capCount(forgettableWorktrees.length)}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    onClick={() => setSelectedWorktrees(new Set())}
                  >
                    Clear
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    className="shrink-0"
                    disabled={removableWorktrees.length === 0 || removingWorktrees}
                    onClick={() => void removeSelectedWorktrees()}
                  >
                    <Trash2 className="size-3.5" />
                    {removingWorktrees ? 'Removing…' : `Remove ${capCount(removableWorktrees.length)}`}
                  </Button>
                </div>
              )}
            </SidebarSection>
            {spacerAfter('worktrees')}
          </>
        ),
    pullRequests: (
          <>
            {showPullRequestSection && forgeRemote && sidebarElements.pullRequests && (
              <>
                <SidebarSection
                  {...section('pullRequests')}
                  icon={<GitPullRequest className="size-3.5" />}
                  title={forgeNoun(forgeRemote.kind, { plural: true, capitalize: true })}
                  count={filteredPrs.length}
                  action={
                    <span className="flex items-center">
                      <Hint label="Refresh pull requests">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Refresh pull requests"
                          onClick={() => void useForge.getState().load(true)}
                        >
                          <RefreshCw className={cn('size-3.5', forgeLoading && 'animate-spin')} />
                        </Button>
                      </Hint>
                      <Hint label="Create pull request">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Create pull request"
                          onClick={() => openDialog('createPullRequest')}
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </Hint>
                    </span>
                  }
                >
                  {!forgeAccount && forgeLoadedAt !== null && (
                    <button
                      className="w-full rounded-md px-2 py-1 pl-7 text-left text-xs text-muted [overflow-wrap:anywhere] hover:bg-surface-raised"
                      onClick={() => openDialog('settings')}
                    >
                      Connect a {forgeRemote.host} account in Settings → Wards to see{' '}
                      {forgeNoun(forgeRemote.kind, { plural: true })}.
                    </button>
                  )}
                  {forgeAccount && forgeError && (
                    <button
                      className="w-full rounded-md px-2 py-1 pl-7 text-left text-xs text-muted [overflow-wrap:anywhere] hover:bg-surface-raised"
                      title={forgeErrorDetail ?? forgeError}
                      onClick={() => void useForge.getState().load(true)}
                    >
                      {forgeError}
                      <span className="mt-0.5 block text-primary">Click to retry</span>
                    </button>
                  )}
                  {forgeAccount && !forgeError && filteredPrs.length === 0 && !forgeLoading && (
                    <div className="px-2 py-1 pl-7 text-xs text-faint">
                      No open {forgeNoun(forgeRemote.kind, { plural: true })}
                    </div>
                  )}
                  {forgeLoading && filteredPrs.length === 0 && (
                    <div className="flex items-center gap-2 px-2 py-1 pl-7 text-xs text-faint">
                      <Logo size={14} animated="loop" className="logo-draw-loop shrink-0" />
                      Loading…
                    </div>
                  )}
                  {filteredPrs.map((pr) => (
                    <div
                      key={pr.number}
                      className="group flex items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised"
                      title={`#${pr.number} ${pr.title} — ${pr.author} wants to merge ${pr.sourceBranch} into ${pr.targetBranch}. Double-click to check out, right-click for actions.`}
                      onDoubleClick={() => checkoutPullRequest(pr)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setPrMenu({ x: e.clientX, y: e.clientY, pr });
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <span className="text-faint">#{pr.number}</span> {pr.title}
                      </span>
                      {pr.isDraft && <Badge>Draft</Badge>}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={`Pull request #${pr.number} actions`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setPrMenu({ x: rect.left, y: rect.bottom + 4, pr });
                        }}
                      >
                        <MoreHorizontal className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </SidebarSection>
                {spacerAfter('pullRequests')}
              </>
            )}
            <PullRequestDetailDialog />
          </>
        ),
    issues: (
          <>
            {showIssueSection && sidebarElements.issues && (
              <>
                <SidebarSection
                  {...section('issues')}
                  icon={<CircleDot className="size-3.5" />}
                  title="Issues"
                  count={assignedIssues.length + filteredLinearIssues.length}
                  action={
                    <span className="flex items-center">
                      {showForgeIssueSection && forgeRemote && (
                        <Hint label="Reload repository issues">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Reload repository issues"
                            onClick={() => void useForge.getState().load(true)}
                          >
                            <RefreshCw className={cn('size-3.5', forgeLoading && 'animate-spin')} />
                          </Button>
                        </Hint>
                      )}
                      {linearMappedProject && (
                        <Hint label="Reload Linear issues">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Reload Linear issues"
                            onClick={() => void useLinear.getState().loadIssues(linearMappedProject.id)}
                          >
                            <RefreshCw className={cn('size-3.5', linearLoading && 'animate-spin')} />
                          </Button>
                        </Hint>
                      )}
                      <Hint label="Issues settings">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Issues settings"
                          onClick={() => openDialog('settings', { section: 'issues' })}
                        >
                          <MoreHorizontal className="size-3.5" />
                        </Button>
                      </Hint>
                    </span>
                  }
                >
                  {showForgeIssueSection && forgeRemote && !forgeAccount && forgeLoadedAt !== null && (
                    <button
                      className="w-full rounded-md px-2 py-1 pl-7 text-left text-xs text-muted [overflow-wrap:anywhere] hover:bg-surface-raised"
                      onClick={() => openDialog('settings')}
                    >
                      Connect a {forgeRemote.host} account in Settings → Wards to see repository issues.
                    </button>
                  )}
                  {showForgeIssueSection && forgeAccount && forgeIssuesError && (
                    <div
                      className="px-2 py-1 pl-7 text-xs text-muted [overflow-wrap:anywhere]"
                      title={forgeIssuesError}
                    >
                      Issues unavailable for this repository.
                    </div>
                  )}
                  {showForgeIssueSection &&
                    forgeAccount &&
                    !forgeIssuesError &&
                    assignedIssues.length === 0 &&
                    filteredLinearIssues.length === 0 &&
                    !forgeLoading &&
                    !linearLoading &&
                    !linearMappedProject && (
                      <div className="px-2 py-1 pl-7 text-xs text-faint">No open issues</div>
                    )}
                  {showForgeIssueSection && assignedIssues.length > 0 && (
                    <div className="px-2 pb-0.5 pl-7 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">
                      {forgeRemote?.owner}/{forgeRemote?.repo}
                      {forgeViewer ? ` · assigned to ${forgeViewer} first` : ''}
                    </div>
                  )}
                  {showForgeIssueSection &&
                    assignedIssues.map((issue) => (
                      <div
                        key={issue.number}
                        className="group flex items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised"
                        title={`#${issue.number} ${issue.title} — opened by ${issue.author}${issue.assignees.length > 0 ? `, assigned to ${issue.assignees.join(', ')}` : ''}. Double-click for details, right-click for actions.`}
                        onDoubleClick={() => useForge.getState().openIssue(issue)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setIssueMenu({ x: e.clientX, y: e.clientY, issue });
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          <span className="text-faint">#{issue.number}</span> {issue.title}
                        </span>
                        {isAssignedToViewer(issue) && (
                          <Badge tone="primary">Assigned</Badge>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                          aria-label={`Issue #${issue.number} actions`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setIssueMenu({ x: rect.left, y: rect.bottom + 4, issue });
                          }}
                        >
                          <MoreHorizontal className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  {linearMappedProject && (
                    <>
                      <div className="px-2 pb-0.5 pl-7 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">
                        Linear · {linearMappedProject.name}
                      </div>
                      {linearHasKey === false && (
                        <button
                          className="w-full rounded-md px-2 py-1 pl-7 text-left text-xs text-muted [overflow-wrap:anywhere] hover:bg-surface-raised"
                          onClick={() => openDialog('settings', { section: 'issues' })}
                        >
                          Connect Linear in Settings → Issues to see your assigned issues.
                        </button>
                      )}
                      {linearHasKey !== false && linearError && (
                        <button
                          className="w-full rounded-md px-2 py-1 pl-7 text-left text-xs text-muted [overflow-wrap:anywhere] hover:bg-surface-raised"
                          title={linearError}
                          onClick={() => void useLinear.getState().loadIssues(linearMappedProject.id)}
                        >
                          Could not load Linear issues.
                          <span className="mt-0.5 block text-primary">Click to retry</span>
                        </button>
                      )}
                      {linearHasKey !== false &&
                        !linearError &&
                        filteredLinearIssues.length === 0 &&
                        assignedIssues.length === 0 &&
                        !linearLoading &&
                        !forgeLoading && (
                          <div className="px-2 py-1 pl-7 text-xs text-faint">
                            No issues assigned to you
                          </div>
                        )}
                      {linearLoading && filteredLinearIssues.length === 0 && (
                        <div className="flex items-center gap-2 px-2 py-1 pl-7 text-xs text-faint">
                          <Logo size={14} animated="loop" className="logo-draw-loop shrink-0" />
                          Loading…
                        </div>
                      )}
                      {filteredLinearIssues.map((issue) => (
                        <div
                          key={issue.id}
                          className="group flex items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised"
                          title={`${issue.identifier} ${issue.title} — ${linearPriorityLabel(issue.priority)}${issue.stateName ? ` · ${issue.stateName}` : ''}. Double-click to open in Linear, right-click for actions.`}
                          onDoubleClick={() => void openExternal(issue.url)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setLinearMenu({ x: e.clientX, y: e.clientY, issue });
                          }}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            <span className="font-mono text-faint">{issue.identifier}</span> {issue.title}
                          </span>
                          <Badge tone={issue.priority === 1 ? 'danger' : issue.priority === 2 ? 'primary' : 'neutral'}>
                            {linearPriorityLabel(issue.priority)}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                            aria-label={`${issue.identifier} actions`}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setLinearMenu({ x: rect.left, y: rect.bottom + 4, issue });
                            }}
                          >
                            <MoreHorizontal className="size-3.5" />
                          </Button>
                        </div>
                      ))}
                    </>
                  )}
                </SidebarSection>
                {spacerAfter('issues')}
                <IssueDetailDialog />
              </>
            )}
            {showIssueSection && !sidebarElements.issues && <IssueDetailDialog />}
          </>
        ),
    remotes: sidebarElements.remotes && (
          <>
            <SidebarSection
              {...section('remotes')}
              icon={<Cloud className="size-3.5" />}
              title="Remotes"
              count={remoteBranches.length}
              action={
                <span className="flex items-center">
                  <Hint label="Clean up remote branches">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Clean up remote branches"
                      onClick={() => setCleanupScope('remote')}
                    >
                      <Eraser className="size-3.5" />
                    </Button>
                  </Hint>
                  <Hint label="Add remote">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Add remote"
                      onClick={() => setRemoteForm({ original: null, name: '', url: '' })}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </Hint>
                </span>
              }
            >
              {remotes.length === 0 && !hasRemoteBranches && !repoRefreshing && (
                <SidebarEmpty
                  icon={<Cloud />}
                  title={EMPTY.remotes}
                  description="This repository lives only on this machine. Add a remote to push, pull and open pull requests."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => setRemoteForm({ original: null, name: '', url: '' })}
                    >
                      <Plus className="size-3.5" /> Add remote
                    </Button>
                  }
                />
              )}
              {q
                ? remoteBranches.slice(0, FLAT_FILTER_CAP).map((branch) => renderRemoteBranch(branch, branch.name, 0))
                : renderTree(remoteTree, 0, 'remote')}
              {q && remoteBranches.length > FLAT_FILTER_CAP && (
                <div className="px-2 py-1 pl-7 text-xs text-faint">+{remoteBranches.length - FLAT_FILTER_CAP} more…</div>
              )}
              {!q &&
                remotes
                  .filter((r) => !remoteTree.some((node) => !node.branch && node.key === r.name))
                  .map(renderBranchlessRemote)}
            </SidebarSection>
            {spacerAfter('remotes')}
          </>
        ),
    tags: sidebarElements.tags && (
          <>
            <SidebarSection
              icon={<TagIcon className="size-3.5" />}
              title="Tags"
              count={filteredTags.length}
              {...section('tags')}
              action={
                <Hint label="New tag">
                  <Button variant="ghost" size="icon-sm" aria-label="New tag" onClick={() => openDialog('createTag')}>
                    <Plus className="size-3.5" />
                  </Button>
                </Hint>
              }
            >
              {tags.length === 0 && !repoRefreshing && (
                <SidebarEmpty
                  icon={<TagIcon />}
                  title="No tags yet"
                  description="Mark releases and milestones so they stand out in the graph."
                  action={
                    <Button variant="secondary" size="sm" className="w-full justify-center" onClick={() => openDialog('createTag')}>
                      <Plus className="size-3.5" /> New tag
                    </Button>
                  }
                />
              )}
              {filteredTags.map((tag) => (
                <div
                  key={tag.name}
                  className="group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised"
                  onClick={() => useGraph.getState().select(tag.targetOid)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setTagMenu({ x: e.clientX, y: e.clientY, tag });
                  }}
                >
                  <span
                    className="min-w-0 flex-1 truncate"
                    title={`${tag.message ?? tag.name} — click to show the commit, right-click for actions`}
                  >
                    {tag.name}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label={`${tag.name} actions`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setTagMenu({ x: rect.left, y: rect.bottom + 4, tag });
                    }}
                  >
                    <MoreHorizontal className="size-3.5" />
                  </Button>
                </div>
              ))}
            </SidebarSection>
            {spacerAfter('tags')}
          </>
        ),
    stashes: sidebarElements.stashes && (
          <>
            <SidebarSection
              icon={<Archive className="size-3.5" />}
              title="Stashes"
              count={stashes.length}
              {...section('stashes')}
              action={
                <Hint label="New stash">
                  <Button variant="ghost" size="icon-sm" aria-label="New stash" onClick={() => openDialog('createStash')}>
                    <Plus className="size-3.5" />
                  </Button>
                </Hint>
              }
            >
              {stashes.length === 0 && !repoRefreshing && (
                <SidebarEmpty
                  icon={<Archive />}
                  title={EMPTY.stashes}
                  description="Set changes aside without committing, then pop them back later."
                  action={
                    <Button variant="secondary" size="sm" className="w-full justify-center" onClick={() => openDialog('createStash')}>
                      <Plus className="size-3.5" /> Stash changes
                    </Button>
                  }
                />
              )}
              {stashes.map((stash) => (
                <div
                  key={stash.oid}
                  className="group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm hover:bg-surface-raised"
                  onClick={() => useGraph.getState().select(stash.oid)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setStashMenu({ x: e.clientX, y: e.clientY, stash });
                  }}
                >
                  <span className="min-w-0 flex-1 truncate" title={`${stash.message} — click to preview, right-click for actions`}>
                    {stash.message}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label="Stash actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setStashMenu({ x: rect.left, y: rect.bottom + 4, stash });
                    }}
                  >
                    <MoreHorizontal className="size-3.5" />
                  </Button>
                </div>
              ))}
            </SidebarSection>
            {spacerAfter('stashes')}
          </>
        ),
    submodules: sidebarElements.submodules && (
          <>
            <SidebarSection
              {...section('submodules')}
              icon={<Boxes className="size-3.5" />}
              title="Submodules"
              count={submodules.length}
              action={
                <Hint label="Add submodule">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Add submodule"
                    onClick={() => openDialog('addSubmodule')}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </Hint>
              }
            >
              {submodules.length === 0 && !repoRefreshing && (
                <SidebarEmpty
                  icon={<Boxes />}
                  title="No submodules"
                  description="Nested repositories tracked in .gitmodules appear here."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => openDialog('addSubmodule')}
                    >
                      <Plus className="size-3.5" /> Add submodule
                    </Button>
                  }
                />
              )}
              {submodules.map((sub) => (
                <div
                  key={sub.name}
                  className="group flex cursor-default items-center gap-2 rounded-md px-2 py-1 pl-7 text-sm text-muted hover:bg-surface-raised"
                  title={sub.url ?? sub.path}
                  onDoubleClick={() => openSubmodule(sub)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSubMenu({ x: e.clientX, y: e.clientY, sub });
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{sub.path}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label={`${sub.name} actions`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setSubMenu({ x: rect.left, y: rect.bottom + 4, sub });
                    }}
                  >
                    <MoreHorizontal className="size-3.5" />
                  </Button>
                </div>
              ))}
            </SidebarSection>
            {spacerAfter('submodules')}
          </>
        ),
  };

  return (
    <aside
      className="glass-panel flex h-full flex-col"
      aria-label="Branches and refs"
      onContextMenu={(e) => {
        if (!e.defaultPrevented) {
          e.preventDefault();
          setSectionMenu({ x: e.clientX, y: e.clientY, sectionId: null });
        }
      }}
    >
      <div className="flex items-center gap-1 p-2">
        {sidebarElements.filter ? (
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter refs…"
              className="h-7 border-transparent bg-surface-raised pl-8 text-xs"
            />
          </div>
        ) : (
          <span className="min-w-0 flex-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted">
            Repository
          </span>
        )}
        <Hint label="Collapse all sections">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-faint hover:text-foreground"
            aria-label="Collapse all sections"
            disabled={!anySectionOpen && expandedFolders.size === 0}
            onClick={collapseAll}
          >
            <ChevronsDownUp className="size-3.5" />
          </Button>
        </Hint>
        <DropdownMenu>
          <Hint label="Sidebar elements">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-faint hover:text-foreground"
                aria-label="Sidebar elements"
              >
                <SlidersHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Sidebar elements</DropdownMenuLabel>
            {SIDEBAR_SECTIONS.map((key) => (
              <DropdownMenuCheckboxItem
                key={key}
                checked={sidebarElements[key]}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(checked) => setSidebarElement(key, checked === true)}
              >
                {SIDEBAR_ELEMENT_LABELS[key]}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={sidebarElements.filter}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(checked) => setSidebarElement('filter', checked === true)}
            >
              {SIDEBAR_ELEMENT_LABELS.filter}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                resetSidebarElements();
                resetSidebarSectionOrder();
              }}
            >
              <RotateCcw />
              <span>Reset to defaults</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(GIT_SIDEBAR_SECTION_DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          const dragged = e.dataTransfer.getData(GIT_SIDEBAR_SECTION_DRAG_TYPE);
          setSectionDragId(null);
          setSectionDrop(null);
          if (!dragged || !SIDEBAR_SECTIONS.includes(dragged as (typeof SIDEBAR_SECTIONS)[number])) return;
          e.preventDefault();
          const current = orderedIds(SIDEBAR_SECTIONS, useUi.getState().sidebarSectionOrder);
          setSidebarSectionOrder([
            ...current.filter((x) => x !== dragged),
            dragged as (typeof SIDEBAR_SECTIONS)[number],
          ]);
        }}
      >
        {orderedSectionIds.map((id) => (
          <Fragment key={id}>{sectionBlocks[id]}</Fragment>
        ))}

        {visibleSections.length === 0 && (
          <SidebarEmpty
            icon={<SlidersHorizontal />}
            title="All sidebar sections are hidden"
            description="Customize or restore sidebar elements to display branches, remotes, or tags."
            action={
              <Button
                variant="secondary"
                size="sm"
                className="w-full justify-center"
                onClick={resetSidebarElements}
              >
                <RotateCcw className="size-3.5" /> Show all elements
              </Button>
            }
          />
        )}
      </div>

      {subMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setSubMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: subMenu.x, top: subMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{subMenu.sub.path}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => openSubmodule(subMenu.sub)}>
              <FolderGit2 /> <ShortcutLabel text="Open as repository" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const sub = subMenu.sub;
                void act(`Update ${sub.name}`, () => ipc.submoduleUpdate(path, sub.name));
              }}
            >
              <ListRestart /> <ShortcutLabel text="Update" shortcutKey="u" /> (checkout recorded commit)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const sub = subMenu.sub;
                void act(`Initialize ${sub.name}`, () => ipc.submoduleInit(path, sub.name));
              }}
            >
              <FolderGit2 /> Initialize submodule
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => {
                const sub = subMenu.sub;
                void (async () => {
                  const ok = await confirmDialog({
                    title: `Remove submodule ${sub.path}?`,
                    description:
                      'Deinitializes the submodule, removes it from .gitmodules and the index, and deletes its directory so you can add it again cleanly.',
                    confirmLabel: 'Remove submodule',
                    cancelLabel: 'Cancel',
                    destructive: true,
                  });
                  if (ok) await act(`Remove ${sub.name}`, () => ipc.submoduleRemove(path, sub.name));
                })();
              }}
            >
              <Trash2 /> Remove submodule
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(`${path}/${subMenu.sub.path}`);
                toast.success('Path copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {prMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setPrMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: prMenu.x, top: prMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate">
              #{prMenu.pr.number} {prMenu.pr.title}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => useForge.getState().openDetail(prMenu.pr)}>
              <Eye /> <ShortcutLabel text="View details" shortcutKey="v" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => checkoutPullRequest(prMenu.pr)}>
              <Check /> <ShortcutLabel text="Checkout" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void worktreeForPullRequest(prMenu.pr)}>
              <FolderTree /> <ShortcutLabel text="New worktree from this" shortcutKey="w" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void openExternal(prMenu.pr.url)}>
              <Cloud /> <ShortcutLabel text="Open in browser" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(prMenu.pr.url);
                toast.success('URL copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy URL" shortcutKey="u" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {issueMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setIssueMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: issueMenu.x, top: issueMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate">
              #{issueMenu.issue.number} {issueMenu.issue.title}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => useForge.getState().openIssue(issueMenu.issue)}>
              <Eye /> <ShortcutLabel text="View details" shortcutKey="v" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => startWorktreeFromForgeIssue(issueMenu.issue)}>
              <FolderTree /> <ShortcutLabel text="New worktree" shortcutKey="w" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => deliverForgeIssue(issueMenu.issue)}>
              <Swords /> Deliver to orchestrator
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void openExternal(issueMenu.issue.url)}>
              <Cloud /> <ShortcutLabel text="Open in browser" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(issueMenu.issue.url);
                toast.success('URL copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy URL" shortcutKey="u" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(forgeIssuePrompt(issueMenu.issue));
                toast.success('Agent prompt copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy agent prompt" shortcutKey="c" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {linearMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setLinearMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: linearMenu.x, top: linearMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate">
              {linearMenu.issue.identifier} {linearMenu.issue.title}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => startWorktreeFromLinearIssue(linearMenu.issue)}>
              <FolderTree /> <ShortcutLabel text="New worktree" shortcutKey="w" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => deliverLinearIssue(linearMenu.issue)}>
              <Swords /> Deliver to orchestrator
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void openExternal(linearMenu.issue.url)}>
              <Cloud /> <ShortcutLabel text="Open in browser" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(linearIssuePrompt(linearMenu.issue));
                toast.success('Agent prompt copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy agent prompt" shortcutKey="c" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {tagMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setTagMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: tagMenu.x, top: tagMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{tagMenu.tag.name}</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                const tag = tagMenu.tag;
                void act(`Checkout ${tag.name}`, () => ipc.checkoutDetached(path, tag.name), { kind: 'checkout' });
              }}
            >
              <Check /> <ShortcutLabel text="Checkout" shortcutKey="c" /> (detached)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const tag = tagMenu.tag;
                void act(`Push tag ${tag.name}`, () => ipc.pushTag(path, remotes[0]?.name ?? 'origin', tag.name));
              }}
            >
              <Cloud /> <ShortcutLabel text="Push to remote" shortcutKey="p" />
            </DropdownMenuItem>
            <DropdownMenuItem
              destructive
              onClick={() => {
                const tag = tagMenu.tag;
                const remote = remotes[0]?.name ?? 'origin';
                void (async () => {
                  const ok = await confirmDialog({
                    title: `Force push tag ${tag.name}?`,
                    description: `This overwrites ${tag.name} on ${remote}. Anyone who already fetched the old tag keeps pointing at the old commit.`,
                    confirmLabel: 'Force push tag',
                    cancelLabel: 'Cancel',
                    destructive: true,
                  });
                  if (ok) await act(`Force push tag ${tag.name}`, () => ipc.pushTag(path, remote, tag.name, true));
                })();
              }}
            >
              <Cloud /> Force push to remote
            </DropdownMenuItem>
            {remotes.length <= 1 ? (
              <DropdownMenuItem
                destructive
                onClick={() => {
                  const tag = tagMenu.tag;
                  const remote = remotes[0]?.name ?? 'origin';
                  void (async () => {
                    const ok = await confirmDialog({
                      title: `Delete tag ${tag.name} from ${remote}?`,
                      description: `Removes ${tag.name} on ${remote}. Your local tag is kept unless you delete it separately.`,
                      confirmLabel: 'Delete from remote',
                      cancelLabel: 'Cancel',
                      destructive: true,
                    });
                    if (ok) await act(`Delete tag ${tag.name} on ${remote}`, () => ipc.deleteTagRemote(path, remote, tag.name));
                  })();
                }}
              >
                <Trash2 /> Delete from remote
              </DropdownMenuItem>
            ) : (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="text-danger focus:text-danger">
                  <Trash2 /> Delete from remote
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {remotes.map((remote) => (
                    <DropdownMenuItem
                      key={remote.name}
                      destructive
                      onClick={() => {
                        const tag = tagMenu.tag;
                        void (async () => {
                          const ok = await confirmDialog({
                            title: `Delete tag ${tag.name} from ${remote.name}?`,
                            description: `Removes ${tag.name} on ${remote.name}. Your local tag is kept unless you delete it separately.`,
                            confirmLabel: 'Delete from remote',
                            cancelLabel: 'Cancel',
                            destructive: true,
                          });
                          if (ok) {
                            await act(`Delete tag ${tag.name} on ${remote.name}`, () =>
                              ipc.deleteTagRemote(path, remote.name, tag.name),
                            );
                          }
                        })();
                      }}
                    >
                      {remote.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => {
                const tag = tagMenu.tag;
                void act(`Delete tag ${tag.name}`, () => ipc.tagDelete(path, tag.name));
              }}
            >
              <Trash2 /> <ShortcutLabel text="Delete local tag" shortcutKey="d" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {stashMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setStashMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: stashMenu.x, top: stashMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-72 truncate">{stashMenu.stash.message}</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                const stash = stashMenu.stash;
                void act('Apply stash', () => ipc.stashApply(path, stash.index));
              }}
            >
              <Play /> <ShortcutLabel text="Apply" shortcutKey="a" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const stash = stashMenu.stash;
                void act('Pop stash', () => ipc.stashPop(path, stash.index));
              }}
            >
              <Undo2 /> <ShortcutLabel text="Pop" shortcutKey="p" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => {
                const stash = stashMenu.stash;
                void confirmGuarded(
                  {
                    title: 'Drop this stash?',
                    description: 'The stashed changes are deleted and cannot be recovered.',
                    path: stash.message,
                    confirmLabel: 'Drop stash',
                    destructive: true,
                  },
                  {
                    confirmEnabled: () => useSettings.getState().confirmDropStash,
                    onDismiss: () => useSettings.getState().setConfirmDropStash(false),
                  },
                ).then((ok) => {
                  if (ok) void act('Drop stash', () => ipc.stashDrop(path, stash.index));
                });
              }}
            >
              <Trash2 /> <ShortcutLabel text="Delete" shortcutKey="d" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {worktreeMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setWorktreeMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: worktreeMenu.x, top: worktreeMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-72 truncate font-mono">{worktreeMenu.worktree.path}</DropdownMenuLabel>
            <DropdownMenuItem
              disabled={worktreeMenu.worktree.isCurrent || worktreeMenu.worktree.isMissing}
              onClick={() => openWorktree(worktreeMenu.worktree)}
            >
              <FolderTree />{' '}
              {worktreeMenu.worktree.isCurrent ? (
                <ShortcutLabel text="Open in this tab" shortcutKey="o" />
              ) : (
                <ShortcutLabel text="Switch to this worktree" shortcutKey="s" />
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={worktreeMenu.worktree.isMissing}
              onClick={() => void ipc.revealPath(worktreeMenu.worktree.path)}
            >
              <FolderOpen />{' '}
              {isMac ? (
                <ShortcutLabel text="Reveal in Finder" shortcutKey="v" />
              ) : (
                <ShortcutLabel text="Show in file manager" shortcutKey="w" />
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(worktreeMenu.worktree.path);
                toast.success('Path copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={worktreeMenu.worktree.isMissing || worktreeCliCount === 0}
              onClick={() => void openWorktreeCli(worktreeMenu.worktree)}
            >
              <Bot />{' '}
              {worktreeMenu.worktree.isMissing ? (
                <ShortcutLabel text="Open in AI CLI" shortcutKey="a" />
              ) : worktreeCliCount === 0 ? (
                <ShortcutLabel text="Open in AI CLI (none detected)" shortcutKey="a" />
              ) : (
                <ShortcutLabel
                  text={`Open in ${worktreeCliName || 'AI CLI'}`}
                  shortcutKey="a"
                />
              )}
            </DropdownMenuItem>
            {!worktreeMenu.worktree.isMain && (
              <>
                <DropdownMenuSeparator />
                {worktreeMenu.worktree.isMerged &&
                  worktreeMenu.worktree.branch &&
                  !worktreeMenu.worktree.isDetached &&
                  !worktreeMenu.worktree.isMissing && (
                    <DropdownMenuItem
                      destructive
                      onClick={() => void pruneMergedWorktree(worktreeMenu.worktree)}
                    >
                      <Trash2 />{' '}
                      <ShortcutLabel text="Remove worktree and delete branch…" shortcutKey="p" />
                    </DropdownMenuItem>
                  )}
                <DropdownMenuItem destructive onClick={() => void removeWorktree(worktreeMenu.worktree)}>
                  {worktreeMenu.worktree.isMissing ? (
                    <>
                      <Eraser /> <ShortcutLabel text="Forget missing worktree" shortcutKey="f" />
                    </>
                  ) : (
                    <>
                      <Trash2 /> <ShortcutLabel text="Remove worktree…" shortcutKey="r" />
                    </>
                  )}
                </DropdownMenuItem>
                {worktreeMenu.worktree.branch && !worktreeMenu.worktree.isDetached && (
                  <DropdownMenuItem
                    destructive
                    onClick={() => {
                      const wt = worktreeMenu.worktree;
                      const branch = wt.branch as string;
                      void confirmDialog({
                        title: `Delete branch "${branch}"?`,
                        description: 'The worktree folder stays. Commits on this branch become unreachable unless merged.',
                        confirmLabel: 'Delete branch',
                        destructive: true,
                      }).then((ok) => {
                        if (ok) void act(`Delete branch ${branch}`, () => ipc.deleteBranch(path, branch, false), { kind: 'branchDelete', extra: { branch, oid: wt.headOid ?? '' } });
                      });
                    }}
                  >
                    <Trash2 /> <ShortcutLabel text="Delete branch" shortcutKey="d" /> {worktreeMenu.worktree.branch}…
                  </DropdownMenuItem>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {folderMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setFolderMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: folderMenu.x, top: folderMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{folderMenu.folder}/</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => selectFolderBranches(folderMenu.folder)}
            >
              <ListChecks /> Select branches in folder…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => void deleteFolderBranches(folderMenu.folder)}
            >
              <Trash2 /> Delete branches in folder…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {remoteMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setRemoteMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: remoteMenu.x, top: remoteMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{remoteMenu.remote.name}</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                const r = remoteMenu.remote;
                void act(`Fetch ${r.name}`, () => ipc.fetch(path, r.name, true, true));
              }}
            >
              <ArrowDownToLine /> <ShortcutLabel text="Fetch" shortcutKey="f" /> {remoteMenu.remote.name}
              <MenuShortcut id="git.fetch" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={remoteWebUrl(remoteMenu.remote.url) === null}
              onClick={() => {
                const url = remoteWebUrl(remoteMenu.remote.url);
                if (url) void openExternal(url);
              }}
            >
              <Globe /> <ShortcutLabel text="Open in browser" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const r = remoteMenu.remote;
                setRemoteForm({ original: r.name, name: r.name, url: r.url });
              }}
            >
              <Pencil /> <ShortcutLabel text="Edit remote…" shortcutKey="e" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => {
                const r = remoteMenu.remote;
                void confirmDialog({
                  title: `Remove remote "${r.name}"?`,
                  description:
                    'The remote and its remote-tracking branches are removed from this repository. Nothing is deleted on the server.',
                  confirmLabel: 'Remove remote',
                  destructive: true,
                }).then((ok) => {
                  if (ok) void act(`Remove ${r.name}`, () => ipc.remoteRemove(path, r.name));
                });
              }}
            >
              <Trash2 /> <ShortcutLabel text="Remove remote…" shortcutKey="r" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={remoteForm !== null} onOpenChange={(o) => !o && setRemoteForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{remoteForm?.original === null ? 'Add remote' : 'Edit remote'}</DialogTitle>
            <DialogDescription>
              {remoteForm?.original === null
                ? 'Name the remote and paste the URL. It is fetched right away so its branches appear.'
                : 'Rename the remote or point it at a different URL.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs text-muted">
              Name
              <Input
                value={remoteForm?.name ?? ''}
                onChange={(e) => setRemoteForm((s) => (s ? { ...s, name: e.target.value } : s))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitRemoteForm();
                }}
                placeholder="origin"
                autoFocus
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-muted">
              URL
              <Input
                value={remoteForm?.url ?? ''}
                onChange={(e) => setRemoteForm((s) => (s ? { ...s, url: e.target.value } : s))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitRemoteForm();
                }}
                placeholder="https://github.com/user/repo.git"
                className="font-mono"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRemoteForm(null)}>
              Cancel
            </Button>
            <Button
              disabled={savingRemote || !remoteForm?.name.trim() || !remoteForm?.url.trim()}
              onClick={() => void submitRemoteForm()}
            >
              {remoteForm?.original === null ? 'Add remote' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {branchMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setBranchMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: branchMenu.x, top: branchMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{branchMenu.branch.name}</DropdownMenuLabel>
            {branchMenuHeld ? (
              <DropdownMenuItem onClick={() => openWorktree(branchMenuHeld)}>
                <FolderTree /> <ShortcutLabel text="Switch to worktree" shortcutKey="s" /> {branchMenuHeld.name}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={branchMenu.branch.isHead}
                onClick={() =>
                  void act(`Checkout ${branchMenu.branch.name}`, () => ipc.checkout(path, branchMenu.branch.name), {
                    kind: 'checkout',
                  })
                }
              >
                <Check /> <ShortcutLabel text="Checkout" shortcutKey="c" />
              </DropdownMenuItem>
            )}
            {!branchMenu.branch.isHead && !branchMenuHeld && (
              <DropdownMenuItem onClick={() => openDialog('createWorktree', { branch: branchMenu.branch.name })}>
                <FolderTree /> <ShortcutLabel text="Open in new worktree…" shortcutKey="w" />
                <MenuShortcut id="git.worktree" />
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={branchMenu.branch.isHead}
              onClick={() =>
                void act(`Merge ${branchMenu.branch.name}`, () => ipc.merge(path, branchMenu.branch.name, true), {
                  kind: 'merge',
                })
              }
            >
              <GitMerge /> <ShortcutLabel text="Merge into current" shortcutKey="m" />
              <MenuShortcut id="git.mergeIntoCurrent" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={branchMenu.branch.isHead || !repo?.headBranch}
              onClick={() => {
                if (repo?.headBranch) useCompare.getState().openCompare(repo.headBranch, branchMenu.branch.name);
              }}
            >
              <GitCompareArrows /> <ShortcutLabel text="Compare with current…" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={branchMenu.branch.isHead || branchMenuFf !== true}
              onClick={() =>
                void act(`Fast-forward to ${branchMenu.branch.name}`, () => ipc.merge(path, branchMenu.branch.name, false), {
                  kind: 'merge',
                })
              }
            >
              <FastForward /> <ShortcutLabel text="Fast-forward current to this" shortcutKey="f" />
            </DropdownMenuItem>
            {!branchMenu.branch.isRemote && (
              <DropdownMenuItem
                disabled={branchMenu.branch.isHead}
                onClick={() =>
                  void act(`Rebase onto ${branchMenu.branch.name}`, () => ipc.rebase(path, branchMenu.branch.name), {
                    kind: 'rebase',
                  })
                }
              >
                <ListRestart /> <ShortcutLabel text="Rebase current onto this" shortcutKey="r" />
              </DropdownMenuItem>
            )}
            {!branchMenu.branch.isRemote && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!branchMenu.branch.upstream}
                  onClick={() =>
                    void act(`Pull ${branchMenu.branch.name}`, () => ipc.pullBranch(path, branchMenu.branch.name))
                  }
                >
                  <ArrowDownToLine /> <ShortcutLabel text="Pull" shortcutKey="u" />
                  {branchMenu.branch.behind > 0 && <Badge tone="info">↓{capCount(branchMenu.branch.behind)}</Badge>}
                  <MenuShortcut id="git.pull" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    void act(`Push ${branchMenu.branch.name}`, () =>
                      ipc.push(path, remotes[0]?.name ?? 'origin', false, false, true, branchMenu.branch.name),
                    )
                  }
                >
                  <ArrowUpFromLine /> <ShortcutLabel text="Push" shortcutKey="p" />
                  {branchMenu.branch.ahead > 0 && <Badge tone="primary">↑{capCount(branchMenu.branch.ahead)}</Badge>}
                  <MenuShortcut id="git.push" />
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openDialog('createBranch', branchMenu.branch.targetOid)}>
              <GitBranchPlus /> <ShortcutLabel text="Create branch here…" shortcutKey="b" />
              <MenuShortcut id="git.branch" />
            </DropdownMenuItem>
            {!branchMenu.branch.isRemote && (
              <DropdownMenuItem onClick={() => openDialog('rename', branchMenu.branch.name)}>
                <Pencil /> <ShortcutLabel text="Rename…" shortcutKey="n" />
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={branchMenu.branch.isHead}
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => void resetCurrentToBranch('soft', branchMenu.branch)}
            >
              <RotateCcw /> <ShortcutLabel text="Reset current to this (soft)" shortcutIndex={0} />
              <MenuShortcut id="git.resetSoft" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={branchMenu.branch.isHead}
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => void resetCurrentToBranch('mixed', branchMenu.branch)}
            >
              <RotateCcw /> <ShortcutLabel text="Reset current to this (mixed)" shortcutIndex={0} />
              <MenuShortcut id="git.resetMixed" />
            </DropdownMenuItem>
            <DropdownMenuItem
              destructive
              disabled={branchMenu.branch.isHead}
              className={resetChordArmed ? 'bg-surface-raised' : undefined}
              onClick={() => void resetCurrentToBranch('hard', branchMenu.branch)}
            >
              <RotateCcw /> <ShortcutLabel text="Reset current to this (hard)" shortcutIndex={0} />
              <MenuShortcut id="git.resetHard" />
            </DropdownMenuItem>
            <DropdownMenuItem
              destructive
              disabled={branchMenu.branch.isHead}
              onClick={() => openDeleteDialog(branchMenu.branch)}
            >
              <Trash2 />{' '}
              <ShortcutLabel
                text={branchMenu.branch.isRemote ? 'Delete remote branch…' : 'Delete…'}
                shortcutKey="d"
              />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={deleteDialog !== null} onOpenChange={(o) => !o && setDeleteDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="max-w-full">
              <span className="block truncate font-mono">{deleteDialog?.branch.name}</span>
            </DialogTitle>
            <DialogDescription>
              {deleteDialog?.branch.isRemote
                ? 'Delete this branch on the remote? It cannot be undone.'
                : 'Choose what to delete. Remote deletes cannot be undone.'}
            </DialogDescription>
          </DialogHeader>
          {deleteDialog && !deleteDialog.branch.isRemote && (
            <div className="flex flex-col gap-2 py-1">
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-surface-raised">
                <Checkbox checked={deleteLocal} onCheckedChange={(v) => setDeleteLocal(v === true)} />
                <span className="min-w-0 flex-1 truncate">Local branch</span>
                <span className="font-mono text-xs text-faint">{deleteDialog.branch.name}</span>
              </label>
              {remoteCounterparts(deleteDialog.branch.name).map((c) => (
                <label
                  key={`${c.remote}/${c.short}`}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-surface-raised"
                >
                  <Checkbox
                    checked={deleteRemote}
                    onCheckedChange={(v) => setDeleteRemote(v === true)}
                  />
                  <span className="min-w-0 flex-1 truncate">Remote branch</span>
                  <span className="font-mono text-xs text-faint">
                    {c.short} on {c.remote}
                  </span>
                </label>
              ))}
              {remoteCounterparts(deleteDialog.branch.name).length === 0 && (
                <p className="px-2 text-xs text-faint">No remote branch found for this name.</p>
              )}
            </div>
          )}
          {deleteDialog?.branch.isRemote && (
            <p className="rounded-md border border-border-subtle bg-surface-raised px-2 py-1.5 font-mono text-xs [overflow-wrap:anywhere]">
              {deleteDialog.branch.name}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!deleteLocal && !deleteRemote}
              onClick={() => void runDeleteDialog()}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BranchCleanupDialog
        path={path}
        scope={cleanupScope}
        onClose={() => setCleanupScope(null)}
        onDone={() => {
          setCleanupScope(null);
          void refreshAll();
        }}
      />

      <BranchDropDialog
        drop={dropAction}
        headBranch={repo?.headBranch ?? null}
        onClose={() => setDropAction(null)}
        onSelect={(action) => void handleDropSelect(action)}
      />

      {sectionMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setSectionMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: sectionMenu.x, top: sectionMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            {sectionMenu.sectionId && (
              <>
                <DropdownMenuItem
                  onClick={() => {
                    setSidebarElement(sectionMenu.sectionId!, false);
                    setSectionMenu(null);
                  }}
                >
                  <EyeOff />
                  <span>Hide &ldquo;{SIDEBAR_ELEMENT_LABELS[sectionMenu.sectionId]}&rdquo;</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={orderedSectionIds.indexOf(sectionMenu.sectionId) <= 0}
                  onClick={() => {
                    const idx = orderedSectionIds.indexOf(sectionMenu.sectionId!);
                    if (idx > 0) {
                      setSidebarSectionOrder(moveIdInOrder(orderedSectionIds, sectionMenu.sectionId!, orderedSectionIds[idx - 1], 'before'));
                    }
                    setSectionMenu(null);
                  }}
                >
                  <ArrowUp />
                  <span>Move up</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={
                    orderedSectionIds.indexOf(sectionMenu.sectionId) < 0 ||
                    orderedSectionIds.indexOf(sectionMenu.sectionId) >= orderedSectionIds.length - 1
                  }
                  onClick={() => {
                    const idx = orderedSectionIds.indexOf(sectionMenu.sectionId!);
                    if (idx >= 0 && idx < orderedSectionIds.length - 1) {
                      setSidebarSectionOrder(moveIdInOrder(orderedSectionIds, sectionMenu.sectionId!, orderedSectionIds[idx + 1], 'after'));
                    }
                    setSectionMenu(null);
                  }}
                >
                  <ArrowDown />
                  <span>Move down</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuLabel>Sidebar elements</DropdownMenuLabel>
            {SIDEBAR_SECTIONS.map((key) => (
              <DropdownMenuCheckboxItem
                key={key}
                checked={sidebarElements[key]}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(checked) => setSidebarElement(key, checked === true)}
              >
                {SIDEBAR_ELEMENT_LABELS[key]}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={sidebarElements.filter}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(checked) => setSidebarElement('filter', checked === true)}
            >
              {SIDEBAR_ELEMENT_LABELS.filter}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                resetSidebarElements();
                resetSidebarSectionOrder();
                setSectionMenu(null);
              }}
            >
              <RotateCcw />
              <span>Reset to defaults</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </aside>
  );
}
