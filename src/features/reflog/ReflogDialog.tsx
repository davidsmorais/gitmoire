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
import type { FileDiff, ReflogEntry } from '@darkmagicstudios/core';
import { ipc, type DiscardSnapshot, type ReflogPreview } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';
import { useUndo } from '@/features/history/undoStore';
import { useRepo } from '@/features/repository/store';
import { useReflog } from './store';
import { TimeMachinePreview } from './TimeMachinePreview';

const PAGE_LIMIT = 100;

type TimelineItem =
  | { id: string; time: number; entry: ReflogEntry; snapshot?: never }
  | { id: string; time: number; entry?: never; snapshot: DiscardSnapshot };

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
  const [snapshots, setSnapshots] = useState<DiscardSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyOid, setBusyOid] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReflogPreview | null>(null);
  const [diffs, setDiffs] = useState<FileDiff[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  const loadFirst = useCallback(async () => {
    if (!path) return;
    const token = ++requestRef.current;
    setLoading(true);
    setHasMore(false);
    setError(null);
    try {
      const [page, discards] = await Promise.all([
        ipc.reflogList(path, refname, PAGE_LIMIT, 0),
        refname === 'HEAD' ? ipc.discardSnapshots(path) : Promise.resolve([]),
      ]);
      if (requestRef.current !== token) return;
      setEntries(page);
      setSnapshots(discards);
      setHasMore(page.length === PAGE_LIMIT);
    } catch (e) {
      if (requestRef.current !== token) return;
      setError((e as { message?: string }).message ?? 'Could not load the reflog');
      setEntries([]);
      setSnapshots([]);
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
    if (!open || !path || loading || loadingMore || !hasMore) return;
    const token = requestRef.current;
    setLoadingMore(true);
    try {
      const page = await ipc.reflogList(path, refname, PAGE_LIMIT, entries.length);
      if (token !== requestRef.current) return;
      setEntries((prev) => [...prev, ...page]);
      setHasMore(page.length === PAGE_LIMIT);
    } catch (e) {
      if (token === requestRef.current) failToast('Loading more reflog entries', e);
    } finally {
      setLoadingMore(false);
    }
  }, [open, path, refname, entries.length, loading, loadingMore, hasMore]);

  const filtered = useMemo(() => {
    const items: TimelineItem[] = entries
      .filter((entry) => !unreachableOnly || !entry.reachable)
      .map((entry) => ({ id: `${entry.refname}:${entry.index}`, time: entry.time, entry }));
    if (!unreachableOnly) {
      const oldest = entries.at(-1)?.time ?? 0;
      items.push(...snapshots
        .filter((snapshot) => !hasMore || snapshot.time > oldest)
        .map((snapshot) => ({ id: snapshot.id, time: snapshot.time, snapshot })));
    }
    return items.sort((a, b) => b.time - a.time);
  }, [entries, snapshots, unreachableOnly, hasMore]);
  const selected = filtered.find((item) => item.id === selectedOid) ?? filtered[0];
  const selectedIndex = selected ? filtered.indexOf(selected) : 0;

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 68,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();

  useEffect(() => {
    const last = items[items.length - 1];
    if ((filtered.length === 0 || (last && last.index >= filtered.length - 20)) && hasMore && !loading && !loadingMore) {
      void loadMore();
    }
  }, [items, filtered.length, hasMore, loading, loadingMore, loadMore]);

  useEffect(() => {
    setDetail(null);
    setDiffs([]);
    setDetailError(null);
    if (!open || !path || !selected || loading) {
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    const load = async () => {
      try {
        const preview = selected.entry
          ? await ipc.reflogPreview(path, selected.entry.oldOid, selected.entry.newOid)
          : null;
        const files = preview?.diffs ?? await ipc.discardSnapshotPreview(path, selected.id);
        if (!cancelled) {
          setDetail(preview);
          setDiffs(files);
        }
      } catch (e) {
        if (!cancelled) setDetailError((e as { message?: string }).message ?? 'Could not load preview');
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [open, path, selected, loading]);

  const refreshAfter = useCallback(async () => {
    await onDone();
    await loadFirst();
    setSelectedOid(null);
  }, [onDone, loadFirst, setSelectedOid]);

  const restoreDiscard = async (snapshot: DiscardSnapshot) => {
    if (busyOid || !path) return;
    if (!await confirmDialog({
      title: 'Apply this snapshot?',
      description: 'Time Machine only changes files that still match the saved state. It saves a new snapshot so you can undo the restore.',
      confirmLabel: 'Apply snapshot',
      destructive: true,
    })) return;
    setBusyOid(snapshot.id);
    try {
      await ipc.discardSnapshotRestore(path, snapshot.id);
      toast.success('Snapshot applied');
      await refreshAfter();
    } catch (e) {
      failToast('Apply snapshot', e);
    } finally {
      setBusyOid(null);
    }
  };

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
          'This moves the current branch, index and working tree to the selected commit. Commit or stash working changes first. You can undo the move.',
        confirmLabel: 'Reset hard',
        destructive: true,
      });
      if (!ok) return;
      setBusyOid(entry.newOid);
      try {
        await useUndo.getState().tracked({
          path,
          kind: 'reset',
          label: `reset hard to ${short}`,
          extra: { timeMachine: 'true' },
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
      <DialogContent className="flex h-[85%] max-w-3xl flex-col gap-2">
        <DialogHeader className="shrink-0">
          <DialogTitle>Time Machine</DialogTitle>
          <DialogDescription>
            Scrub through recorded HEAD moves and discarded changes. Preview a state without touching your working copy.
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
          <Archive className="mt-0.5 size-4 shrink-0" />
          <span>
            Git can expire reflog entries. Time Machine keeps the latest 100 discard and restore snapshots locally.
          </span>
        </div>
        {filtered.length > 1 && (
          <input
            type="range"
            aria-label="Scrub timeline"
            min={0}
            max={filtered.length - 1}
            value={selectedIndex}
            onChange={(event) => {
              const index = Number(event.target.value);
              setSelectedOid(filtered[index].id);
              virtualizer.scrollToIndex(index);
            }}
            className="w-full shrink-0 accent-primary"
          />
        )}
        <div className="flex shrink-0 flex-wrap items-center gap-3">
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
        ) : filtered.length === 0 && !hasMore ? (
          <div className="py-10 text-center text-sm text-muted">
            {entries.length === 0 ? 'No reflog entries yet.' : 'No unreachable entries — nothing is lost.'}
          </div>
        ) : (
          <div
            ref={scrollRef}
            role="region"
            aria-label="Timeline entries"
            className="min-h-28 flex-[2_1_0%] overflow-y-auto rounded-md border border-border-subtle"
          >
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {items.map((item) => {
                const { entry, snapshot, id, time } = filtered[item.index];
                const active = selected?.id === id;
                const message = entry?.message || (snapshot
                  ? `${snapshot.isRestore ? 'Snapshot restore' : 'Discard snapshot'} · ${snapshot.files.length} ${snapshot.files.length === 1 ? 'file' : 'files'}`
                  : '(no message)');
                return (
                  <div
                    key={id}
                    className={`absolute left-0 top-0 flex w-full items-center border-b border-border-subtle px-3 ${active ? 'bg-primary/10' : 'hover:bg-surface-raised'}`}
                    style={{ height: item.size, transform: `translateY(${item.start}px)` }}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedOid(id)}
                      className="flex h-full min-w-0 flex-1 items-center gap-3 py-2 text-left"
                    >
                      <span className="w-16 shrink-0 font-mono text-xs text-muted">
                        {entry ? entry.newOid.slice(0, 8) : <Archive className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground" title={message}>
                          {message}
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {entry ? `${entry.committer.name} · ` : ''}{timeAgo(time)}
                        </span>
                      </span>
                      {entry && !entry.reachable && <Badge tone="danger">Unreachable</Badge>}
                    </button>
                    {entry ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <Hint label="Restore as new branch">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busyOid !== null}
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
                            disabled={busyOid !== null}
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
                            disabled={busyOid !== null}
                            aria-label="Reset hard here"
                            className="text-danger hover:text-danger"
                            onClick={() => void resetHard(entry)}
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        </Hint>
                      </span>
                    ) : snapshot && (
                      <Button variant="outline" size="sm" disabled={busyOid !== null} onClick={() => void restoreDiscard(snapshot)}>
                        {snapshot.isRestore ? 'Undo restore' : 'Restore discard'}
                      </Button>
                    )}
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
            {!hasMore && <p className="px-3 py-2 text-xs text-muted">End of recorded history.</p>}
          </div>
        )}
        {selected && !loading && (
          <div className="flex min-h-28 flex-[3_1_0%] flex-col">
            {detailLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Spinner size={14} />
                Loading preview…
              </div>
            ) : detailError ? (
              <p className="text-xs text-danger [overflow-wrap:anywhere]">{detailError}</p>
            ) : (
              <TimeMachinePreview history={detail} diffs={diffs} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
