import { failToast, DONE } from '@/shared/copy';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Columns2, Copy, FileText, GitMerge, History, Minus, Plus, RotateCcw, Rows3, TextSelect, Trash2, UserRoundSearch, WholeWord, WrapText, X } from 'lucide-react';
import type { CommitFileInfo, FileDiff } from '@darkmagicstudios/core';
import { hasCommittedHistory } from '@darkmagicstudios/core';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  Separator,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { confirmDialog } from '@/components/confirm';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import type { LineMenuInfo } from './VirtualDiff';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useShortcuts } from '@/shared/useShortcuts';
import { captureSelectionRanges, useKeepSelection } from '@/shared/useKeepSelection';
import { useUi, type CenterDiffTarget } from '@/features/ui/store';
import { DiffViewer } from './DiffViewer';
import { stableHunkId, wrapUnavailable } from './diffShared';
import { useDiffFind } from './diffSearch';
import { useDiffSelectAll } from './diffCopy';
import { changeBlocks, DiffMinimap, scrollToFraction } from './DiffMinimap';
import { jumpToChange, registerChangeJump } from './changeJump';

export function DiffPanel({ target }: { target: CenterDiffTarget }) {
  const repo = useRepo((s) => s.repo);
  const status = useRepo((s) => s.status);
  const stashes = useRepo((s) => s.stashes);
  const statusVersion = useRepo((s) => s.statusVersion);
  const refreshStatus = useRepo((s) => s.refreshStatus);
  const closeCenterDiff = useUi((s) => s.closeCenterDiff);
  const openCenterDiff = useUi((s) => s.openCenterDiff);
  const hasTabs = useUi((s) => s.centerTabs.length > 0);
  const openFileHistory = useUi((s) => s.openFileHistory);
  const openBlame = useUi((s) => s.openBlame);
  const diffView = useUi((s) => s.diffView);
  const setDiffView = useUi((s) => s.setDiffView);
  const wordDiff = useUi((s) => s.wordDiff);
  const setWordDiff = useUi((s) => s.setWordDiff);
  const fullFileDiff = useUi((s) => s.fullFileDiff);
  const setFullFileDiff = useUi((s) => s.setFullFileDiff);
  const wrapLines = useUi((s) => s.wrapLines);
  const setWrapLines = useUi((s) => s.setWrapLines);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pickMode, setPickMode] = useState(false);
  const [picks, setPicks] = useState<Record<string, 'old' | 'new'>>({});
  const [applying, setApplying] = useState(false);
  const loadedKey = useRef<string | null>(null);
  const requestSeq = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [lineMenu, setLineMenu] = useState<{
    x: number;
    y: number;
    info: LineMenuInfo;
    selection: string;
    ranges: Range[];
  } | null>(null);
  useKeepSelection(lineMenu?.ranges ?? null);
  const textDiff = diff && !diff.isBinary && !diff.isImage ? diff : null;
  const { findBar, search } = useDiffFind(textDiff, scrollRef);
  const { selectAllOverlay, selectSide } = useDiffSelectAll(textDiff, scrollRef);

  const path = repo?.path ?? '';
  const [uncappedKey, setUncappedKey] = useState<string | null>(null);
  const targetKey = `${path}|${target.path}|${target.oid ?? ''}|${target.staged ?? false}`;
  const uncapped = uncappedKey === targetKey;
  const isWorkingCopy = target.oid === undefined;
  const [commitFileList, setCommitFileList] = useState<CommitFileInfo[]>([]);
  const commitFiles = useMemo(() => commitFileList.map((f) => f.path), [commitFileList]);
  const pickEligible =
    isWorkingCopy && !target.staged && !!textDiff && textDiff.hunks.length > 0 && !fullFileDiff;
  const hunkIds = useMemo(() => (textDiff ? textDiff.hunks.map(stableHunkId) : []), [textDiff]);
  const pickedCount = useMemo(() => hunkIds.filter((id) => picks[id]).length, [hunkIds, picks]);
  const revertCount = useMemo(
    () => hunkIds.filter((id) => picks[id] === 'old').length,
    [hunkIds, picks],
  );
  const allDecided = hunkIds.length > 0 && pickedCount === hunkIds.length;

  useEffect(() => {
    setPicks({});
    setApplying(false);
  }, [path, target.path]);

  useEffect(() => {
    setPicks((prev) => {
      const ids = new Set(hunkIds);
      const next: Record<string, 'old' | 'new'> = {};
      let changed = false;
      for (const [id, side] of Object.entries(prev)) {
        if (ids.has(id)) next[id] = side;
        else changed = true;
      }
      if (!changed && Object.keys(next).length === Object.keys(prev).length) return prev;
      return next;
    });
  }, [hunkIds]);

  useEffect(() => {
    if (!pickEligible) {
      setPickMode(false);
      setPicks({});
    }
  }, [pickEligible]);

  useEffect(() => {
    if (!path || !target.oid) {
      setCommitFileList([]);
      return;
    }
    let cancelled = false;
    const stash = stashes.find((s) => s.oid === target.oid);
    void (stash ? ipc.stashFiles(path, stash.index) : ipc.commitFiles(path, target.oid))
      .then((files) => {
        if (!cancelled) setCommitFileList(files);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path, target.oid, stashes]);

  const workingSiblings = useMemo(
    () =>
      isWorkingCopy && status
        ? status.files
            .filter((f) => (target.staged ? f.staged : f.unstaged))
            .map((f) => f.path)
        : [],
    [isWorkingCopy, status, target.staged],
  );
  const siblings = isWorkingCopy ? workingSiblings : commitFiles;
  const fileIndex = siblings.indexOf(target.path);

  const goFile = (direction: 1 | -1) => {
    if (fileIndex < 0) return;
    const next = siblings[fileIndex + direction];
    if (!next) return;
    if (target.oid) {
      const entry = commitFileList.find((f) => f.path === next);
      openCenterDiff({
        path: next,
        oid: entry?.sourceOid ?? target.oid,
        oldPath: entry?.oldPath ?? null,
      });
    } else {
      const staged = target.staged ?? false;
      useUi.getState().selectFile({ path: next, staged });
      openCenterDiff({ path: next, staged });
    }
  };

  const goFileRef = useRef(goFile);
  goFileRef.current = goFile;
  const jumpChangeRef = useRef<(direction: 1 | -1) => void>(() => {});

  useShortcuts(
    useMemo(
      () => [
        { id: 'diff.prevFile', handler: () => goFileRef.current(-1), skipInInput: true },
        { id: 'diff.nextFile', handler: () => goFileRef.current(1), skipInInput: true },
        { id: 'diff.prevChange', handler: () => jumpChangeRef.current(-1), skipInInput: true },
        { id: 'diff.nextChange', handler: () => jumpChangeRef.current(1), skipInInput: true },
      ],
      [],
    ),
  );

  useEffect(() => {
    if (!isWorkingCopy || !status) return;
    const entry = status.files.find((f) => f.path === target.path);
    const stillHasThisSide = target.staged ? !!entry?.staged : !!entry?.unstaged;
    if (stillHasThisSide) return;
    const hasOtherSide = target.staged ? !!entry?.unstaged : !!entry?.staged;
    if (hasOtherSide) openCenterDiff({ path: target.path, staged: !target.staged });
    else closeCenterDiff();
  }, [status, isWorkingCopy, target.path, target.staged, openCenterDiff, closeCenterDiff]);

  const blocks = useMemo(
    () => (diff && !diff.isBinary && !diff.isImage ? changeBlocks(diff, diffView) : []),
    [diff, diffView],
  );

  const autoJumpKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!diff || loading) return;
    const key = `${path}|${target.path}|${target.oid ?? ''}|${target.staged ?? false}`;
    if (autoJumpKey.current === key) return;
    const el = scrollRef.current;
    if (!el) return;
    autoJumpKey.current = key;
    const apply = () => {
      if (blocks.length > 0) scrollToFraction(el, blocks[0].fraction, 'auto');
      else el.scrollTo({ top: 0 });
    };
    apply();
    const applied = el.scrollTop;
    requestAnimationFrame(() => {
      if (autoJumpKey.current === key && applied > 0 && el.scrollTop === 0) apply();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diff, loading, blocks]);

  const jumpChange = (direction: 1 | -1) => jumpToChange(scrollRef.current, blocks, direction);
  jumpChangeRef.current = jumpChange;
  useEffect(() => registerChangeJump((direction) => jumpChangeRef.current(direction)), []);

  const statusEntry = isWorkingCopy
    ? status?.files.find((f) => f.path === target.path)
    : undefined;
  const statusSignature = isWorkingCopy
    ? `${statusEntry?.staged ?? ''}|${statusEntry?.unstaged ?? ''}|${statusVersion}`
    : '';
  const blameable = !isWorkingCopy || !statusEntry || hasCommittedHistory(statusEntry);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    const seq = ++requestSeq.current;
    const key = `${path}|${target.path}|${target.oid ?? ''}|${target.staged ?? false}|${fullFileDiff}|${uncapped}|${reloadToken}`;
    if (loadedKey.current !== key) setLoading(true);
    const context = fullFileDiff ? 10_000_000 : undefined;
    const load = async (): Promise<FileDiff | null> => {
      if (target.oid) {
        const result = await ipc.commitFileDiff(
          path,
          target.oid,
          target.path,
          target.oldPath ?? null,
          context,
          uncapped,
        );
        const untouched =
          result.hunks.length === 0 &&
          result.additions === 0 &&
          result.deletions === 0 &&
          !result.isBinary &&
          !result.isImage;
        return untouched ? null : result;
      }
      return ipc.diffFile(path, target.path, target.staged ?? false, context, uncapped);
    };
    void load()
      .then((result) => {
        if (!cancelled && seq === requestSeq.current) {
          setDiff(result);
          setLoadError(null);
          loadedKey.current = key;
        }
      })
      .catch((error) => {
        if (!cancelled && seq === requestSeq.current) {
          setLoadError(String((error as { message?: string }).message ?? error));
          setDiff(null);
          loadedKey.current = key;
        }
      })
      .finally(() => {
        if (!cancelled && seq === requestSeq.current) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, target.path, target.oid, target.staged, fullFileDiff, uncapped, reloadToken, statusSignature]);

  const runStage = async (op: () => Promise<unknown>, label: string) => {
    try {
      await op();
      await refreshStatus();
    } catch (error) {
      failToast(`${label}`, error);
    }
  };

  const togglePick = (id: string, side: 'old' | 'new') => {
    setPicks((prev) => {
      if (prev[id] === side) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: side };
    });
  };

  const takeAllPicks = (side: 'old' | 'new') => {
    const next: Record<string, 'old' | 'new'> = {};
    for (const id of hunkIds) next[id] = side;
    setPicks(next);
  };

  const applyPicks = async () => {
    if (!allDecided || revertCount === 0 || applying || !textDiff) return;
    const ok = await confirmDialog({
      title: `Revert ${revertCount} hunk${revertCount === 1 ? '' : 's'}?`,
      description:
        'Hunks picked as old go back to the indexed version. Hunks picked as new stay in your working tree. This cannot be undone.',
      path: target.path,
      confirmLabel: 'Revert hunks',
      destructive: true,
    });
    if (!ok) return;
    setApplying(true);
    try {
      const idToIndex = new Map(hunkIds.map((id, index) => [id, index] as const));
      const revertIndices = [...idToIndex.entries()]
        .filter(([id]) => picks[id] === 'old')
        .map(([, index]) => index)
        .sort((a, b) => b - a);
      for (const hunkIndex of revertIndices) {
        await ipc.discardHunk(path, target.path, hunkIndex);
      }
      setPicks({});
      await refreshStatus();
      toast.success(
        revertCount === 1 ? 'Hunk reverted' : `${revertCount} hunks reverted`,
      );
    } catch (error) {
      failToast('Revert hunks', error);
    } finally {
      setApplying(false);
    }
  };

  return (
    <motion.section
      className="flex h-full flex-col bg-background"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`Diff for ${target.path}`}
    >
      <div
        className={cn(
          'glass-bar flex shrink-0 items-center gap-2 border-b border-border-subtle px-3',
          hasTabs ? 'h-8' : 'h-10',
        )}
      >
        {!hasTabs && (
          <Hint
            label={
              <span className="flex items-center gap-1">
                Back to graph <Kbd>Esc</Kbd>
              </span>
            }
          >
            <Button variant="ghost" size="icon-sm" aria-label="Close diff" onClick={closeCenterDiff}>
              <X className="size-4" />
            </Button>
          </Hint>
        )}
        <span className={cn('min-w-0 flex-1 truncate font-mono text-xs', hasTabs && 'text-muted')}>
          {target.path}
        </span>
        {target.oid ? (
          <Badge tone="neutral" className="font-mono">
            {target.oid.slice(0, 8)}
          </Badge>
        ) : (
          <Badge tone={target.staged ? 'success' : 'info'}>{target.staged ? 'staged' : 'unstaged'}</Badge>
        )}
        {diff && !diff.isBinary && !diff.isImage && (
          <span className="shrink-0 text-xs">
            <span className="text-success">+{diff.additions}</span>{' '}
            <span className="text-danger">−{diff.deletions}</span>
          </span>
        )}
        <Separator orientation="vertical" className="mx-1 h-4" />
        <Hint label="Inline diff">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Inline diff"
            className={cn(diffView === 'inline' && 'bg-surface-raised text-foreground')}
            onClick={() => setDiffView('inline')}
          >
            <Rows3 className="size-3.5" />
          </Button>
        </Hint>
        <Hint label="Side-by-side diff">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Side-by-side diff"
            className={cn(diffView === 'split' && 'bg-surface-raised text-foreground')}
            onClick={() => setDiffView('split')}
          >
            <Columns2 className="size-3.5" />
          </Button>
        </Hint>
        <Hint label={wordDiff ? 'Word diff on' : 'Word diff off'}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Toggle word diff"
            className={cn(wordDiff && 'bg-surface-raised text-primary')}
            onClick={() => setWordDiff(!wordDiff)}
          >
            <WholeWord className="size-3.5" />
          </Button>
        </Hint>
        <Hint
          label={
            textDiff && wrapUnavailable(textDiff)
              ? 'Wrapping is off for large files to keep scrolling smooth'
              : wrapLines
                ? 'Lines wrapped — click for horizontal scroll'
                : 'Wrap long lines'
          }
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Toggle line wrapping"
            disabled={!!textDiff && wrapUnavailable(textDiff)}
            className={cn(wrapLines && 'bg-surface-raised text-primary')}
            onClick={() => setWrapLines(!wrapLines)}
          >
            <WrapText className="size-3.5" />
          </Button>
        </Hint>
        <Hint label={fullFileDiff ? 'Whole file shown — click for changes only' : 'Show whole file'}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Toggle whole file view"
            className={cn(fullFileDiff && 'bg-surface-raised text-primary')}
            onClick={() => setFullFileDiff(!fullFileDiff)}
          >
            <FileText className="size-3.5" />
          </Button>
        </Hint>
        <Hint label="File history">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="File history"
            onClick={() => openFileHistory(target.path)}
          >
            <History className="size-3.5" />
          </Button>
        </Hint>
        <Hint
          label={
            !blameable
              ? 'Nothing to blame yet — this file has no commits'
              : target.oid
                ? 'Blame at this commit'
                : 'Blame'
          }
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Blame"
            disabled={!blameable}
            onClick={() => openBlame(target.path, target.oid ?? null)}
          >
            <UserRoundSearch className="size-3.5" />
          </Button>
        </Hint>
        {blocks.length > 0 && (
          <>
            <Separator orientation="vertical" className="mx-1 h-4" />
            <Hint
              label={
                <span className="flex items-center gap-1">
                  Previous change <Kbd>P</Kbd>
                </span>
              }
            >
              <Button variant="ghost" size="icon-sm" aria-label="Previous change" onClick={() => jumpChange(-1)}>
                <ChevronUp className="size-4" />
              </Button>
            </Hint>
            <Hint
              label={
                <span className="flex items-center gap-1">
                  Next change <Kbd>N</Kbd>
                </span>
              }
            >
              <Button variant="ghost" size="icon-sm" aria-label="Next change" onClick={() => jumpChange(1)}>
                <ChevronDown className="size-4" />
              </Button>
            </Hint>
            <span className="text-[10px] text-faint">
              {blocks.length} change{blocks.length === 1 ? '' : 's'}
            </span>
          </>
        )}
        {siblings.length > 1 && fileIndex >= 0 && (
          <>
            <Separator orientation="vertical" className="mx-1 h-4" />
            <Hint
              label={
                <span className="flex items-center gap-1">
                  Previous file <Kbd>[</Kbd>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Previous file"
                disabled={fileIndex <= 0}
                onClick={() => goFile(-1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
            </Hint>
            <span className="text-[10px] tabular-nums text-faint">
              {fileIndex + 1} of {siblings.length}
            </span>
            <Hint
              label={
                <span className="flex items-center gap-1">
                  Next file <Kbd>]</Kbd>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next file"
                disabled={fileIndex >= siblings.length - 1}
                onClick={() => goFile(1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </Hint>
          </>
        )}
        {isWorkingCopy && !target.staged && (
          <Hint
            label={
              !textDiff || textDiff.hunks.length === 0
                ? 'Pick old or new per hunk once changes load'
                : fullFileDiff
                  ? 'Turn off whole-file view to pick hunks'
                  : pickMode
                    ? 'Exit hunk pick mode'
                    : 'Pick old or new for each hunk'
            }
          >
            <Button
              variant="ghost"
              size="sm"
              aria-label="Toggle hunk pick mode"
              disabled={!textDiff || textDiff.hunks.length === 0 || fullFileDiff}
              className={cn(pickMode && 'bg-surface-raised text-primary')}
              onClick={() => {
                setPickMode((on) => !on);
                setPicks({});
              }}
            >
              <GitMerge className="size-3" /> {pickMode ? 'Picking' : 'Pick'}
            </Button>
          </Hint>
        )}
        {isWorkingCopy && (
          <>
            <Separator orientation="vertical" className="mx-1 h-4" />
            {target.staged ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void runStage(() => ipc.unstageFile(path, target.path), 'Unstage')}
              >
                <Minus className="size-3" /> Unstage file
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void runStage(() => ipc.stageFile(path, target.path), 'Stage')}
              >
                <Plus className="size-3" /> Stage file
              </Button>
            )}
          </>
        )}
      </div>
      {pickMode && pickEligible && textDiff && (
        <div className="glass-bar flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
          <Badge tone="info">Live</Badge>
          <span className="text-xs text-muted">
            {pickedCount} of {hunkIds.length} hunks decided
          </span>
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-raised">
            <span
              className={cn(
                'block h-full rounded-full transition-[width] duration-300',
                allDecided ? 'bg-success' : 'bg-primary',
              )}
              style={{ width: `${hunkIds.length === 0 ? 0 : Math.round((pickedCount / hunkIds.length) * 100)}%` }}
            />
          </span>
          <span className="ml-1 flex items-center gap-1">
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => takeAllPicks('old')}>
              Take all old
            </Button>
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => takeAllPicks('new')}>
              Take all new
            </Button>
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => setPicks({})}>
              <RotateCcw className="size-3" /> Reset
            </Button>
          </span>
          <span className="ml-auto">
            <Hint
              label={
                !allDecided
                  ? 'Decide every hunk first'
                  : revertCount === 0
                    ? 'Every hunk keeps the new version — nothing to revert'
                    : `Revert ${revertCount} hunk${revertCount === 1 ? '' : 's'} to the old version`
              }
            >
              <span>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-6 text-[11px]"
                  disabled={!allDecided || revertCount === 0 || applying}
                  onClick={() => void applyPicks()}
                >
                  {applying ? <Spinner className="size-3" /> : <Check className="size-3" />}
                  {applying ? 'Reverting…' : `Revert ${revertCount} to old`}
                </Button>
              </span>
            </Hint>
          </span>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {findBar}
        {selectAllOverlay}
        <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Spinner className="size-5" />
            </div>
          ) : loadError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6">
              <p className="max-w-md text-center text-sm text-danger [overflow-wrap:anywhere]">
                Could not load the diff: {loadError}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setReloadToken((t) => t + 1)}>
                Retry
              </Button>
            </div>
          ) : diff ? (
            <>
              {diff.truncated && (
                <div className="flex items-center gap-3 border-b border-border bg-surface-raised px-3 py-2 text-xs text-muted">
                  <span className="min-w-0 flex-1">
                    Large diff — showing the first {diff.hunks.reduce((n, h) => n + h.lines.length, 0).toLocaleString()} lines.
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setUncappedKey(targetKey)}>
                    Show full diff
                  </Button>
                </div>
              )}
            <DiffViewer
            diff={diff}
            scrollRef={scrollRef}
            search={search}
            onLineContextMenu={(e, info) => {
              e.preventDefault();
              setLineMenu({
                x: e.clientX,
                y: e.clientY,
                info,
                selection: window.getSelection()?.toString() ?? '',
                ranges: captureSelectionRanges(),
              });
            }}
            hunkActions={
              isWorkingCopy && !fullFileDiff
                ? (hunkIndex) => {
                    if (pickMode && pickEligible && textDiff) {
                      const hunk = textDiff.hunks[hunkIndex];
                      if (!hunk) return null;
                      const id = stableHunkId(hunk);
                      const picked = picks[id];
                      return (
                        <span className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Keep old version of hunk ${hunkIndex + 1}`}
                            className={cn(
                              'h-5 px-1.5 text-[10px]',
                              picked === 'old' && 'bg-info/15 text-info',
                            )}
                            onClick={() => togglePick(id, 'old')}
                          >
                            {picked === 'old' && <Check className="size-3" />} Old
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Keep new version of hunk ${hunkIndex + 1}`}
                            className={cn(
                              'h-5 px-1.5 text-[10px]',
                              picked === 'new' && 'bg-success/15 text-success',
                            )}
                            onClick={() => togglePick(id, 'new')}
                          >
                            {picked === 'new' && <Check className="size-3" />} New
                          </Button>
                        </span>
                      );
                    }
                    return (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-5 px-1.5 text-[10px]"
                        onClick={() =>
                          void runStage(
                            () =>
                              target.staged
                                ? ipc.unstageHunk(path, target.path, hunkIndex)
                                : ipc.stageHunk(path, target.path, hunkIndex),
                            'Hunk operation',
                          )
                        }
                      >
                        {target.staged ? (
                          <>
                            <Minus className="size-3" /> Unstage hunk
                          </>
                        ) : (
                          <>
                            <Plus className="size-3" /> Stage hunk
                          </>
                        )}
                      </Button>
                    );
                  }
                : undefined
            }
            />
            </>
          ) : (
            <p className="py-16 text-center text-sm text-faint">
              No diff to show — the change may already be staged or resolved.
            </p>
          )}
        </div>
        {diff && !loading && <DiffMinimap diff={diff} view={diffView} scrollRef={scrollRef} />}
      </div>

      {lineMenu && (
        <DropdownMenu open onOpenChange={(o) => !o && setLineMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: lineMenu.x, top: lineMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom" onCloseAutoFocus={(e) => e.preventDefault()}>
            {isWorkingCopy && lineMenu.info.line.kind !== 'context' && (
              <>
                {target.staged ? (
                  <DropdownMenuItem
                    onClick={() =>
                      void runStage(
                        () =>
                          ipc.unstageLine(
                            path,
                            target.path,
                            lineMenu.info.line.kind,
                            (lineMenu.info.line.kind === 'addition'
                              ? lineMenu.info.line.newLineNo
                              : lineMenu.info.line.oldLineNo) ?? 0,
                          ),
                        'Unstage line',
                      )
                    }
                  >
                    <Minus /> <ShortcutLabel text="Unstage this line" shortcutKey="u" />
                  </DropdownMenuItem>
                ) : (
                  <>
                    <DropdownMenuItem
                      onClick={() =>
                        void runStage(
                          () =>
                            ipc.stageLine(
                              path,
                              target.path,
                              lineMenu.info.line.kind,
                              (lineMenu.info.line.kind === 'addition'
                                ? lineMenu.info.line.newLineNo
                                : lineMenu.info.line.oldLineNo) ?? 0,
                            ),
                          'Stage line',
                        )
                      }
                    >
                      <Plus /> <ShortcutLabel text="Stage this line" shortcutKey="s" />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      destructive
                      onClick={() => {
                        const info = lineMenu.info;
                        void confirmDialog({
                          title: 'Discard this line?',
                          description:
                            'The change on this line will be reverted in your working tree (modified lines are restored to their original text). This cannot be undone.',
                          confirmLabel: 'Discard line',
                          destructive: true,
                        }).then((ok) => {
                          if (ok)
                            void runStage(
                              () =>
                                ipc.discardLine(
                                  path,
                                  target.path,
                                  info.line.kind,
                                  (info.line.kind === 'addition' ? info.line.newLineNo : info.line.oldLineNo) ?? 0,
                                ),
                              'Discard line',
                            );
                        });
                      }}
                    >
                      <Trash2 /> <ShortcutLabel text="Discard this line…" shortcutKey="d" />
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            {lineMenu.selection && (
              <DropdownMenuItem
                onClick={() => {
                  void navigator.clipboard.writeText(lineMenu.selection);
                  toast.success(DONE.copied);
                }}
              >
                <Copy /> <ShortcutLabel text="Copy" shortcutKey="c" />
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(lineMenu.info.line.content);
                toast.success('Line copied');
              }}
            >
              <Copy /> Copy line
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => selectSide(lineMenu.info.side ?? 'new')}
            >
              <TextSelect /> <ShortcutLabel text="Select all" shortcutKey="a" />
              <MenuShortcut id="diff.selectSide" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </motion.section>
  );
}
