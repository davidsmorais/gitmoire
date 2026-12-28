import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { basename } from '@/shared/utils';
import { clampAuthorWidth, clampGraphWidth, clampRefsWidth } from '@/features/graph/laneGeometry';
import { groupWorktreeTab, regroupWorktreeTabs } from '@/features/repository/worktreeTabOrder';
import { useClosedTabs } from './closedTabs';

export type DiffViewMode = 'inline' | 'split';

export interface GraphColumns {
  refs: boolean;
  author: boolean;
  message: boolean;
  hash: boolean;
  date: boolean;
}

export const DEFAULT_GRAPH_COLUMNS: GraphColumns = {
  refs: true,
  author: true,
  message: true,
  hash: true,
  date: true,
};

export interface SidebarElementsVisibility {
  branches: boolean;
  changes: boolean;
  agents: boolean;
  worktrees: boolean;
  pullRequests: boolean;
  issues: boolean;
  remotes: boolean;
  tags: boolean;
  stashes: boolean;
  submodules: boolean;
  filter: boolean;
}

export const DEFAULT_SIDEBAR_ELEMENTS: SidebarElementsVisibility = {
  branches: true,
  changes: true,
  agents: true,
  worktrees: true,
  pullRequests: true,
  issues: true,
  remotes: true,
  tags: true,
  stashes: true,
  submodules: true,
  filter: true,
};

export type SidebarSectionPlacement = 'before' | 'after';

export function orderedIds<T extends string>(
  canonical: readonly T[],
  stored: readonly string[] | undefined,
): T[] {
  const known = new Set<string>(canonical);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of stored ?? []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id as T);
    }
  }
  for (const id of canonical) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export function moveIdInOrder<T extends string>(
  order: readonly T[],
  id: T,
  targetId: T,
  placement: SidebarSectionPlacement,
): T[] {
  if (id === targetId) return [...order];
  const ids = order.filter((x) => x !== id);
  const targetIdx = ids.indexOf(targetId);
  if (targetIdx < 0) return [...order];
  ids.splice(placement === 'before' ? targetIdx : targetIdx + 1, 0, id);
  return ids;
}

export const SIDEBAR_ELEMENT_LABELS: Record<keyof SidebarElementsVisibility, string> = {
  branches: 'Branches',
  changes: 'Changes',
  agents: 'Agents',
  worktrees: 'Worktrees',
  pullRequests: 'Pull requests',
  issues: 'Issues',
  remotes: 'Remotes',
  tags: 'Tags',
  stashes: 'Stashes',
  submodules: 'Submodules',
  filter: 'Filter refs bar',
};

export type DialogKind =
  | 'clone'
  | 'createBranch'
  | 'createTag'
  | 'addSubmodule'
  | 'createStash'
  | 'stashBranch'
  | 'stashRename'
  | 'settings'
  | 'rename'
  | 'interactiveRebase'
  | 'createPullRequest'
  | 'cherryPick'
  | 'createWorktree'
  | 'manageWorktrees'
  | 'reset'
  | 'mergePicker'
  | 'editCommitMessage'
  | 'openRepo'
  | 'addAgent'
  | 'orchestrator'
  | 'battleplan'
  | null;

export type PaletteMode = 'commands' | 'fileHistory' | 'blame' | 'openFile' | 'theme' | 'quickCommits';

export interface ResetPending {
  mode: 'soft' | 'mixed' | 'hard';
}

export type MergePickerDirection = 'intoCurrent' | 'intoTarget';

export interface MergePickerPreset {
  direction: MergePickerDirection;
}

export interface CenterDiffTarget {
  path: string;
  staged?: boolean;
  oid?: string;
  oldPath?: string | null;
}

export type CenterTabKind = 'editor' | 'diff' | 'history';

export interface CenterTab {
  id: string;
  kind: CenterTabKind;
  title: string;
  file?: string;
  target?: CenterDiffTarget;
}

export const tabIdForEditor = (file: string) => `editor:${file}`;
export const tabIdForDiff = (target: CenterDiffTarget) =>
  `diff:${target.oid ?? 'wc'}:${target.staged ? '1' : '0'}:${target.path}`;
export const tabIdForHistory = (file: string) => `history:${file}`;

export interface InteractiveRebasePreset {
  baseOid: string;
  squashOids?: string[];
  dropOids?: string[];
  autosquash?: boolean;
}

export interface EditCommitMessagePreset {
  oid: string;
}

export interface CherryPickPreset {
  oids: string[];
}

export interface CreateWorktreePreset {
  branch?: string;
  oid?: string;
  linearIssueId?: string;
  forgeIssueNumber?: number;
}

export interface AddAgentPreset {
  replaceTabId: string;
}

export interface OrchestratorPreset {
  issue: { kind: 'linear' | 'forge'; id: string };
}

export interface StashPreset {
  paths: string[];
}

export interface StashBranchPreset {
  index: number;
  oid: string;
  message: string;
}

export interface StashRenamePreset {
  index: number;
  message: string;
}

export interface FileHistoryPreset {
  pane: 'blame';
  rev: string | null;
}

export interface ClonePreset {
  url: string;
  into: string;
  branch?: string;
}

export interface SettingsPreset {
  section: 'appearance' | 'git' | 'incantations' | 'worktrees' | 'accounts' | 'ai' | 'issues' | 'linear' | 'shortcuts' | 'hooks' | 'actions' | 'updates';
  focusSearch?: boolean;
}

export type DialogContext =
  | string
  | SettingsPreset
  | InteractiveRebasePreset
  | EditCommitMessagePreset
  | CherryPickPreset
  | CreateWorktreePreset
  | AddAgentPreset
  | OrchestratorPreset
  | StashPreset
  | StashBranchPreset
  | StashRenamePreset
  | ClonePreset
  | MergePickerPreset
  | null;

interface UiState {
  sidebarOpen: boolean;
  sidebarHiddenForDiff: boolean;
  terminalOpen: boolean;
  paletteOpen: boolean;
  paletteInitialMode: PaletteMode;
  dialog: DialogKind;
  dialogContext: DialogContext;
  resetPending: ResetPending | null;
  diffView: DiffViewMode;
  wordDiff: boolean;
  ignoreWhitespace: boolean;
  fullFileDiff: boolean;
  wrapLines: boolean;
  selectedFile: { path: string; staged: boolean } | null;
  centerDiff: CenterDiffTarget | null;
  centerEditor: string | null;
  centerFileHistory: string | null;
  centerTabs: CenterTab[];
  activeCenterTabId: string;
  fileHistoryPreset: FileHistoryPreset | null;
  conflictFile: string | null;
  repoTabs: string[];
  worktreeTabs: string[];
  worktreeMainPaths: Record<string, string>;
  collapsedRepoTabGroups: Record<string, boolean>;
  fileTree: boolean;
  fileFilterOpen: boolean;
  fileFilterFocusSeq: number;
  showIgnoredFiles: boolean;
  inspectorFocusSeq: number;
  graphFocusSeq: number;
  commitFocusSeq: number;
  sidebarSections: Record<string, boolean>;
  sidebarSectionOrder: string[];
  sidebarCollapseEpoch: number;
  sidebarElements: SidebarElementsVisibility;
  inspectorOpen: boolean;
  inspectorSections: Record<string, boolean>;
  fileExplorerFocusSeq: number;
  commitBoxHeight: number | null;
  graphColumns: GraphColumns;
  graphTail: boolean;
  graphWidth: number | null;
  refsWidth: number | null;
  authorWidth: number | null;
  agentTabsGroupOpen: boolean;
  dockTerminalsGroupOpen: boolean;

  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleTerminal: () => void;
  setPaletteOpen: (open: boolean) => void;
  openPalette: (mode?: PaletteMode) => void;
  openDialog: (dialog: DialogKind, context?: DialogContext) => void;
  closeDialog: () => void;
  setResetPending: (pending: ResetPending | null) => void;
  setDiffView: (mode: DiffViewMode) => void;
  setWordDiff: (on: boolean) => void;
  setIgnoreWhitespace: (on: boolean) => void;
  setFullFileDiff: (on: boolean) => void;
  setWrapLines: (on: boolean) => void;
  selectFile: (file: { path: string; staged: boolean } | null) => void;
  openEditorTab: (file: string) => void;
  openDiffTab: (target: CenterDiffTarget) => void;
  openHistoryTab: (file: string, preset?: FileHistoryPreset | null) => void;
  setActiveCenterTab: (id: string) => void;
  closeCenterTab: (id: string) => void;
  closeAllCenterTabs: () => void;
  closeOtherCenterTabs: (keepId: string) => void;
  moveCenterTab: (fromId: string, toId: string) => void;
  cycleCenterTab: (direction: 1 | -1) => void;
  openCenterDiff: (target: CenterDiffTarget) => void;
  closeCenterDiff: () => void;
  openEditor: (file: string) => void;
  closeEditor: () => void;
  openFileHistory: (file: string) => void;
  closeFileHistory: () => void;
  openBlame: (file: string, rev?: string | null) => void;
  clearFileHistoryPreset: () => void;
  openConflict: (file: string | null) => void;
  addRepoTab: (path: string) => void;
  closeRepoTab: (path: string) => void;
  moveRepoTab: (from: string, to: string) => void;
  markWorktreeTab: (path: string, isWorktree: boolean, mainPath?: string | null) => void;
  toggleRepoTabGroupCollapsed: (groupId: string) => void;
  setSidebarSection: (id: string, open: boolean) => void;
  collapseSidebarSections: (ids: readonly string[]) => void;
  setSidebarSectionOrder: (order: string[]) => void;
  resetSidebarSectionOrder: () => void;
  setSidebarElement: (element: keyof SidebarElementsVisibility, on: boolean) => void;
  toggleSidebarElement: (element: keyof SidebarElementsVisibility) => void;
  resetSidebarElements: () => void;
  toggleInspector: () => void;
  setInspectorSection: (id: string, open: boolean) => void;
  toggleFileExplorer: () => void;
  focusFileExplorer: () => void;
  setCommitBoxHeight: (height: number | null) => void;
  setGraphColumn: (column: keyof GraphColumns, on: boolean) => void;
  setGraphTail: (on: boolean) => void;
  setGraphWidth: (width: number | null) => void;
  setRefsWidth: (width: number | null) => void;
  setAuthorWidth: (width: number | null) => void;
  toggleAgentTabsGroup: () => void;
  toggleDockTerminalsGroup: () => void;
  setFileTree: (on: boolean) => void;
  setFileFilterOpen: (open: boolean) => void;
  setShowIgnoredFiles: (on: boolean) => void;
  focusInspector: () => void;
  focusGraph: () => void;
  focusCommit: () => void;
}

export const sidebarVisible = (s: UiState) => s.sidebarOpen && !s.sidebarHiddenForDiff;

export const INSPECTOR_SECTIONS = ['files', 'changes', 'scripts'] as const;

export const inspectorSectionOpen = (s: UiState, id: (typeof INSPECTOR_SECTIONS)[number]) =>
  s.inspectorSections[id] ?? true;

export const focusRequests = { inspectorConsumed: 0 };

let dialogReturnFocus: HTMLElement | null = null;

const captureDialogFocus = () => {
  const active = document.activeElement;
  dialogReturnFocus = active instanceof HTMLElement ? active : null;
};

const restoreDialogFocus = () => {
  const target = dialogReturnFocus;
  dialogReturnFocus = null;
  if (target && document.contains(target)) {
    requestAnimationFrame(() => target.focus());
  }
};

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
  sidebarHiddenForDiff: false,
  terminalOpen: false,
  paletteOpen: false,
  paletteInitialMode: 'commands',
  dialog: null,
  dialogContext: null,
  resetPending: null,
  diffView: 'inline',
  wordDiff: true,
  ignoreWhitespace: false,
  fullFileDiff: false,
  wrapLines: false,
  selectedFile: null,
  centerDiff: null,
  centerEditor: null,
  centerFileHistory: null,
  centerTabs: [],
  activeCenterTabId: 'graph',
  fileHistoryPreset: null,
  conflictFile: null,
  repoTabs: [],
  worktreeTabs: [],
  worktreeMainPaths: {},
  collapsedRepoTabGroups: {},
  fileTree: false,
  fileFilterOpen: false,
  fileFilterFocusSeq: 0,
  showIgnoredFiles: false,
  inspectorFocusSeq: 0,
  graphFocusSeq: 0,
  commitFocusSeq: 0,
  sidebarSections: {},
  sidebarSectionOrder: [],
  sidebarCollapseEpoch: 0,
  sidebarElements: DEFAULT_SIDEBAR_ELEMENTS,
  inspectorOpen: true,
  inspectorSections: {},
  fileExplorerFocusSeq: 0,
  commitBoxHeight: null,
  graphColumns: DEFAULT_GRAPH_COLUMNS,
  graphTail: true,
  graphWidth: null,
  refsWidth: null,
  authorWidth: null,
  agentTabsGroupOpen: true,
  dockTerminalsGroupOpen: true,

  toggleSidebar: () =>
    set((s) =>
      s.centerDiff
        ? { centerDiff: null, sidebarHiddenForDiff: false, sidebarOpen: true }
        : { sidebarOpen: !s.sidebarOpen },
    ),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleTerminal: () => set((s) => ({ terminalOpen: !s.terminalOpen })),
  setPaletteOpen: (paletteOpen) =>
    set(paletteOpen ? { paletteOpen, paletteInitialMode: 'commands' } : { paletteOpen }),
  openPalette: (mode = 'commands') => set({ paletteOpen: true, paletteInitialMode: mode }),
  openDialog: (dialog, context = null) => {
    captureDialogFocus();
    set({ dialog, dialogContext: context });
  },
  closeDialog: () => {
    set({ dialog: null, dialogContext: null });
    restoreDialogFocus();
  },
  setResetPending: (resetPending) => set({ resetPending }),
  setDiffView: (diffView) => set({ diffView }),
  setWordDiff: (wordDiff) => set({ wordDiff }),
  setIgnoreWhitespace: (ignoreWhitespace) => set({ ignoreWhitespace }),
  setFullFileDiff: (fullFileDiff) => set({ fullFileDiff }),
  setWrapLines: (wrapLines) => set({ wrapLines }),
  selectFile: (selectedFile) => set({ selectedFile }),
  openEditorTab: (file) => {
    const id = tabIdForEditor(file);
    set((s) => {
      const exists = s.centerTabs.some((t) => t.id === id);
      const centerTabs = exists
        ? s.centerTabs
        : [...s.centerTabs, { id, kind: 'editor' as const, file, title: basename(file) }];
      return {
        centerTabs,
        activeCenterTabId: id,
        centerEditor: file,
        centerDiff: null,
        centerFileHistory: null,
        sidebarHiddenForDiff: false,
      };
    });
  },
  openDiffTab: (target) => {
    const id = tabIdForDiff(target);
    set((s) => {
      const exists = s.centerTabs.some((t) => t.id === id);
      const centerTabs = exists
        ? s.centerTabs
        : [...s.centerTabs, { id, kind: 'diff' as const, target, title: basename(target.path) }];
      return {
        centerTabs,
        activeCenterTabId: id,
        centerDiff: target,
        centerEditor: null,
        centerFileHistory: null,
        sidebarHiddenForDiff: true,
      };
    });
  },
  openHistoryTab: (file, preset = null) => {
    const id = tabIdForHistory(file);
    set((s) => {
      const exists = s.centerTabs.some((t) => t.id === id);
      const centerTabs = exists
        ? s.centerTabs
        : [...s.centerTabs, { id, kind: 'history' as const, file, title: basename(file) }];
      return {
        centerTabs,
        activeCenterTabId: id,
        centerFileHistory: file,
        fileHistoryPreset: preset,
        centerEditor: null,
        centerDiff: null,
        sidebarHiddenForDiff: false,
      };
    });
  },
  setActiveCenterTab: (id) =>
    set((s) => {
      if (id === 'graph') {
        return {
          activeCenterTabId: 'graph',
          centerEditor: null,
          centerDiff: null,
          centerFileHistory: null,
          sidebarHiddenForDiff: false,
        };
      }
      const tab = s.centerTabs.find((t) => t.id === id);
      if (!tab) return s;
      return {
        activeCenterTabId: id,
        centerEditor: tab.kind === 'editor' ? tab.file ?? null : null,
        centerDiff: tab.kind === 'diff' ? tab.target ?? null : null,
        centerFileHistory: tab.kind === 'history' ? tab.file ?? null : null,
        sidebarHiddenForDiff: tab.kind === 'diff',
      };
    }),
  closeCenterTab: (id) => {
    const current = useUi.getState();
    const closingIdx = current.centerTabs.findIndex((t) => t.id === id);
    if (closingIdx >= 0) {
      const tab = current.centerTabs[closingIdx];
      useClosedTabs.getState().push({
        kind: 'center',
        repoPath: useClosedTabs.getState().contextRepoPath,
        tab: tab.target ? { ...tab, target: { ...tab.target } } : { ...tab },
        index: closingIdx,
        preset: tab.kind === 'history' ? current.fileHistoryPreset : null,
      });
    }
    set((s) => {
      const idx = s.centerTabs.findIndex((t) => t.id === id);
      if (idx < 0) return s;
      const centerTabs = s.centerTabs.filter((t) => t.id !== id);
      if (s.activeCenterTabId !== id) {
        return { centerTabs };
      }
      if (centerTabs.length === 0) {
        return {
          centerTabs: [],
          activeCenterTabId: 'graph',
          centerEditor: null,
          centerDiff: null,
          centerFileHistory: null,
          fileHistoryPreset: null,
          sidebarHiddenForDiff: false,
        };
      }
      const nextIdx = Math.min(idx, centerTabs.length - 1);
      const nextTab = centerTabs[nextIdx];
      return {
        centerTabs,
        activeCenterTabId: nextTab.id,
        centerEditor: nextTab.kind === 'editor' ? nextTab.file ?? null : null,
        centerDiff: nextTab.kind === 'diff' ? nextTab.target ?? null : null,
        centerFileHistory: nextTab.kind === 'history' ? nextTab.file ?? null : null,
        sidebarHiddenForDiff: nextTab.kind === 'diff',
      };
    });
  },
  closeAllCenterTabs: () =>
    set({
      centerTabs: [],
      activeCenterTabId: 'graph',
      centerEditor: null,
      centerDiff: null,
      centerFileHistory: null,
      fileHistoryPreset: null,
      sidebarHiddenForDiff: false,
    }),
  closeOtherCenterTabs: (keepId) =>
    set((s) => {
      const tab = s.centerTabs.find((t) => t.id === keepId);
      if (!tab) return s;
      return {
        centerTabs: [tab],
        activeCenterTabId: keepId,
        centerEditor: tab.kind === 'editor' ? tab.file ?? null : null,
        centerDiff: tab.kind === 'diff' ? tab.target ?? null : null,
        centerFileHistory: tab.kind === 'history' ? tab.file ?? null : null,
        sidebarHiddenForDiff: tab.kind === 'diff',
      };
    }),
  moveCenterTab: (fromId, toId) =>
    set((s) => {
      const fromIdx = s.centerTabs.findIndex((t) => t.id === fromId);
      const toIdx = s.centerTabs.findIndex((t) => t.id === toId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return s;
      const centerTabs = [...s.centerTabs];
      const [moved] = centerTabs.splice(fromIdx, 1);
      centerTabs.splice(toIdx, 0, moved);
      return { centerTabs };
    }),
  cycleCenterTab: (direction) => {
    const s = useUi.getState();
    if (s.centerTabs.length === 0) return;
    const tabIds = ['graph', ...s.centerTabs.map((t) => t.id)];
    let currentIdx = tabIds.indexOf(s.activeCenterTabId);
    if (currentIdx < 0) {
      if (s.centerEditor) {
        currentIdx = tabIds.indexOf(tabIdForEditor(s.centerEditor));
      } else if (s.centerDiff) {
        currentIdx = tabIds.indexOf(tabIdForDiff(s.centerDiff));
      } else if (s.centerFileHistory) {
        currentIdx = tabIds.indexOf(tabIdForHistory(s.centerFileHistory));
      }
    }
    const activeIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = (activeIdx + direction + tabIds.length) % tabIds.length;
    s.setActiveCenterTab(tabIds[nextIdx]);
  },
  openCenterDiff: (target) => {
    useUi.getState().openDiffTab(target);
  },
  closeCenterDiff: () => {
    const s = useUi.getState();
    const diffTab = s.centerTabs.find((t) => t.id === s.activeCenterTabId && t.kind === 'diff');
    if (diffTab) s.closeCenterTab(diffTab.id);
    else set({ centerDiff: null, sidebarHiddenForDiff: false });
  },
  openEditor: (file) => {
    useUi.getState().openEditorTab(file);
  },
  closeEditor: () => {
    const s = useUi.getState();
    const edTab = s.centerTabs.find((t) => t.id === s.activeCenterTabId && t.kind === 'editor');
    if (edTab) s.closeCenterTab(edTab.id);
    else set({ centerEditor: null });
  },
  openFileHistory: (file) => {
    useUi.getState().openHistoryTab(file);
  },
  closeFileHistory: () => {
    const s = useUi.getState();
    const hTab = s.centerTabs.find((t) => t.id === s.activeCenterTabId && t.kind === 'history');
    if (hTab) s.closeCenterTab(hTab.id);
    else set({ centerFileHistory: null, fileHistoryPreset: null });
  },
  openBlame: (file, rev = null) => {
    useUi.getState().openHistoryTab(file, { pane: 'blame', rev });
  },
  clearFileHistoryPreset: () => set({ fileHistoryPreset: null }),
  openConflict: (conflictFile) => set({ conflictFile }),
  addRepoTab: (path) =>
    set((s) => (s.repoTabs.includes(path) ? s : { repoTabs: [...s.repoTabs, path] })),
  closeRepoTab: (path) =>
    set((s) => ({
      repoTabs: s.repoTabs.filter((t) => t !== path),
      worktreeTabs: s.worktreeTabs.filter((t) => t !== path),
    })),
  moveRepoTab: (from, to) =>
    set((s) => {
      const fromIdx = s.repoTabs.indexOf(from);
      const toIdx = s.repoTabs.indexOf(to);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return s;
      const repoTabs = [...s.repoTabs];
      repoTabs.splice(fromIdx, 1);
      repoTabs.splice(toIdx, 0, from);
      return { repoTabs };
    }),
  markWorktreeTab: (path, isWorktree, mainPath = null) =>
    set((s) => {
      const has = s.worktreeTabs.includes(path);
      const worktreeMainPaths = { ...s.worktreeMainPaths };
      if (isWorktree && mainPath) worktreeMainPaths[path] = mainPath;
      else delete worktreeMainPaths[path];
      if (has === isWorktree && worktreeMainPaths[path] === s.worktreeMainPaths[path]) return s;
      return {
        worktreeTabs: isWorktree ? [...s.worktreeTabs, path] : s.worktreeTabs.filter((t) => t !== path),
        worktreeMainPaths,
        repoTabs:
          isWorktree && mainPath
            ? groupWorktreeTab(s.repoTabs, path, mainPath, worktreeMainPaths)
            : s.repoTabs,
      };
    }),
  toggleRepoTabGroupCollapsed: (groupId) =>
    set((s) => ({
      collapsedRepoTabGroups: {
        ...s.collapsedRepoTabGroups,
        [groupId]: !s.collapsedRepoTabGroups[groupId],
      },
    })),
  setSidebarSection: (id, open) =>
    set((s) => (s.sidebarSections[id] === open ? s : { sidebarSections: { ...s.sidebarSections, [id]: open } })),
  collapseSidebarSections: (ids) =>
    set((s) => ({
      sidebarSections: { ...s.sidebarSections, ...Object.fromEntries(ids.map((id) => [id, false])) },
      sidebarCollapseEpoch: s.sidebarCollapseEpoch + 1,
    })),
  setSidebarSectionOrder: (sidebarSectionOrder) => set({ sidebarSectionOrder }),
  resetSidebarSectionOrder: () => set({ sidebarSectionOrder: [] }),
  setSidebarElement: (element, on) =>
    set((s) => ({ sidebarElements: { ...s.sidebarElements, [element]: on } })),
  toggleSidebarElement: (element) =>
    set((s) => ({ sidebarElements: { ...s.sidebarElements, [element]: !s.sidebarElements[element] } })),
  resetSidebarElements: () => set({ sidebarElements: DEFAULT_SIDEBAR_ELEMENTS }),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  setInspectorSection: (id, open) =>
    set((s) => (s.inspectorSections[id] === open ? s : { inspectorSections: { ...s.inspectorSections, [id]: open } })),
  toggleFileExplorer: () =>
    set((s) => {
      const open = s.inspectorSections.files ?? true;
      if (open) return { inspectorSections: { ...s.inspectorSections, files: false } };
      return {
        inspectorOpen: true,
        inspectorSections: { ...s.inspectorSections, files: true },
        fileExplorerFocusSeq: s.fileExplorerFocusSeq + 1,
      };
    }),
  focusFileExplorer: () =>
    set((s) => ({ inspectorOpen: true, fileExplorerFocusSeq: s.fileExplorerFocusSeq + 1 })),
  setCommitBoxHeight: (commitBoxHeight) => set({ commitBoxHeight }),
  setGraphColumn: (column, on) =>
    set((s) => ({ graphColumns: { ...s.graphColumns, [column]: on } })),
  setGraphTail: (graphTail) => set({ graphTail }),
  setGraphWidth: (width) => set({ graphWidth: width === null ? null : clampGraphWidth(width) }),
  setRefsWidth: (width) => set({ refsWidth: width === null ? null : clampRefsWidth(width) }),
  setAuthorWidth: (width) => set({ authorWidth: width === null ? null : clampAuthorWidth(width) }),
  toggleAgentTabsGroup: () => set((s) => ({ agentTabsGroupOpen: !s.agentTabsGroupOpen })),
  toggleDockTerminalsGroup: () =>
    set((s) => ({ dockTerminalsGroupOpen: !s.dockTerminalsGroupOpen })),
  setFileTree: (fileTree) => set({ fileTree }),
  setShowIgnoredFiles: (showIgnoredFiles) => set({ showIgnoredFiles }),
  focusInspector: () => set((s) => ({ inspectorFocusSeq: s.inspectorFocusSeq + 1 })),
  focusGraph: () => set((s) => ({ graphFocusSeq: s.graphFocusSeq + 1 })),
  focusCommit: () => set((s) => ({ commitFocusSeq: s.commitFocusSeq + 1 })),
  setFileFilterOpen: (fileFilterOpen) =>
    set((s) => ({ fileFilterOpen, fileFilterFocusSeq: fileFilterOpen ? s.fileFilterFocusSeq + 1 : s.fileFilterFocusSeq })),
    }),
    {
      name: 'gitmoire-ui',
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<UiState>;
        const worktreeMainPaths = saved.worktreeMainPaths ?? {};
        return {
          ...current,
          ...saved,
          repoTabs: regroupWorktreeTabs(saved.repoTabs ?? current.repoTabs, worktreeMainPaths),
          graphColumns: { ...DEFAULT_GRAPH_COLUMNS, ...(saved.graphColumns ?? {}) },
          sidebarElements: { ...DEFAULT_SIDEBAR_ELEMENTS, ...(saved.sidebarElements ?? {}) },
          sidebarSectionOrder: Array.isArray(saved.sidebarSectionOrder)
            ? Array.from(new Set(saved.sidebarSectionOrder.filter((id) => typeof id === 'string')))
            : [],
        };
      },
      partialize: (state) => ({
        sidebarOpen: state.sidebarOpen,
        diffView: state.diffView,
        wordDiff: state.wordDiff,
        ignoreWhitespace: state.ignoreWhitespace,
        fullFileDiff: state.fullFileDiff,
        wrapLines: state.wrapLines,
        repoTabs: state.repoTabs,
        worktreeTabs: state.worktreeTabs,
        worktreeMainPaths: state.worktreeMainPaths,
        collapsedRepoTabGroups: state.collapsedRepoTabGroups,
        fileTree: state.fileTree,
        showIgnoredFiles: state.showIgnoredFiles,
        sidebarSections: state.sidebarSections,
        sidebarSectionOrder: state.sidebarSectionOrder,
        sidebarElements: state.sidebarElements,
        inspectorOpen: state.inspectorOpen,
        inspectorSections: state.inspectorSections,
        commitBoxHeight: state.commitBoxHeight,
        graphColumns: state.graphColumns,
        graphTail: state.graphTail,
        graphWidth: state.graphWidth,
        refsWidth: state.refsWidth,
        authorWidth: state.authorWidth,
        agentTabsGroupOpen: state.agentTabsGroupOpen,
        dockTerminalsGroupOpen: state.dockTerminalsGroupOpen,
      }),
    },
  ),
);
