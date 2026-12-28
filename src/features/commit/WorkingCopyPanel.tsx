import { celebrateCommit } from '@/shared/easterEggs';
import { failToast, errorMessage, EMPTY, DONE } from '@/shared/copy';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { AlertTriangle, Archive, Bot, BookmarkPlus, Code, Copy, ExternalLink, EyeOff, Folder, FolderOpen, History, Layers, UserRoundSearch, Maximize2, Minus, Pencil, Plus, SearchCheck, Sparkles, Trash2, Undo2, Users, X } from 'lucide-react';
import type { BatchCommit, FileStatus, WorkUnitFile } from '@darkmagicstudios/core';
import { aiCapabilities, applyCommitPrefix, buildStagedReviewSignature, filterFiles, hasCommittedHistory, hashText, isAiAbortError, PROJECT_REVIEW_FILE, joinCommitMessage, parseCoAuthors, renderCommitPrefix, setCoAuthors, splitCommitMessage } from '@darkmagicstudios/core';
import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Spinner,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { jumpActiveChange } from '@/features/diff/changeJump';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { focusRequests, useUi } from '@/features/ui/store';
import { aiConfigured, getAiProvider } from '@/features/ai/client';
import { openReviewStart } from '@/features/review/store';
import { AiText } from '@/features/ai/AiText';
import { AiResultDialog } from '@/features/ai/AiResultDialog';
import { useAiWork } from '@/features/ai/workStore';
import { useSettings } from '@/features/settings/store';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { openInEditor, preferredEditor, useEditors } from '@/features/settings/editors';
import { captureDiscardUndo, useUndo } from '@/features/history/undoStore';
import { abortMergeFlow } from '@/features/repository/merge';
import { useCommitDraft } from './draftStore';
import { CommitPrefixPicker, type CommitPrefixPickerHandle } from './CommitPrefixPicker';
import { AtomicCommitsDialog } from './AtomicCommitsDialog';
import { HookFailedDialog } from '@/components/HookFailedDialog';
import { populateAmendMessage, requestDiscardAllUnstaged, stageAllChanges } from './workingCopyActions';
import { confirmDialog, confirmGuarded } from '@/components/confirm';
import { addToGitignore, ignoreChoicesFor } from './ignoreActions';
import { CoAuthorsDialog } from './CoAuthorsDialog';
import { LfsBanner } from './LfsBanner';
import { askRetagOnAmend } from '@/features/commit/amendTags';
import { amendWithLfsGuard, commitBatchWithLfsGuard, commitWithLfsGuard } from './lfsGuard';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { FileFilterInput } from '@/components/FileFilterInput';
import { FileViewToggles } from '@/components/FileViewToggles';
import { FileIcon } from '@/components/FileIcon';
import { RunesLoader } from '@/components/RunesLoader';
import { FileExplorer } from '@/features/inspector/FileExplorer';
import { InspectorSection } from '@/features/inspector/InspectorSection';
import {
  FileTree,
  FolderStageGutter,
  treeIndent as sharedTreeIndent,
  FileTreeFoldButton,
  INITIAL_FOLD,
  nextFold,
  type FileTreeFold,
  type FileTreeFoldState,
  type FileTreeFolderInfo,
} from '@/components/FileTree';
import { basename, dirname, isMac, modKey } from '@/shared/utils';

function statusBadge(kind: string | null) {
  const badgeCls = 'w-5 shrink-0 justify-center px-0 font-mono';
  switch (kind) {
    case 'new':
    case 'untracked':
      return <Badge tone="success" className={badgeCls}>A</Badge>;
    case 'modified':
      return <Badge tone="info" className={badgeCls}>M</Badge>;
    case 'deleted':
      return <Badge tone="danger" className={badgeCls}>D</Badge>;
    case 'renamed':
      return <Badge tone="primary" className={badgeCls}>R</Badge>;
    case 'conflicted':
      return <Badge tone="danger" className={badgeCls}>!</Badge>;
    default:
      return null;
  }
}

const EMPTY_HISTORY: string[] = [];

const firstLine = (text: string) => splitCommitMessage(text).summary;
const FileRow = memo(function FileRow({
  file,
  staged,
  selected,
  onClick,
  onPrimary,
  onDiscard,
  onContextMenu,
  indent,
  treeMode,
  lfs,
}: {
  file: FileStatus;
  staged: boolean;
  selected: boolean;
  onClick: (file: FileStatus, staged: boolean, event: React.MouseEvent) => void;
  onPrimary: (file: FileStatus, staged: boolean) => void;
  onDiscard?: (file: FileStatus) => void;
  onContextMenu?: (event: React.MouseEvent, file: FileStatus, staged: boolean) => void;
  indent?: number;
  treeMode?: boolean;
  lfs?: boolean;
}) {
  const kind = staged ? file.staged : file.unstaged;
  const conflicted = file.unstaged === 'conflicted';
  const row = (
      <div
        data-selected-file-row={selected || undefined}
        title={treeMode ? file.path : undefined}
        className={cn(
          'group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs transition-colors',
          selected ? 'bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]' : 'hover:bg-surface-raised',
        )}
        style={indent !== undefined ? { paddingLeft: indent } : undefined}
        onClick={(e) => onClick(file, staged, e)}
        onContextMenu={onContextMenu ? (e) => onContextMenu(e, file, staged) : undefined}
      >
        <Checkbox
          checked={staged}
          aria-label={staged ? `Unstage ${file.path}` : `Stage ${file.path}`}
          onCheckedChange={() => onPrimary(file, staged)}
          onClick={(e) => e.stopPropagation()}
        />
        {statusBadge(conflicted && !staged ? 'conflicted' : kind)}
        {lfs && (
          <Badge tone="neutral" dashed className="h-4 shrink-0 px-1 text-[9px] leading-none">
            LFS
          </Badge>
        )}
        <FileIcon path={file.path} className="size-3.5" />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 font-mono">
          <span className="max-w-full shrink-0 truncate text-foreground">{basename(file.path)}</span>
          {!treeMode && dirname(file.path) && (
            <span className="min-w-0 flex-1 truncate text-faint">{dirname(file.path)}</span>
          )}
        </span>
        {onDiscard && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Discard ${file.path}`}
            className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onDiscard(file);
            }}
          >
            <Trash2 className="size-3 text-danger" />
          </Button>
        )}
      </div>
  );
  if (treeMode) return row;
  return (
    <Hint label={file.path} side="left" className="max-w-[34rem] font-mono">
      {row}
    </Hint>
  );
});

const fileStatusPath = (file: FileStatus) => file.path;

export const commitShortcut = { current: null as (() => void) | null };
export const atomicCommitShortcut = { current: null as (() => void) | null };
const EMPTY_PREFIX_SELECTIONS: string[] = [];
const EMPTY_PLAN: BatchCommit[] = [];
const COMMIT_BOX_MIN = 72;
const COMMIT_BOX_AUTO_MAX = 260;
const COMMIT_BOX_MAX = 600;

const REVIEW_WAIT_MESSAGES = [
  'Reading your staged changes…',
  'Thinking through edge cases…',
  'Hunting for bugs…',
  'Checking your conventions…',
  'Looking for missing tests…',
  'Polishing the feedback…',
];

const UNSTAGED_ROW_HEIGHT = 36;
const STAGED_ROW_HEIGHT = 30;
const WORKING_COPY_TREE_LIMIT = 500;

function VirtualFileList({
  files,
  scrollRef,
  rowHeight,
  renderRow,
}: {
  files: FileStatus[];
  scrollRef: React.RefObject<HTMLDivElement>;
  rowHeight: (file: FileStatus) => number;
  renderRow: (file: FileStatus) => React.ReactNode;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) setScrollMargin((prev) => (prev === el.offsetTop ? prev : el.offsetTop));
  });
  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => rowHeight(files[index]),
    getItemKey: (index) => files[index].path,
    overscan: 12,
    scrollMargin,
  });
  const sizeSignature = useMemo(
    () => files.map((file) => rowHeight(file)).join(','),
    [files, rowHeight],
  );
  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, sizeSignature]);
  return (
    <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          className="absolute left-0 w-full"
          style={{ top: 0, height: item.size, transform: `translateY(${item.start - scrollMargin}px)` }}
        >
          {renderRow(files[item.index])}
        </div>
      ))}
    </div>
  );
}

export function WorkingCopyPanel() {
  const repo = useRepo((s) => s.repo);
  const status = useRepo((s) => s.status);
  const conflicts = useRepo((s) => s.conflicts);
  const submodules = useRepo((s) => s.submodules);
  const refreshStatus = useRepo((s) => s.refreshStatus);
  const refreshLfs = useRepo((s) => s.refreshLfs);
  const lfs = useRepo((s) => s.lfs);
  const lfsPaths = useMemo(() => new Set(lfs?.paths ?? []), [lfs]);
  const reloadGraph = useGraph((s) => s.reload);
  const selectedFile = useUi((s) => s.selectedFile);
  const selectFile = useUi((s) => s.selectFile);
  const openCenterDiff = useUi((s) => s.openCenterDiff);
  const openEditor = useUi((s) => s.openEditor);
  const editorId = useSettings((s) => s.editorId);
  const { editors } = useEditors();
  const editor = preferredEditor(editors, editorId);
  const openConflict = useUi((s) => s.openConflict);
  const fileTree = useUi((s) => s.fileTree);
  const changesOpen = useUi((s) => s.inspectorSections.changes ?? true);
  const filesOpen = useUi((s) => s.inspectorSections.files ?? true);
  const scriptsOpen = useUi((s) => s.inspectorSections.scripts ?? true);
  const path = repo?.path ?? '';
  const message = useCommitDraft((s) => (path ? (s.drafts[path] ?? '') : ''));
  const amend = useCommitDraft((s) => !!path && s.amendFor === path);
  const setMessage = (text: string) => useCommitDraft.getState().setDraft(path, text);
  const messageHistory = useCommitDraft((s) => (path ? (s.history[path] ?? EMPTY_HISTORY) : EMPTY_HISTORY));
  const historyCursor = useRef(-1);
  const [coAuthorsOpen, setCoAuthorsOpen] = useState(false);
  const recallMessage = (text: string) => {
    useCommitDraft.getState().clearPrefixSelections(path);
    setMessage(text);
  };
  const { summary, body } = splitCommitMessage(message);
  const setSummary = (text: string) => setMessage(joinCommitMessage(text, body));
  const setBody = (text: string) => setMessage(joinCommitMessage(summary, text));
  const coAuthors = useMemo(() => parseCoAuthors(body), [body]);
  const globalPrefixes = useSettings((s) => s.commitPrefixes);
  const prefixesOverrides = useSettings((s) => s.commitPrefixesOverrides);
  const globalTemplate = useSettings((s) => s.commitPrefixTemplate);
  const templateOverrides = useSettings((s) => s.commitPrefixTemplateOverrides);
  const repoKey = repo?.path ?? null;
  const prefixOverridden =
    repoKey !== null && Object.prototype.hasOwnProperty.call(prefixesOverrides, repoKey);
  const commitPrefixes = prefixOverridden && repoKey ? (prefixesOverrides[repoKey] ?? []) : globalPrefixes;
  const setGlobalPrefixes = useSettings((s) => s.setCommitPrefixes);
  const setRepoPrefixes = useSettings((s) => s.setRepoCommitPrefixes);
  const commitPrefixTemplate =
    repoKey && Object.prototype.hasOwnProperty.call(templateOverrides, repoKey)
      ? (templateOverrides[repoKey] ?? '')
      : globalTemplate;
  const prefixSelectionsByPath = useCommitDraft((s) => s.prefixSelections);
  const prefixSelections = (path && prefixSelectionsByPath[path]) || EMPTY_PREFIX_SELECTIONS;
  const prefixPickerRef = useRef<CommitPrefixPickerHandle>(null);
  const activePrefixes = useMemo(
    () =>
      commitPrefixes.map((list, index) =>
        list.values.includes(prefixSelections[index] ?? '') ? (prefixSelections[index] ?? '') : '',
      ),
    [commitPrefixes, prefixSelections],
  );
  const buildMessage = (text: string) =>
    applyCommitPrefix(
      renderCommitPrefix(commitPrefixes, activePrefixes, commitPrefixTemplate),
      text,
    );
  const createPrefixValue = (index: number, raw: string) => {
    const value = raw.trim();
    const list = commitPrefixes[index];
    if (!value || !list || list.values.includes(value)) return;
    const next = commitPrefixes.map((entry, i) =>
      i === index ? { ...entry, values: [...entry.values, value] } : entry,
    );
    if (prefixOverridden && repoKey) setRepoPrefixes(repoKey, next);
    else setGlobalPrefixes(next);
  };
  const effectiveSummary = buildMessage(summary);
  const summaryRef = useRef<HTMLInputElement>(null);
  const [unstagedFold, setUnstagedFold] = useState<FileTreeFold>(INITIAL_FOLD);
  const [unstagedFoldState, setUnstagedFoldState] = useState<FileTreeFoldState | null>(null);
  const [stagedFold, setStagedFold] = useState<FileTreeFold>(INITIAL_FOLD);
  const [stagedFoldState, setStagedFoldState] = useState<FileTreeFoldState | null>(null);
  const commitBoxHeight = useUi((s) => s.commitBoxHeight);
  const [resizing, setResizing] = useState(false);
  const startResize = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const el = messageRef.current;
    if (!el) return;
    const startY = event.clientY;
    const startHeight = el.getBoundingClientRect().height;
    setResizing(true);
    const onMove = (e: MouseEvent) => {
      const next = Math.round(Math.min(COMMIT_BOX_MAX, Math.max(COMMIT_BOX_MIN, startHeight + (startY - e.clientY))));
      useUi.getState().setCommitBoxHeight(next);
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const setAmend = (value: boolean) => useCommitDraft.getState().setAmend(path, value);
  const handleAmendChange = (value: boolean) => {
    setAmend(value);
    if (value) void populateAmendMessage(path);
  };
  const [committing, setCommitting] = useState(false);
  const [hookFailure, setHookFailure] = useState<{ output: string } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const aiRunRef = useRef(0);
  const aiDraftStateRef = useRef<{ path: string; previous: string; lastWritten: string } | null>(null);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [waitIndex, setWaitIndex] = useState(0);
  const [fileMenu, setFileMenu] = useState<{ x: number; y: number; file: FileStatus; staged: boolean } | null>(null);
  const [multi, setMulti] = useState<{ staged: boolean; paths: string[] } | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const activity = useAiWork((s) => s.activity);
  const [atomicPlan, setAtomicPlan] = useState<BatchCommit[] | null>(null);
  const [atomicFiles, setAtomicFiles] = useState<WorkUnitFile[]>([]);
  const [atomicBusy, setAtomicBusy] = useState(false);
  const atomicRunRef = useRef(0);

  const applyBoxHeight = (el: HTMLTextAreaElement, fixed: number | null) => {
    if (fixed !== null) {
      el.style.height = `${fixed}px`;
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.max(COMMIT_BOX_MIN, Math.min(el.scrollHeight, COMMIT_BOX_AUTO_MAX))}px`;
  };
  const boxHeightRef = useRef(commitBoxHeight);
  boxHeightRef.current = commitBoxHeight;
  const attachMessageBox = (el: HTMLTextAreaElement | null) => {
    messageRef.current = el;
    if (el) applyBoxHeight(el, boxHeightRef.current);
  };
  useEffect(() => {
    const el = messageRef.current;
    if (el) applyBoxHeight(el, commitBoxHeight);
  }, [body, commitBoxHeight]);

  useEffect(() => {
    if (!path || useCommitDraft.getState().drafts[path]) return;
    let cancelled = false;
    void ipc
      .mergeMessage(path)
      .then((mergeMsg) => {
        if (cancelled || !mergeMsg) return;
        if (useCommitDraft.getState().drafts[path]) return;
        useCommitDraft.getState().setDraft(path, mergeMsg);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path, status]);

  const files = useMemo(() => status?.files ?? [], [status]);
  const conflictedPaths = useMemo(() => new Set(conflicts), [conflicts]);
  const [fileQuery, setFileQuery] = useState('');
  const fileFilterOpen = useUi((s) => s.fileFilterOpen);
  const fileFilterFocusSeq = useUi((s) => s.fileFilterFocusSeq);
  useEffect(() => {
    if (!fileFilterOpen) setFileQuery('');
  }, [fileFilterOpen]);
  const filtering = fileQuery.trim().length > 0;
  const allStaged = useMemo(() => files.filter((f) => f.staged), [files]);
  const allUnstaged = useMemo(
    () => files.filter((f) => f.unstaged && !conflictedPaths.has(f.path)),
    [files, conflictedPaths],
  );
  const stagedFiles = useMemo(() => filterFiles(allStaged, fileStatusPath, fileQuery), [allStaged, fileQuery]);
  const unstagedFiles = useMemo(
    () => filterFiles(allUnstaged, fileStatusPath, fileQuery),
    [allUnstaged, fileQuery],
  );
  const stagedSignature = useMemo(() => buildStagedReviewSignature(files), [files]);
  const review = useAiWork((s) => (path ? (s.reviews[path] ?? null) : null));
  const reviewBusy = useAiWork((s) => (path ? !!s.reviewBusy[path] : false));
  const reviewCurrent = review !== null && review.stagedSignature === stagedSignature;

  useEffect(() => {
    if (path && review && review.stagedSignature !== stagedSignature) {
      useAiWork.getState().setReview(path, null);
    }
  }, [review, path, stagedSignature]);

  useEffect(() => {
    if (!reviewCurrent) setReviewExpanded(false);
  }, [reviewCurrent]);

  useEffect(() => {
    if (!reviewBusy) return;
    setWaitIndex(Math.floor(Math.random() * REVIEW_WAIT_MESSAGES.length));
    const timer = setInterval(() => setWaitIndex((i) => i + 1), 6000);
    return () => clearInterval(timer);
  }, [reviewBusy]);

  const reviewPatchHash = review?.patchHash ?? null;
  useEffect(() => {
    if (!reviewCurrent || !reviewPatchHash || reviewBusy) return;
    let cancelled = false;
    void ipc
      .stagedPatch(path)
      .then((patch) => {
        if (cancelled || useRepo.getState().repo?.path !== path) return;
        if (hashText(patch) !== reviewPatchHash) useAiWork.getState().setReview(path, null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reviewCurrent, reviewPatchHash, reviewBusy, path, status]);

  useEffect(() => {
    setMulti(null);
    setFileQuery('');
    setUnstagedFold(INITIAL_FOLD);
    setUnstagedFoldState(null);
    setStagedFold(INITIAL_FOLD);
    setStagedFoldState(null);
  }, [path]);

  useEffect(() => {
    if (!multi || !status) return;
    const present = new Set(
      status.files
        .filter((f) => (multi.staged ? f.staged : f.unstaged && f.unstaged !== 'conflicted'))
        .map((f) => f.path),
    );
    const kept = multi.paths.filter((p) => present.has(p));
    if (kept.length === multi.paths.length) return;
    setMulti(kept.length > 1 ? { staged: multi.staged, paths: kept } : null);
  }, [status, multi]);

  const showDiff = useCallback(
    (file: FileStatus, staged: boolean) => {
      selectFile({ path: file.path, staged });
      openCenterDiff({ path: file.path, staged });
    },
    [selectFile, openCenterDiff],
  );

  const isSubmodule = (file: string) => submodules.some((s) => s.path === file);

  const discardOne = useCallback(
    async (file: string, staged = false) => {
      try {
        let clean = false;
        await captureDiscardUndo(path, staged ? `Discard staged ${file}` : `Discard ${file}`, async () => {
          clean = staged ? await ipc.discardStagedFile(path, file) : await ipc.discardFile(path, file);
        });
        await refreshStatus();
        await refreshLfs();
        if (!clean) {
          toast.error(
            useRepo.getState().submodules.some((s) => s.path === file)
              ? `"${file}" is a submodule — open it as its own repository to discard the changes inside it.`
              : `Could not discard "${file}" — the change is still present.`,
          );
        }
      } catch (error) {
        failToast('Discard', error);
      }
    },
    [path, refreshStatus, refreshLfs],
  );

  const run = useCallback(
    async (op: () => Promise<unknown>, errorLabel: string) => {
      try {
        await op();
        await refreshStatus();
        await refreshLfs();
      } catch (error) {
        failToast(errorLabel, error);
      }
    },
    [refreshStatus, refreshLfs],
  );

  const stageMany = (paths: string[], staged: boolean) =>
    run(
      async () => {
        const leftovers = staged ? await ipc.unstageFiles(path, paths) : await ipc.stageFiles(path, paths);
        if (leftovers.length > 0) {
          const listed = leftovers.slice(0, 3).join(', ') + (leftovers.length > 3 ? ` +${leftovers.length - 3} more` : '');
          toast.error(
            `${leftovers.length} of ${paths.length} change${paths.length === 1 ? '' : 's'} could not be ${staged ? 'unstaged' : 'staged'}: ${listed}`,
          );
        }
      },
      staged ? 'Unstage failed' : 'Stage failed',
    );

  const discardMany = async (paths: string[], staged: boolean) => {
    let leftovers: string[] = [];
    let failed = false;
    try {
      await captureDiscardUndo(path, `Discard ${paths.length} files`, async () => {
        leftovers = staged ? await ipc.discardStagedFiles(path, paths) : await ipc.discardFiles(path, paths);
      });
    } catch (error) {
      failed = true;
      failToast('Discard', error);
    }
    await refreshStatus();
    await refreshLfs();
    if (failed && leftovers.length === 0) return;
    if (leftovers.length > 0) {
      const listed = leftovers.slice(0, 3).join(', ') + (leftovers.length > 3 ? ` +${leftovers.length - 3} more` : '');
      toast.error(
        leftovers.some(isSubmodule)
          ? `${leftovers.length} change${leftovers.length === 1 ? '' : 's'} could not be discarded (${listed}). Submodule changes must be discarded inside the submodule repository.`
          : `${leftovers.length} change${leftovers.length === 1 ? '' : 's'} could not be discarded: ${listed}`,
      );
    } else {
      toast.success(`Discarded ${paths.length} change${paths.length === 1 ? '' : 's'}`);
    }
  };

  const requestDiscardMany = (paths: string[], staged: boolean) => {
    void confirmDialog({
      title: `Discard changes in ${paths.length} files?`,
      description: staged
        ? `These files go back to the last commit — staged and unstaged changes alike. New files are removed from the index and disk. Use ${modKey()}+Z to undo.`
        : `Tracked changes in these files will be reverted. Untracked files are removed from the working tree. Use ${modKey()}+Z to undo and restore what the snapshot captured.`,
      confirmLabel: 'Discard',
      destructive: true,
    }).then((ok) => {
      if (ok) void discardMany(paths, staged);
    });
  };

  const discardAllStaged = async () => {
    const before = allStaged.length;
    try {
      let remaining: string[] = [];
      await captureDiscardUndo(path, 'Discard all staged', async () => {
        remaining = await ipc.discardStagedAll(path);
      });
      await refreshStatus();
      await refreshLfs();
      if (remaining.length > 0) {
        const listed = remaining.slice(0, 3).join(', ') + (remaining.length > 3 ? ` +${remaining.length - 3} more` : '');
        toast.error(`${remaining.length} staged change${remaining.length === 1 ? '' : 's'} could not be discarded: ${listed}`);
      } else if (before > 0) {
        toast.success(`Discarded ${before} staged change${before === 1 ? '' : 's'}`);
      }
    } catch (error) {
      failToast('Discard', error);
    }
  };

  const toggleStage = useCallback(
    (file: FileStatus, staged: boolean) => {
      void run(
        () => (staged ? ipc.unstageFile(path, file.path) : ipc.stageFile(path, file.path)),
        staged ? 'Unstage failed' : 'Stage failed',
      );
    },
    [run, path],
  );

  const openFileMenu = useCallback((event: React.MouseEvent, file: FileStatus, staged: boolean) => {
    event.preventDefault();
    setFileMenu({ x: event.clientX, y: event.clientY, file, staged });
  }, []);

  const requestDiscard = useCallback(
    (file: FileStatus, staged = false) => {
      void confirmDialog({
        title: 'Discard changes?',
        description: staged
          ? file.staged === 'new'
            ? `This file is new — discarding removes it from the index and deletes the file. Use ${modKey()}+Z to restore it.`
            : `The file goes back to the last commit — its staged and unstaged changes are both reverted. Use ${modKey()}+Z to undo.`
          : file.unstaged === 'untracked'
            ? `This file is new — discarding removes it from the working tree. Use ${modKey()}+Z to restore it.`
            : `All tracked changes in this file will be reverted. Use ${modKey()}+Z to undo.`,
        path: file.path,
        confirmLabel: 'Discard',
        destructive: true,
      }).then((ok) => {
        if (ok) void discardOne(file.path, staged);
      });
    },
    [discardOne],
  );

  const requestDiscardStaged = useCallback((file: FileStatus) => requestDiscard(file, true), [requestDiscard]);

  const restoreAiDraft = () => {
    const state = aiDraftStateRef.current;
    aiDraftStateRef.current = null;
    if (!state) return;
    const current = useCommitDraft.getState().drafts[state.path] ?? '';
    if (current === state.lastWritten) {
      useCommitDraft.getState().setDraft(state.path, state.previous);
    }
  };

  const generateMessage = async () => {
    if (aiBusy) {
      aiRunRef.current += 1;
      setAiBusy(false);
      restoreAiDraft();
      useAiWork.getState().stopActivity();
      return;
    }
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    if (stagedFiles.length === 0) {
      toast.info('Stage some changes first');
      return;
    }
    const targetPath = path;
    const controller = new AbortController();
    const run = ++aiRunRef.current;
    const stillRunning = () => aiRunRef.current === run;
    aiDraftStateRef.current = null;
    const activityRun = useAiWork
      .getState()
      .startActivity('commitMessage', 'Writing the commit message…', controller);
    setAiBusy(true);
    try {
      const patch = await ipc.stagedPatch(targetPath);
      if (!stillRunning()) return;
      let streamed = '';
      const generated = await aiCapabilities.generateCommitMessage(
        getAiProvider(),
        patch,
        {
          style: useSettings.getState().effectiveCommitStyle(targetPath || null),
          branch: status?.branch ?? null,
        },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            streamed += delta;
            if (!stillRunning()) return;
            const next = buildMessage(streamed);
            const previous = aiDraftStateRef.current
              ? aiDraftStateRef.current.previous
              : (useCommitDraft.getState().drafts[targetPath] ?? '');
            aiDraftStateRef.current = { path: targetPath, previous, lastWritten: next };
            useCommitDraft.getState().setDraft(targetPath, next);
          },
        },
      );
      if (!stillRunning()) return;
      aiDraftStateRef.current = null;
      useCommitDraft.getState().setDraft(targetPath, buildMessage(generated));
    } catch (error) {
      if (stillRunning()) restoreAiDraft();
      if (stillRunning() && !isAiAbortError(error)) {
        failToast('AI request', error);
      }
    } finally {
      if (stillRunning()) setAiBusy(false);
      useAiWork.getState().endActivity(activityRun);
    }
  };

  const hasChanges = files.length > 0;

  const cancelAtomic = () => {
    atomicRunRef.current += 1;
    setAtomicPlan(null);
    setAtomicFiles([]);
    useAiWork.getState().stopActivity();
  };

  const generateAtomicPlan = async (adjustment?: string) => {
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    if (conflicts.length > 0) {
      toast.info('Resolve the conflicts before splitting into atomic commits');
      return;
    }
    if (repo && repo.state !== 'clean') {
      toast.info(`Atomic commits are unavailable while the repository is ${repo.state}`);
      return;
    }
    const target = path;
    if (!target) return;
    const run = ++atomicRunRef.current;
    const stillRunning = () => atomicRunRef.current === run;
    const showOverlay = atomicPlan === null;
    const activityRun = showOverlay
      ? useAiWork.getState().startActivity('atomic', 'Splitting your changes into commits…')
      : null;
    setAtomicBusy(true);
    try {
      const units = await ipc.workdirUnits(target);
      if (!stillRunning()) return;
      if (units.length === 0) {
        toast.info('There are no changes to commit');
        return;
      }
      const plan = await aiCapabilities.planAtomicCommits(getAiProvider(), {
        files: units,
        style: useSettings.getState().aiStyle.atomic,
        adjustment,
      });
      if (!stillRunning()) return;
      if (useRepo.getState().repo?.path !== target) return;
      setAtomicFiles(units);
      setAtomicPlan(plan);
    } catch (error) {
      if (stillRunning()) {
        failToast('AI request', error);
      }
    } finally {
      if (stillRunning()) setAtomicBusy(false);
      if (activityRun !== null) useAiWork.getState().endActivity(activityRun);
    }
  };

  const approveAtomicPlan = async (commits: BatchCommit[]) => {
    const target = path;
    if (!target || commits.length === 0) return;
    setAtomicBusy(true);
    try {
      const created = await commitBatchWithLfsGuard(target, commits);
      toast.success(`Created ${created.length} commit${created.length === 1 ? '' : 's'}`);
      setAtomicPlan(null);
      setAtomicFiles([]);
      await refreshStatus();
      await refreshLfs();
      if (useRepo.getState().repo?.path === target) await reloadGraph(target);
    } catch (error) {
      failToast('Atomic commits', error);
    } finally {
      setAtomicBusy(false);
    }
  };

  useEffect(() => {
    atomicCommitShortcut.current = () => void generateAtomicPlan();
    return () => {
      atomicCommitShortcut.current = null;
    };
  });

  const reviewStaged = async () => {
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    if (stagedFiles.length === 0) {
      toast.info('Stage some changes first');
      return;
    }
    const target = path;
    const signature = stagedSignature;
    const previousReview = useAiWork.getState().reviews[target] ?? null;
    const controller = new AbortController();
    const run = useAiWork.getState().startReview(target, controller);
    const stillRunning = () => useAiWork.getState().isReviewRun(target, run);
    try {
      const patch = await ipc.stagedPatch(target);
      if (!stillRunning()) return;
      if (!patch.trim()) {
        toast.info('The staged changes have no reviewable text diff');
        return;
      }
      const patchHash = hashText(patch);
      useAiWork.getState().setReview(target, { stagedSignature: signature, patchHash, text: '' });
      if (useSettings.getState().aiResultAutoOpen) setReviewExpanded(true);
      const projectInstructions = await ipc.readFile(target, PROJECT_REVIEW_FILE).catch((error) => {
        if (stillRunning() && (error as { code?: string } | null)?.code !== 'not_found') {
          toast.warning(`Could not read ${PROJECT_REVIEW_FILE} — reviewing without project conventions`);
        }
        return '';
      });
      if (!stillRunning()) {
        if (useAiWork.getState().reviews[target]?.text === '') {
          useAiWork.getState().setReview(target, previousReview);
        }
        return;
      }
      let streamed = '';
      const text = await aiCapabilities.reviewStagedChanges(
        getAiProvider(),
        patch,
        {
          instructions: useSettings.getState().aiStyle.review.instructions,
          projectInstructions,
        },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            streamed += delta;
            if (!stillRunning()) return;
            if (useRepo.getState().repo?.path !== target) return;
            useAiWork
              .getState()
              .setReview(target, { stagedSignature: signature, patchHash, text: streamed });
          },
        },
      );
      if (!stillRunning()) {
        if (!streamed && useAiWork.getState().reviews[target]?.text === '') {
          useAiWork.getState().setReview(target, previousReview);
        }
        return;
      }
      if (!text) {
        useAiWork.getState().setReview(target, previousReview);
        toast.error('The AI provider returned an empty review — try again or check the model in Settings');
        return;
      }
      const state = useRepo.getState();
      if (state.repo?.path !== target) return;
      if (buildStagedReviewSignature(state.status?.files ?? []) !== signature) {
        useAiWork.getState().setReview(target, null);
        toast.info('The staged changes changed during the review — run it again');
        return;
      }
      useAiWork
        .getState()
        .setReview(target, { stagedSignature: signature, patchHash, text });
    } catch (error) {
      if (useAiWork.getState().reviews[target]?.text === '') {
        useAiWork.getState().setReview(target, previousReview);
      }
      if (stillRunning() && !isAiAbortError(error)) {
        failToast('AI request', error);
      }
    } finally {
      useAiWork.getState().endReview(target, run);
    }
  };

  const stopReview = () => {
    if (path) useAiWork.getState().stopReview(path);
  };

  const saveQuickCommit = () => {
    if (!summary.trim()) return;
    if (amend || repo?.state === 'merge' || repo?.state === 'rebase' || conflicts.length > 0) {
      toast.warning('Save is blocked while amending, merging, rebasing, or resolving conflicts');
      return;
    }
    const trimmedSummary = effectiveSummary.trim();
    if (!trimmedSummary) return;
    const trimmedBody = body.trim();
    const duplicate = useSettings
      .getState()
      .effectiveQuickCommits(repo?.path ?? null)
      .some((entry) => entry.summary === trimmedSummary && entry.body === trimmedBody);
    if (duplicate) {
      toast.info('Quick commit already saved');
      return;
    }
    useSettings.getState().addQuickCommit(trimmedSummary, trimmedBody, null);
    toast.success('Saved quick commit');
  };

  const committingRef = useRef(false);

  const commit = async (options?: { skipHooks?: boolean }) => {
    if (aiBusy) return;
    if (!summary.trim() && !amend) return;
    if (committingRef.current) return;
    const stagedCount = allStaged.length;
    if (!amend && stagedCount === 0 && repo?.state !== 'merge') {
      const ok = await confirmDialog({
        title: 'Nothing staged',
        description: 'Stage changes before committing, or amend the latest commit instead.',
        confirmLabel: 'Stage all',
        cancelLabel: 'Cancel',
      });
      if (ok) await stageAllChanges();
      return;
    }
    const out = buildMessage(message).trim();
    const runHooks = !options?.skipHooks && useSettings.getState().effectiveRunHooks(path);
    committingRef.current = true;
    setCommitting(true);
    try {
      await ensureRepoProfile(path);
      if (amend) {
        const retag = await askRetagOnAmend(path);
        if (retag === null) return;
        await amendWithLfsGuard(path, out ? out : null, false, runHooks, retag);
        useCommitDraft.getState().pushHistory(path, out);
        toast.success(DONE.amended);
      } else {
        const firstLine = out.split('\n')[0].slice(0, 50);
        await useUndo.getState().tracked({
          path,
          kind: 'commit',
          label: `commit "${firstLine}"`,
          action: () => commitWithLfsGuard(path, out, runHooks),
        });
        useCommitDraft.getState().pushHistory(path, out);
        toast.success(DONE.committed);
        celebrateCommit();
      }
      historyCursor.current = -1;
      setMessage('');
      useCommitDraft.getState().clearPrefixSelections(path);
      setAmend(false);
      useAiWork.getState().setReview(path, null);
      await refreshStatus();
      await refreshLfs();
      await reloadGraph(path);
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'hook_failed') {
        setHookFailure({ output: errorMessage(error) });
      } else {
        failToast('Commit', error);
      }
    } finally {
      committingRef.current = false;
      setCommitting(false);
    }
  };

  useEffect(() => {
    commitShortcut.current = () => void commit();
    return () => {
      commitShortcut.current = null;
    };
  });

  const unstagedRowHeight = useCallback(() => UNSTAGED_ROW_HEIGHT, []);
  const stagedRowHeight = useCallback(() => STAGED_ROW_HEIGHT, []);

  const visibleOrder = useMemo(
    () => [
      ...unstagedFiles.map((file) => ({ file, staged: false })),
      ...stagedFiles.map((file) => ({ file, staged: true })),
    ],
    [unstagedFiles, stagedFiles],
  );

  const onRowClick = useCallback(
    (file: FileStatus, staged: boolean, event: React.MouseEvent) => {
      const side = visibleOrder.filter((e) => e.staged === staged).map((e) => e.file.path);
      if (event.shiftKey) {
        const anchor = useUi.getState().selectedFile;
        const from = anchor && anchor.staged === staged ? side.indexOf(anchor.path) : -1;
        const to = side.indexOf(file.path);
        if (from < 0 || to < 0) {
          showDiff(file, staged);
          return;
        }
        const [a, b] = from < to ? [from, to] : [to, from];
        const paths = side.slice(a, b + 1);
        setMulti(paths.length > 1 ? { staged, paths } : null);
        return;
      }
      if (event.metaKey || event.ctrlKey) {
        const anchor = useUi.getState().selectedFile;
        const base =
          multi && multi.staged === staged
            ? multi.paths
            : anchor && anchor.staged === staged && anchor.path !== file.path
              ? [anchor.path]
              : [];
        const paths = base.includes(file.path) ? base.filter((p) => p !== file.path) : [...base, file.path];
        setMulti(paths.length > 1 ? { staged, paths } : null);
        if (paths.length === 1) selectFile({ path: paths[0], staged });
        return;
      }
      setMulti(null);
      showDiff(file, staged);
    },
    [visibleOrder, multi, showDiff, selectFile],
  );

  const multiPaths = useMemo(() => new Set(multi?.paths ?? []), [multi]);
  const inMulti = (file: FileStatus, staged: boolean) => !!multi && multi.staged === staged && multiPaths.has(file.path);
  const menuMulti =
    fileMenu && multi && multi.paths.length > 1 && inMulti(fileMenu.file, fileMenu.staged) ? multi : null;

  const moveFileSelection = (direction: 1 | -1) => {
    if (visibleOrder.length === 0) return;
    const current = useUi.getState().selectedFile;
    const index = current
      ? visibleOrder.findIndex((e) => e.file.path === current.path && e.staged === current.staged)
      : -1;
    const nextIndex =
      index < 0 ? (direction === 1 ? 0 : visibleOrder.length - 1) : index + direction;
    const next = visibleOrder[nextIndex];
    if (!next) return;
    setMulti(null);
    showDiff(next.file, next.staged);
    requestAnimationFrame(() => {
      listScrollRef.current
        ?.querySelector('[data-selected-file-row]')
        ?.scrollIntoView({ block: 'nearest' });
    });
  };

  const inspectorFocusSeq = useUi((s) => s.inspectorFocusSeq);
  useEffect(() => {
    if (inspectorFocusSeq === focusRequests.inspectorConsumed) return;
    focusRequests.inspectorConsumed = inspectorFocusSeq;
    listScrollRef.current?.focus();
    if (!useUi.getState().selectedFile && visibleOrder[0]) showDiff(visibleOrder[0].file, visibleOrder[0].staged);
  }, [inspectorFocusSeq, visibleOrder, showDiff]);

  const commitFocusSeq = useUi((s) => s.commitFocusSeq);
  useEffect(() => {
    if (commitFocusSeq === 0) return;
    if (useSettings.getState().effectiveCommitPrefixes(repo?.path ?? null).length > 0)
      prefixPickerRef.current?.focusFirst();
    else summaryRef.current?.focus();
  }, [commitFocusSeq, repo?.path]);

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      useUi.getState().closeCenterDiff();
      useUi.getState().focusGraph();
      return;
    }
    if (e.key === 'ArrowRight') {
      if (useUi.getState().centerDiff && jumpActiveChange(1)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const current = useUi.getState().selectedFile;
      const entry = current
        ? visibleOrder.find((x) => x.file.path === current.path && x.staged === current.staged)
        : visibleOrder[0];
      if (!entry) return;
      e.preventDefault();
      e.stopPropagation();
      showDiff(entry.file, entry.staged);
      return;
    }
    if (e.key === 'Escape' && multi) {
      e.preventDefault();
      e.stopPropagation();
      setMulti(null);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      moveFileSelection(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      moveFileSelection(-1);
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const current = useUi.getState().selectedFile;
    if (!current) return;
    const entry = visibleOrder.find(
      (x) => x.file.path === current.path && x.staged === current.staged,
    );
    if (!entry) return;
    e.preventDefault();
    if (e.key === 'Enter') {
      if (conflictedPaths.has(entry.file.path) && !entry.staged) openConflict(entry.file.path);
      else showDiff(entry.file, entry.staged);
    } else {
      toggleStage(entry.file, entry.staged);
    }
  };

  const treePaused =
    fileTree &&
    (unstagedFiles.length > WORKING_COPY_TREE_LIMIT || stagedFiles.length > WORKING_COPY_TREE_LIMIT);
  const showTree = fileTree && !treePaused;
  const treeIndent = (depth?: number) =>
    showTree && depth !== undefined ? sharedTreeIndent(depth) : undefined;

  const renderUnstaged = (file: FileStatus, depth?: number) => (
    <FileRow
      key={`u-${file.path}`}
      file={file}
      staged={false}
      treeMode={showTree}
      lfs={lfsPaths.has(file.path)}
      indent={treeIndent(depth)}
      selected={(selectedFile?.path === file.path && !selectedFile.staged) || inMulti(file, false)}
      onClick={onRowClick}
      onPrimary={toggleStage}
      onContextMenu={openFileMenu}
      onDiscard={requestDiscard}
    />
  );

  const renderStaged = (file: FileStatus, depth?: number) => (
    <FileRow
      key={`s-${file.path}`}
      file={file}
      staged
      treeMode={showTree}
      lfs={lfsPaths.has(file.path)}
      indent={treeIndent(depth)}
      selected={(selectedFile?.path === file.path && selectedFile.staged) || inMulti(file, true)}
      onClick={onRowClick}
      onPrimary={toggleStage}
      onContextMenu={openFileMenu}
      onDiscard={requestDiscardStaged}
    />
  );

  const folderUnder = (folderPath: string, filePath: string) =>
    filePath === folderPath || filePath.startsWith(`${folderPath}/`);

  const unstagedFolderChecked = (folder: FileTreeFolderInfo<FileStatus>): boolean | 'indeterminate' => {
    const inTree = folder.items.length;
    if (inTree === 0) return false;
    const allChanged = files.filter((f) => folderUnder(folder.path, f.path) && (f.staged || f.unstaged));
    const stagedOnly = allChanged.filter((f) => f.staged && !f.unstaged).length;
    const withUnstaged = allChanged.filter((f) => f.unstaged && f.unstaged !== 'conflicted').length;
    if (withUnstaged === 0 && stagedOnly > 0) return true;
    if (stagedOnly > 0 && withUnstaged > 0) return 'indeterminate';
    return false;
  };

  const renderUnstagedFolderGutter = (folder: FileTreeFolderInfo<FileStatus>) => {
    const paths = folder.items.map((f) => f.path);
    if (paths.length === 0) return <Folder className="size-3 shrink-0" />;
    const checked = unstagedFolderChecked(folder);
    return (
      <FolderStageGutter
        checked={checked}
        ariaLabel={checked === true ? `Unstage all in ${folder.path}` : `Stage all in ${folder.path}`}
        onCheckedChange={() => void stageMany(paths, checked === true)}
      />
    );
  };

  const unstagedFolderRowClass = (folder: FileTreeFolderInfo<FileStatus>) =>
    unstagedFolderChecked(folder) === true ? 'bg-primary/5 text-foreground' : undefined;

  const renderUnstagedFolderActions = (folder: FileTreeFolderInfo<FileStatus>) => {
    const paths = folder.items.map((f) => f.path);
    if (paths.length === 0) return null;
    return (
      <span className="flex items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/folder:opacity-100">
        <Hint label={`Discard changes in ${folder.path}`}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Discard folder ${folder.path}`}
            className="text-muted hover:text-danger"
            onClick={(e) => {
              e.stopPropagation();
              requestDiscardMany(paths, false);
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        </Hint>
      </span>
    );
  };

  const renderStagedFolderGutter = (folder: FileTreeFolderInfo<FileStatus>) => {
    const paths = folder.items.map((f) => f.path);
    if (paths.length === 0) return <Folder className="size-3 shrink-0" />;
    return (
      <FolderStageGutter
        checked
        ariaLabel={`Unstage all in ${folder.path}`}
        onCheckedChange={() => void stageMany(paths, true)}
      />
    );
  };

  const stagedFolderRowClass = () => 'bg-primary/5 text-foreground';

  const renderStagedFolderActions = (folder: FileTreeFolderInfo<FileStatus>) => {
    const paths = folder.items.map((f) => f.path);
    if (paths.length === 0) return null;
    return (
      <span className="flex items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/folder:opacity-100">
        <Hint label={`Discard staged changes in ${folder.path}`}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Discard staged folder ${folder.path}`}
            className="text-muted hover:text-danger"
            onClick={(e) => {
              e.stopPropagation();
              requestDiscardMany(paths, true);
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        </Hint>
      </span>
    );
  };

  const countLabel = (shown: number, total: number) =>
    filtering ? (
      <span className="text-faint">
        {shown} <span className="font-normal normal-case tracking-normal">of {total}</span>
      </span>
    ) : (
      <span className="text-faint">{total}</span>
    );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div
        className={cn(
          'flex min-h-0 shrink-0 flex-col overflow-hidden',
          filesOpen &&
            changesOpen &&
            (scriptsOpen ? 'max-h-36' : 'max-h-[38%]'),
        )}
      >
        <FileExplorer className="min-h-0 flex-1 overflow-hidden" />
      </div>
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,auto)] overflow-hidden">
      <div className="min-h-0 min-w-0 overflow-hidden">
      <InspectorSection
        className="h-full min-h-0 overflow-hidden"
        title="Changes"
        count={status === null ? undefined : files.length}
        open={changesOpen}
        onToggle={() => useUi.getState().setInspectorSection('changes', !changesOpen)}
        actions={<FileViewToggles />}
      >
      {status !== null && fileFilterOpen && (
        <div className="shrink-0 px-2 pt-2">
          <FileFilterInput
            value={fileQuery}
            onChange={setFileQuery}
            onClose={() => useUi.getState().setFileFilterOpen(false)}
            focusSeq={fileFilterFocusSeq}
            placeholder="Filter changed files…"
          />
        </div>
      )}
      <div
        ref={listScrollRef}
        tabIndex={0}
        aria-label="Changed files"
        onKeyDown={onListKeyDown}
        className="relative min-h-0 flex-1 overflow-y-auto p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        <LfsBanner />
        {status === null ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-5" />
          </div>
        ) : (
        <>
        {conflicts.length > 0 && (
          <>
            <div className="mb-1 flex items-center justify-between px-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-danger">
                <AlertTriangle className="size-3.5" />
                Conflicts <span className="font-normal text-faint">{conflicts.length}</span>
              </span>
              <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => openConflict(conflicts[0])}>
                Resolve
              </Button>
            </div>
            <p className="mb-1 px-2 text-[11px] text-faint">
              Resolve each file, then commit to finish the {repo?.state === 'merge' ? 'merge' : repo?.state === 'rebase' ? 'rebase' : 'operation'}.
            </p>
            <div className="mb-3 flex flex-col">
              {conflicts.map((file) => (
                <button
                  key={`c-${file}`}
                  type="button"
                  className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-danger/10"
                  onClick={() => openConflict(file)}
                >
                  <Badge tone="danger" className="w-5 shrink-0 justify-center px-0 font-mono">!</Badge>
                  <FileIcon path={file} className="size-3.5" />
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="max-w-full shrink-0 truncate font-medium text-foreground">{basename(file)}</span>
                    {dirname(file) && <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{dirname(file)}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-danger opacity-0 transition-opacity group-hover:opacity-100">Resolve</span>
                </button>
              ))}
            </div>
          </>
        )}
        {treePaused && (
          <p className="px-2 pb-1 text-[11px] text-faint">
            Tree view paused past 500 files — flat list keeps scrolling smooth
          </p>
        )}
        <div className="mb-1 flex items-center justify-between px-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">
            Changes {countLabel(unstagedFiles.length, allUnstaged.length)}
          </span>
          {allUnstaged.length > 0 && (
            <span className="flex items-center">
              {showTree && (
                <FileTreeFoldButton
                  state={unstagedFoldState}
                  onFold={(mode) => setUnstagedFold((f) => nextFold(f, mode))}
                />
              )}
              <Button variant="ghost" size="sm" onClick={() => void stageAllChanges()}>
                <Plus className="size-3" /> Stage all
              </Button>
              <Hint label="Discard all changes">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Discard all changes"
                  className="text-muted hover:text-danger"
                  onClick={() => void requestDiscardAllUnstaged()}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </Hint>
            </span>
          )}
        </div>
        {unstagedFiles.length === 0 && (
          <p className="px-2 pb-2 text-xs text-faint">
            {filtering && allUnstaged.length > 0 ? 'No changes match the filter.' : EMPTY.unstaged}
          </p>
        )}
        {showTree ? (
          <FileTree
            key={`${path}:unstaged`}
            items={unstagedFiles}
            pathOf={fileStatusPath}
            renderFile={renderUnstaged}
            renderFolderGutter={renderUnstagedFolderGutter}
            renderFolderActions={renderUnstagedFolderActions}
            folderRowClassName={unstagedFolderRowClass}
            fold={unstagedFold}
            onFoldState={setUnstagedFoldState}
          />
        ) : (
          <VirtualFileList
            files={unstagedFiles}
            scrollRef={listScrollRef}
            rowHeight={unstagedRowHeight}
            renderRow={renderUnstaged}
          />
        )}
        <div className="mb-1 mt-3 flex items-center justify-between px-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">
            Staged {countLabel(stagedFiles.length, allStaged.length)}
          </span>
          {allStaged.length > 0 && (
            <span className="flex items-center">
              {showTree && (
                <FileTreeFoldButton
                  state={stagedFoldState}
                  onFold={(mode) => setStagedFold((f) => nextFold(f, mode))}
                />
              )}
              <Button variant="ghost" size="sm" onClick={() => void run(() => ipc.unstageAll(path), 'Unstage all failed')}>
                <Minus className="size-3" /> Unstage all
              </Button>
              <Hint label="Discard all staged changes">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Discard all staged changes"
                  className="text-muted hover:text-danger"
                  onClick={() => {
                    void confirmDialog({
                      title: `Discard all ${allStaged.length} staged change${allStaged.length === 1 ? '' : 's'}?`,
                      description: `Every staged file goes back to the last commit, unstaged edits to those files included, and new files are removed from the index and disk. Use ${modKey()}+Z to undo.`,
                      confirmLabel: 'Discard all',
                      destructive: true,
                    }).then((ok) => {
                      if (ok) void discardAllStaged();
                    });
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </Hint>
            </span>
          )}
        </div>
        {stagedFiles.length === 0 && (
          <p className="px-2 pb-2 text-xs text-faint">
            {filtering && allStaged.length > 0 ? 'No staged files match the filter.' : EMPTY.staged}
          </p>
        )}
        {showTree ? (
          <FileTree
            key={`${path}:staged`}
            items={stagedFiles}
            pathOf={fileStatusPath}
            renderFile={renderStaged}
            renderFolderGutter={renderStagedFolderGutter}
            renderFolderActions={renderStagedFolderActions}
            folderRowClassName={stagedFolderRowClass}
            fold={stagedFold}
            onFoldState={setStagedFoldState}
          />
        ) : (
          <VirtualFileList
            files={stagedFiles}
            scrollRef={listScrollRef}
            rowHeight={stagedRowHeight}
            renderRow={renderStaged}
          />
        )}
        </>
        )}
        {activity && (activity.kind === 'atomic' || activity.kind === 'commitMessage') && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface/90 backdrop-blur-[2px]">
            <RunesLoader size={22} label={activity.label} />
          </div>
        )}
      </div>
      </InspectorSection>
      </div>

      {status === null ? null : files.length === 0 && !amend && repo?.state !== 'merge' ? (
        <div className="shrink-0 border-t border-border-subtle px-3 py-2">
          <Button variant="ghost" size="sm" className="text-muted" onClick={() => handleAmendChange(true)}>
            <Undo2 className="size-3" /> Amend last commit…
          </Button>
        </div>
      ) : (
        <div className="box-border w-full min-w-0 max-w-full shrink-0 overflow-hidden border-t border-border-subtle bg-background">
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize commit box"
            title="Drag to resize · double-click to reset"
            onMouseDown={startResize}
            onDoubleClick={() => useUi.getState().setCommitBoxHeight(null)}
            className={cn(
              'group/handle flex h-2 w-full cursor-row-resize touch-none items-center justify-center',
            )}
          >
            <span
              className={cn(
                'h-0.5 w-10 rounded-full transition-colors',
                resizing ? 'bg-primary' : 'bg-transparent group-hover/handle:bg-primary/60',
              )}
            />
          </div>
          <div className="box-border w-full max-w-full p-3 pt-2">
          {reviewBusy && (
            <div className="mb-2 rounded-md border border-primary/30 bg-primary/5 text-xs leading-relaxed">
              <div className="flex items-center justify-between pl-3 pr-1.5 pt-1.5">
                <span className="flex items-center gap-1.5 font-medium text-primary">
                  <SearchCheck className="size-3.5" /> AI review
                  {review?.text && <RunesLoader size={12} />}
                </span>
                <span className="flex items-center">
                  <Hint label="Open review in full view">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Open AI review in full view"
                      onClick={() => setReviewExpanded(true)}
                    >
                      <Maximize2 className="size-3" />
                    </Button>
                  </Hint>
                  <Hint label="Stop the review">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Stop the AI review"
                      onClick={stopReview}
                    >
                      <X className="size-3" />
                    </Button>
                  </Hint>
                </span>
              </div>
              {review?.text ? (
                <div className="max-h-56 overflow-y-auto px-3 pb-2.5 pt-1">
                  <AiText text={review.text} />
                </div>
              ) : (
                <div className="flex items-center gap-2.5 px-3 pb-2.5 pt-1.5 text-muted">
                  <RunesLoader size={16} />
                  <span key={waitIndex} className="animate-fade-in">
                    {REVIEW_WAIT_MESSAGES[waitIndex % REVIEW_WAIT_MESSAGES.length]}
                  </span>
                </div>
              )}
            </div>
          )}
          {!reviewBusy && review && review.text && reviewCurrent && (
            <div className="mb-2 rounded-md border border-primary/30 bg-primary/5 text-xs leading-relaxed">
              <div className="flex items-center justify-between pl-3 pr-1.5 pt-1.5">
                <span className="flex items-center gap-1.5 font-medium text-primary">
                  <SearchCheck className="size-3.5" /> AI review
                </span>
                <span className="flex items-center">
                  <Hint label="Open review in full view">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Open AI review in full view"
                      onClick={() => setReviewExpanded(true)}
                    >
                      <Maximize2 className="size-3" />
                    </Button>
                  </Hint>
                  <Hint label="Dismiss review">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Dismiss AI review"
                      onClick={() => useAiWork.getState().setReview(path, null)}
                    >
                      <X className="size-3" />
                    </Button>
                  </Hint>
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto px-3 pb-2.5 pt-1">
                <AiText text={review.text} />
              </div>
            </div>
          )}
          <div
            data-commit-box
            className={cn(
              'rounded-md border border-border bg-surface shadow-sm transition-colors',
              'focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/60',
            )}
          >
            {commitPrefixes.length > 0 && (
              <CommitPrefixPicker
                ref={prefixPickerRef}
                lists={commitPrefixes}
                selections={activePrefixes}
                onChange={(index, value) =>
                  useCommitDraft.getState().setPrefixSelection(path, index, value)
                }
                onCreateValue={createPrefixValue}
                onDone={() => summaryRef.current?.focus()}
              />
            )}
            <div className="relative flex items-center">
              <input
                ref={summaryRef}
                value={summary}
                onChange={(e) => {
                  historyCursor.current = -1;
                  setSummary(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.blur();
                    useUi.getState().focusGraph();
                    return;
                  }
                  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                    e.preventDefault();
                    messageRef.current?.focus();
                    return;
                  }
                  const browsing = historyCursor.current >= 0;
                  if (e.key === 'ArrowUp' && (browsing || message === '') && messageHistory.length > 0) {
                    e.preventDefault();
                    historyCursor.current = Math.min(historyCursor.current + 1, messageHistory.length - 1);
                    recallMessage(messageHistory[historyCursor.current]);
                    return;
                  }
                  if (e.key === 'ArrowDown' && browsing) {
                    e.preventDefault();
                    historyCursor.current -= 1;
                    recallMessage(historyCursor.current >= 0 ? messageHistory[historyCursor.current] : '');
                  }
                }}
                placeholder={amend ? 'New summary (leave empty to keep current)' : 'Summary'}
                aria-label="Commit summary"
                spellCheck
                className={cn(
                  'h-9 min-w-0 flex-1 bg-transparent pl-3 font-mono text-sm font-medium text-foreground outline-none',
                  'placeholder:font-normal placeholder:text-faint',
                  effectiveSummary.length > 50 ? 'pr-32' : 'pr-16',
                )}
              />
              {effectiveSummary.length > 50 && (
                <span
                  className={cn(
                    'pointer-events-none absolute right-16 font-mono text-[10px] tabular-nums',
                    effectiveSummary.length > 72 ? 'text-danger' : 'text-faint',
                  )}
                  title="Summary length (50 recommended, 72 max)"
                >
                  {effectiveSummary.length}/72
                </span>
              )}
              <DropdownMenu>
                <Hint label="Recent commit messages">
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Recent commit messages"
                      className="absolute right-8"
                      disabled={messageHistory.length === 0}
                    >
                      <History className="size-3.5 text-muted" />
                    </Button>
                  </DropdownMenuTrigger>
                </Hint>
                <DropdownMenuContent align="end" side="top" className="max-w-96">
                  <DropdownMenuLabel>Recent messages</DropdownMenuLabel>
                  {messageHistory.map((entry, index) => (
                    <DropdownMenuItem
                      key={entry}
                      onClick={() => {
                        historyCursor.current = index;
                        recallMessage(entry);
                        summaryRef.current?.focus();
                      }}
                    >
                      <span className="max-w-80 truncate font-mono text-xs">{firstLine(entry)}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Hint label={aiBusy ? 'Stop generating' : 'Generate message with AI'}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={aiBusy ? 'Stop generating the commit message' : 'Generate commit message with AI'}
                  className="absolute right-1.5"
                  disabled={reviewBusy}
                  onClick={() => void generateMessage()}
                >
                  {aiBusy ? (
                    <RunesLoader size={14} glyphs={1} />
                  ) : (
                    <Sparkles className="size-3.5 text-primary" />
                  )}
                </Button>
              </Hint>
            </div>
            <div className="mx-3 h-px bg-border-subtle" />
            <Textarea
              ref={attachMessageBox}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.blur();
                  useUi.getState().focusGraph();
                  return;
                }
                if (e.key === 'Backspace' && body.length === 0) {
                  e.preventDefault();
                  summaryRef.current?.focus();
                }
              }}
              placeholder="Description — what changed and why  ·  ⌘⏎ to commit"
              aria-label="Commit description"
              className={cn(
                'min-h-[72px] resize-none rounded-none border-0 bg-transparent px-3 py-2 font-mono text-xs leading-relaxed text-foreground shadow-none focus-visible:ring-0 focus-visible:border-0',
                commitBoxHeight === null ? 'max-h-[260px]' : 'max-h-[600px] overflow-y-auto',
              )}
            />
          </div>
          <div className="mt-2 flex w-full min-w-0 flex-col gap-2">
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
              <Checkbox checked={amend} onCheckedChange={(v) => handleAmendChange(v === true)} />
              <Undo2 className="size-3" /> Amend
            </label>
            <Hint label={coAuthors.length > 0 ? coAuthors.map((a) => a.name).join(', ') : 'Add co-authors'}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted"
                aria-label="Add co-authors"
                onClick={() => setCoAuthorsOpen(true)}
              >
                <Users className="size-3" />
                {coAuthors.length > 0 ? `${coAuthors.length} co-author${coAuthors.length === 1 ? '' : 's'}` : 'Co-authors'}
              </Button>
            </Hint>
            </div>
            <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
            <Hint label={`Split the changes into atomic commits with AI (${modKey()}+⇧A)`}>
              <Button
                variant="outline"
                size="sm"
                disabled={reviewBusy || committing || aiBusy || atomicBusy || !hasChanges}
                onClick={() => void generateAtomicPlan()}
              >
                <Layers className="size-3 text-primary" />
                Atomic commits
              </Button>
            </Hint>
            <Hint label="Run a local CLI agent over your changes and collect draft review comments">
              <Button
                variant="outline"
                size="sm"
                disabled={reviewBusy || committing || aiBusy}
                onClick={() => openReviewStart({ kind: 'working', label: 'Working changes' })}
              >
                <Bot className="size-3 text-primary" />
                Run agent
              </Button>
            </Hint>
            <Hint label="Review staged changes with AI before committing">
              <Button
                variant="outline"
                size="sm"
                disabled={reviewBusy || committing || aiBusy}
                onClick={() => void reviewStaged()}
              >
                {reviewBusy ? (
                  <RunesLoader size={14} />
                ) : (
                  <SearchCheck className="size-3 text-primary" />
                )}
                Review
              </Button>
            </Hint>
            <Hint label="Save the summary and description as a reusable quick commit">
              <Button
                variant="outline"
                size="sm"
                disabled={
                  committing ||
                  !summary.trim() ||
                  amend ||
                  repo?.state === 'merge' ||
                  repo?.state === 'rebase' ||
                  conflicts.length > 0
                }
                onClick={saveQuickCommit}
              >
                <BookmarkPlus className="size-3 text-primary" />
                Save quick commit
              </Button>
            </Hint>
            {(repo?.state === 'merge' || repo?.squashPending) && (
              <Hint
                label={
                  repo?.squashPending
                    ? 'Reset the working copy to the state before the squash merge started'
                    : 'Reset the working copy to the state before the merge started'
                }
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="text-danger hover:text-danger"
                  onClick={() => void abortMergeFlow(path)}
                >
                  {repo?.squashPending ? 'Abort squash merge' : 'Abort merge'}
                </Button>
              </Hint>
            )}
            </div>
            <div className="flex w-full min-w-0 justify-end">
            <Button
              size="sm"
              className="max-w-full shrink"
              disabled={
                committing ||
                aiBusy ||
                (!summary.trim() && !amend) ||
                (allStaged.length === 0 && !amend && repo?.state !== 'merge')
              }
              onClick={() => void commit()}
            >
              {committing && <Spinner className="text-primary-foreground" />}
              {amend
                ? 'Amend commit'
                : `Commit${allStaged.length > 0 ? ` ${allStaged.length} file${allStaged.length === 1 ? '' : 's'}` : ''}`}
            </Button>
          </div>
          </div>
          </div>
        </div>
      )}
      </div>

      {fileMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setFileMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: fileMenu.x, top: fileMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            {menuMulti ? (
              <>
                <DropdownMenuLabel>{menuMulti.paths.length} files selected</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => void stageMany(menuMulti.paths, menuMulti.staged)}>
                  {menuMulti.staged ? <Minus /> : <Plus />}{' '}
                  {menuMulti.staged ? (
                    <><ShortcutLabel text="Unstage" shortcutKey="u" /> {menuMulti.paths.length} files</>
                  ) : (
                    <><ShortcutLabel text="Stage" shortcutKey="s" /> {menuMulti.paths.length} files</>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => useUi.getState().openDialog('createStash', { paths: menuMulti.paths })}
                >
                  <Archive /> <ShortcutLabel text="Stash" shortcutKey="a" /> {menuMulti.paths.length} files…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onClick={() => requestDiscardMany(menuMulti.paths, menuMulti.staged)}>
                  <Trash2 /> <ShortcutLabel text="Discard" shortcutKey="d" /> changes in {menuMulti.paths.length} files…
                  <MenuShortcut id="git.discard" />
                </DropdownMenuItem>
              </>
            ) : (
            <>
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{fileMenu.file.path}</DropdownMenuLabel>
            {fileMenu.staged ? (
              <>
                <DropdownMenuItem
                  onClick={() => void run(() => ipc.unstageFile(path, fileMenu.file.path), 'Unstage failed')}
                >
                  <Minus /> <ShortcutLabel text="Unstage file" shortcutKey="u" />
                </DropdownMenuItem>
                <DropdownMenuItem destructive onClick={() => requestDiscard(fileMenu.file, true)}>
                  <Trash2 /> <ShortcutLabel text="Discard changes…" shortcutKey="d" />
                  <MenuShortcut id="git.discard" />
                </DropdownMenuItem>
              </>
            ) : (
              <>
                <DropdownMenuItem
                  onClick={() => void run(() => ipc.stageFile(path, fileMenu.file.path), 'Stage failed')}
                >
                  <Plus /> <ShortcutLabel text="Stage file" shortcutKey="s" />
                </DropdownMenuItem>
                <DropdownMenuItem destructive onClick={() => requestDiscard(fileMenu.file)}>
                  <Trash2 /> <ShortcutLabel text="Discard changes…" shortcutKey="d" />
                  <MenuShortcut id="git.discard" />
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem
              onClick={() => useUi.getState().openDialog('createStash', { paths: [fileMenu.file.path] })}
            >
              <Archive /> <ShortcutLabel text="Stash this file…" shortcutKey="a" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openEditor(fileMenu.file.path)}>
              <Pencil /> <ShortcutLabel text="Edit file" shortcutKey="e" />
            </DropdownMenuItem>
            {editor && (
              <DropdownMenuItem onClick={() => void openInEditor(editor.id, `${path}/${fileMenu.file.path}`)}>
                <Code /> <ShortcutLabel text="Open in" shortcutKey="o" /> {editor.label}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => useUi.getState().openFileHistory(fileMenu.file.path)}>
              <History /> <ShortcutLabel text="File history" shortcutKey="h" />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!hasCommittedHistory(fileMenu.file)}
              onClick={() => useUi.getState().openBlame(fileMenu.file.path)}
            >
              <UserRoundSearch />{' '}
              {hasCommittedHistory(fileMenu.file) ? (
                <ShortcutLabel text="Blame" shortcutKey="b" />
              ) : (
                'Blame (no commits yet)'
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                void ipc
                  .openPath(`${path}/${fileMenu.file.path}`)
                  .catch((error) =>
                    toast.error(
                      `Could not open the file: ${(error as { message?: string }).message ?? error}`,
                    ),
                  )
              }
            >
              <ExternalLink /> <ShortcutLabel text="Open in external app" shortcutKey="x" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                void ipc
                  .revealPath(`${path}/${fileMenu.file.path}`)
                  .catch((error) =>
                    toast.error(
                      `Could not reveal the file: ${(error as { message?: string }).message ?? error}`,
                    ),
                  )
              }
            >
              <FolderOpen />{' '}
              {isMac ? (
                <ShortcutLabel text="Show in Finder" shortcutKey="w" />
              ) : (
                <ShortcutLabel text="Show in file manager" shortcutKey="w" />
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(fileMenu.file.path);
                toast.success('Path copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(`${path}/${fileMenu.file.path}`);
                toast.success('Absolute path copied');
              }}
            >
              <Copy /> Copy absolute path
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {ignoreChoicesFor(fileMenu.file.path).map((choice, index) => (
              <DropdownMenuItem
                key={choice.pattern}
                onClick={() => void addToGitignore(path, choice, refreshStatus)}
              >
                <EyeOff />{' '}
                {index === 0 ? <ShortcutLabel text={choice.label} shortcutKey="i" /> : <span className="max-w-64 truncate">{choice.label}</span>}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onClick={() => {
                const file = fileMenu.file;
                void confirmGuarded(
                  {
                    title: 'Delete file?',
                    description:
                      file.unstaged === 'untracked'
                        ? 'The file is untracked — deleting it cannot be undone.'
                        : 'The file will be removed from your working tree. It can be restored with Discard (the deletion shows as a change).',
                    path: file.path,
                    confirmLabel: 'Delete',
                    destructive: true,
                  },
                  {
                    confirmEnabled: () => useSettings.getState().confirmDeleteFile,
                    onDismiss: () => useSettings.getState().setConfirmDeleteFile(false),
                  },
                ).then((ok) => {
                  if (ok) void run(() => ipc.deleteFile(path, file.path), 'Delete failed');
                });
              }}
            >
              <Trash2 /> <ShortcutLabel text="Delete file…" shortcutKey="t" />
            </DropdownMenuItem>
            </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <AiResultDialog
        open={reviewExpanded && ((!!review && reviewCurrent) || reviewBusy)}
        onOpenChange={(open) => !open && setReviewExpanded(false)}
        title="AI review"
        icon={<SearchCheck className="size-4 text-primary" />}
        text={review?.text ?? ''}
        streaming={reviewBusy}
        onStop={stopReview}
      />

      <AtomicCommitsDialog
        open={atomicPlan !== null}
        onOpenChange={(open) => {
          if (!open && !atomicBusy) cancelAtomic();
        }}
        plan={atomicPlan ?? EMPTY_PLAN}
        files={atomicFiles}
        busy={atomicBusy}
        onApprove={(commits) => void approveAtomicPlan(commits)}
        onRetry={(note) => void generateAtomicPlan(note)}
        onCancel={cancelAtomic}
      />

      <HookFailedDialog
        open={hookFailure !== null}
        output={hookFailure?.output ?? ''}
        onRetry={() => {
          setHookFailure(null);
          void commit();
        }}
        onSkip={() => {
          setHookFailure(null);
          void commit({ skipHooks: true });
        }}
        onClose={() => setHookFailure(null)}
      />

      {coAuthorsOpen && (
        <CoAuthorsDialog
          repoPath={path}
          selected={coAuthors}
          onClose={() => setCoAuthorsOpen(false)}
          onApply={(authors) => {
            setMessage(joinCommitMessage(summary, setCoAuthors(body, authors)));
            useCommitDraft.getState().rememberCoAuthors(authors);
            setCoAuthorsOpen(false);
          }}
        />
      )}
    </div>
  );
}
