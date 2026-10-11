import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Archive, Compass, GitBranchPlus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Hint,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from '@darkmagicstudios/design-system';
import type { CommitFileInfo, CommitInfo, ReflogEntry } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';
import { CommitDetails } from '@/features/inspector/CommitDetails';
import { useUndo } from '@/features/history/undoStore';
import { useRepo } from '@/features/repository/store';
import { useReflog } from './store';

const PAGE_LIMIT = 100;

export function ReflogDialog({ onDone }: { onDone: () => Promise<void> }) {
  const open = useReflog((s) => s.open);
  const closeDialog = useReflog((s) => s.closeDialog);
  const refname = useReflog((s) => s.refname);
  const setRefname = useReflog((s) => s.setRefname);
  const unreachableOnly = useReflog((s) => s.unreachableOnly);
  const setUnreachableOnly = useReflog((s) => s.setUnreachableOnly);
  const selectedOid = useReflog((s) => s.selectedOid);
  const setSelectedOid = useReflog((s) => s.setSelectedOid);
  const repo = useRepo((s) => s.repo);
  const branches = useRepo((s) => s.branches);
  const path = repo?.path ?? '';

  const [entries, setEntries] = useState<ReflogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyOid, setBusyOid] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommitInfo | null>(null);
  const [diffs, setDiffs] = useState<CommitFileInfo[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  const loadFirst = useCallback(async () => {
    if (!path) return;
    const token = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await ipc.reflogList(path, refname, PAGE_LIMIT, 0);
      if (requestRef.current !== token) return;
      setEntries(page);
      setHasMore(page.length === PAGE_LIMIT);
    } catch (e) {
      if (requestRef.current !== token) return;
      setError((e as { message?: string }).message ?? 'Could not load the reflog');
      setEntries([]);
      setHasMore(false);
    } finally {
      if (requestRef.current === token) setLoading(false);
    }
  }, [path, refname]);

  useEffect(() => {
    if (!open) return;
    setSelectedOid(null);
    scrollRef.current?.scrollTo({ top: 0 });
    void loadFirst();
  }, [open, loadFirst, setSelectedOid]);

  const loadMore = useCallback(async () => {
    if (!path || loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const page = await ipc.reflogList(path, refname, PAGE_LIMIT, entries.length);
      setEntries((prev) => [...prev, ...page]);
      setHasMore(page.length === PAGE_LIMIT);
    } catch (e) {
      failToast('Loading more reflog entries', e);
    } finally {
      setLoadingMore(false);
    }
  }, [path, refname, entries.length, loading, loadingMore, hasMore]);

  const filtered = useMemo(
    () => (unreachableOnly ? entries.filter((entry) => !entry.reachable) : entries),
    [entries, unreachableOnly],
  );

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 68,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();

  useEffect(() => {
    const last = items[items.length - 1];
    if (last && last.index >= filtered.length - 20 && hasMore && !loading && !loadingMore) {
      void loadMore();
    }
  }, [items, filtered.length, hasMore, loading, loadingMore, loadMore]);

  const loadDetail = useCallback(
    async (oid: string) => {
      if (!path) return;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const [commit, files] = await Promise.all([
          ipc.commitInfo(path, oid),
          ipc.commitFiles(path, oid),
        ]);
        setDetail(commit);
        setDiffs(files);
      } catch (e) {
        setDetail(null);
        setDiffs([]);
        setDetailError((e as { message?: string }).message ?? 'Could not load commit details');
      } finally {
        setDetailLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    if (!open || !selectedOid) {
      setDetail(null);
      setDiffs([]);
      setDetailError(null);
      return;
    }
    void loadDetail(selectedOid);
  }, [open, selectedOid, loadDetail]);

  const refreshAfter = useCallback(async () => {
    await onDone();
    await loadFirst();
  }, [onDone, loadFirst]);

  const restoreBranch = useCallback(
    async (entry: ReflogEntry) => {
      if (busyOid || !path) return;
      const short = entry.newOid.slice(0, 7);
      const name = `recovered/${short}`;
      setBusyOid(entry.newOid);
      try {
        const result = await useUndo.getState().tracked({
          path,
          kind: 'branchCreate',
          label: `restore ${short} as ${name}`,
          extra: { branch: name, oid: entry.newOid },
          action: () => ipc.reflogRestore(path, entry.newOid, 'branch', name),
        });
        const actual = result.branch ?? name;
        if (actual !== name) {
          useUndo.setState((s) => {
            const idx = s.undoStack.length - 1;
            const last = s.undoStack[idx];
            if (!last || last.repoPath !== path || last.extra.branch !== name) return s;
            const patched = {
              ...last,
              label: `restore ${short} as ${actual}`,
              extra: { ...last.extra, branch: actual },
            };
            return { undoStack: [...s.undoStack.slice(0, idx), patched] };
          });
        }
        toast.success(`Restored as branch ${actual}`);
        await refreshAfter();
      } catch (e) {
        failToast('Restore as branch', e);
      } finally {
        setBusyOid(null);
      }
    },
    [busyOid, path, refreshAfter],
  );

  const checkoutEntry = useCallback(
    async (entry: ReflogEntry) => {
      if (busyOid || !path) return;
      const short = entry.newOid.slice(0, 7);
      setBusyOid(entry.newOid);
      try {
        await useUndo.getState().tracked({
          path,
          kind: 'checkout',
          label: `check out ${short} detached`,
          action: () => ipc.reflogRestore(path, entry.newOid, 'checkout'),
        });
        toast.success(`Checked out ${short} detached`);
        await refreshAfter();
      } catch (e) {
        failToast('Detached checkout', e);
      } finally {
        setBusyOid(null);
      }
    },
    [busyOid, path, refreshAfter],
  );

  const resetHard = useCallback(
    async (entry: ReflogEntry) => {
      if (busyOid || !path) return;
      const short = entry.newOid.slice(0, 7);
      const ok = await confirmDialog({
        title: `Reset hard to ${short}?`,
        description:
          'This moves the current branch, index and working tree to the selected commit. Uncommitted work is discarded. The move itself stays undoable.',
        confirmLabel: 'Reset hard',
        destructive: true,
      });
      if (!ok) return;
      setBusyOid(entry.newOid);
      try {
        const status = await ipc.status(path);
        const clean = status.files.every(
          (file) => file.staged === null && file.unstaged === 'untracked',
        );
        if (!clean) {
          toast.error('Working tree is not clean — commit or stash before a hard reset');
          return;
        }
        await useUndo.getState().tracked({
          path,
          kind: 'reset',
          label: `reset hard to ${short}`,
          action: () => ipc.reflogRestore(path, entry.newOid, 'reset-hard'),
        });
        toast.success(`Reset hard to ${short}`);
        await refreshAfter();
      } catch (e) {
        failToast('Reset hard', e);
      } finally {
        setBusyOid(null);
      }
    },
    [busyOid, path, refreshAfter],
  );

  const refOptions = useMemo(() => {
    const locals = branches.filter((branch) => !branch.isRemote).map((branch) => branch.name);
    return ['HEAD', ...locals];
  }, [branches]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDialog()}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Reflog time-machine</DialogTitle>
          <DialogDescription>
            Every move HEAD ever made, newest first. Restore lost commits as a branch, check them
            out detached, or reset hard with an undo entry.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
          <Archive className="mt-0.5 size-4 shrink-0" />
          <span>
            Reflog entries expire when git garbage-collects them, usually after 90 days. Restore
            anything valuable as a branch before it is gone for good.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select value={refname} onValueChange={setRefname}>
            <SelectTrigger className="h-8 w-52 font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {refOptions.map((option) => (
                <SelectItem key={option} value={option} className="font-mono text-xs">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <Checkbox
              checked={unreachableOnly}
              onCheckedChange={(value) => setUnreachableOnly(value === true)}
            />
            Unreachable only
          </label>
          <span className="ml-auto text-xs text-faint">
            {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Spinner size={16} />
            Loading reflog…
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-10">
            <p className="text-sm text-danger [overflow-wrap:anywhere]">{error}</p>
            <Button variant="outline" onClick={() => void loadFirst()}>
              Retry
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted">
            {entries.length === 0 ? 'No reflog entries yet.' : 'No unreachable entries — nothing is lost.'}
          </div>
        ) : (
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border-subtle">
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {items.map((item) => {
                const entry = filtered[item.index];
                const selected = selectedOid === entry.newOid;
                const busy = busyOid === entry.newOid;
                return (
                  <div
                    key={`${entry.refname}:${entry.index}`}
                    className="absolute left-0 top-0 w-full"
                    style={{ height: item.size, transform: `translateY(${item.start}px)` }}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedOid(selected ? null : entry.newOid)}
                      className={`flex h-full w-full items-center gap-3 border-b border-border-subtle px-3 py-2 text-left ${
                        selected ? 'bg-primary/10' : 'hover:bg-surface-raised'
                      }`}
                    >
                      <span className="w-16 shrink-0 font-mono text-xs text-muted">
                        {entry.newOid.slice(0, 8)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground" title={entry.message}>
                          {entry.message || '(no message)'}
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {entry.committer.name} · {timeAgo(entry.time)}
                        </span>
                      </span>
                      {!entry.reachable && <Badge tone="danger">Unreachable</Badge>}
                      <span className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <Hint label="Restore as new branch">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label="Restore as new branch"
                            onClick={() => void restoreBranch(entry)}
                          >
                            <GitBranchPlus className="size-4" />
                          </Button>
                        </Hint>
                        <Hint label="Check out detached">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label="Check out detached"
                            onClick={() => void checkoutEntry(entry)}
                          >
                            <Compass className="size-4" />
                          </Button>
                        </Hint>
                        <Hint label="Reset hard here">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label="Reset hard here"
                            className="text-danger hover:text-danger"
                            onClick={() => void resetHard(entry)}
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        </Hint>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
            {loadingMore && (
              <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted">
                <Spinner size={14} />
                Loading more…
              </div>
            )}
          </div>
        )}
        {detailLoading && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Spinner size={14} />
            Loading commit details…
          </div>
        )}
        {detailError && <p className="text-xs text-danger [overflow-wrap:anywhere]">{detailError}</p>}
        {detail && !detailLoading && (
          <div className="max-h-64 min-h-0 overflow-y-auto rounded-md border border-border-subtle">
            <CommitDetails
              commit={detail}
              diffs={diffs}
              loading={false}
              error={null}
              onRetry={() => selectedOid && void loadDetail(selectedOid)}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
