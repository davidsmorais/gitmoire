import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, FileDiff as FileDiffIcon } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import type { CommitFileInfo, CommitInfo, CompareResult, FileDiff } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { failToast } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';
import { DiffViewer } from '@/features/diff/DiffViewer';
import { useRepo } from '@/features/repository/store';
import { useCompare } from './store';

type Tab = 'files' | 'ahead' | 'behind';

export const displayRef = (ref: string): string => (/^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 7) : ref);

function CommitList({ commits, total }: { commits: CommitInfo[]; total: number }) {
  if (commits.length === 0) return <p className="px-4 py-8 text-center text-sm text-faint">Nothing here.</p>;
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto">
      {commits.map((commit) => (
        <li key={commit.oid} className="flex items-center gap-2 border-b border-border-subtle px-3 py-1.5 text-sm">
          <span className="font-mono text-xs text-faint">{commit.shortOid}</span>
          <span className="min-w-0 flex-1 truncate">{commit.summary}</span>
          <span className="max-w-32 truncate text-xs text-muted">{commit.author.name}</span>
          <span className="text-xs text-faint">{timeAgo(commit.author.time)}</span>
        </li>
      ))}
      {total > commits.length && (
        <li className="px-3 py-2 text-center text-xs text-faint">…and {total - commits.length} more</li>
      )}
    </ul>
  );
}

export function CompareDialog() {
  const open = useCompare((s) => s.open);
  const base = useCompare((s) => s.base);
  const head = useCompare((s) => s.head);
  const close = useCompare((s) => s.closeCompare);
  const path = useRepo((s) => s.repo?.path ?? '');
  const branches = useRepo((s) => s.branches);
  const [baseName, setBaseName] = useState(base);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('files');
  const [selectedFile, setSelectedFile] = useState<CommitFileInfo | null>(null);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const compareSeq = useRef(0);
  const diffSeq = useRef(0);

  useEffect(() => {
    if (open) setBaseName(base);
  }, [open, base]);

  useEffect(() => {
    if (!open || !path || !baseName || !head) return;
    const mine = ++compareSeq.current;
    setLoading(true);
    setResult(null);
    setSelectedFile(null);
    setDiff(null);
    ipc
      .compareRefs(path, baseName, head)
      .then((next) => {
        if (compareSeq.current !== mine) return;
        setResult(next);
        setSelectedFile(next.files[0] ?? null);
      })
      .catch((error) => {
        if (compareSeq.current === mine) failToast('Compare', error);
      })
      .finally(() => {
        if (compareSeq.current === mine) setLoading(false);
      });
  }, [open, path, baseName, head]);

  useEffect(() => {
    if (!result || !selectedFile) {
      setDiff(null);
      return;
    }
    const mine = ++diffSeq.current;
    const from = result.mergeBase ?? result.baseOid;
    ipc
      .compareFileDiff(path, from, result.headOid, selectedFile.path, selectedFile.oldPath)
      .then((next) => {
        if (diffSeq.current === mine) setDiff(next);
      })
      .catch(() => {
        if (diffSeq.current === mine) setDiff(null);
      });
  }, [path, result, selectedFile]);

  const baseOptions = useMemo(() => {
    const names = branches.filter((b) => b.name !== head).map((b) => b.name);
    return names.includes(baseName) || !baseName ? names : [baseName, ...names];
  }, [branches, head, baseName]);
  const baseLabel = displayRef(baseName);
  const headLabel = displayRef(head);

  const tabs: Array<{ id: Tab; label: string; count: number | null }> = [
    { id: 'files', label: 'Files', count: result?.files.length ?? null },
    { id: 'ahead', label: `Ahead of ${baseLabel}`, count: result?.aheadCount ?? null },
    { id: 'behind', label: `Behind ${baseLabel}`, count: result?.behindCount ?? null },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="flex h-[80vh] max-w-6xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span className="max-w-64 truncate font-mono">{headLabel}</span>
            <span className="text-muted">compared with</span>
            <Select value={baseName} onValueChange={setBaseName}>
              <SelectTrigger className="h-8 w-56 font-mono text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {baseOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {displayRef(name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DialogTitle>
          <DialogDescription>
            Read-only. Files show what {headLabel} changed since it split from {baseLabel}.
            {result && (
              <>
                {' '}
                <ArrowUpFromLine className="inline size-3" /> {result.aheadCount} ahead ·{' '}
                <ArrowDownToLine className="inline size-3" /> {result.behindCount} behind
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 border-b border-border-subtle">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={cn(
                'max-w-64 truncate border-b-2 px-3 py-1.5 text-sm',
                tab === entry.id ? 'border-primary text-foreground' : 'border-transparent text-muted hover:text-foreground',
              )}
            >
              {entry.label}
              {entry.count !== null && <span className="ml-1.5 text-xs text-faint">{entry.count}</span>}
            </button>
          ))}
        </div>
        {loading || !result ? (
          <div className="flex flex-1 items-center justify-center">
            <Spinner className="size-5" />
          </div>
        ) : tab === 'files' ? (
          <div className="flex min-h-0 flex-1 gap-3">
            <ul className="w-72 shrink-0 overflow-y-auto rounded-md border border-border-subtle">
              {result.files.length === 0 && <li className="px-3 py-6 text-center text-sm text-faint">No file changes.</li>}
              {result.files.map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setSelectedFile(file)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-surface-raised',
                      selectedFile?.path === file.path && 'bg-primary/10',
                    )}
                  >
                    <FileDiffIcon className="size-3 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                    <span className="text-success">+{file.additions}</span>
                    <span className="text-danger">−{file.deletions}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div ref={scrollRef} className="min-w-0 flex-1 overflow-auto rounded-md border border-border-subtle">
              {diff ? (
                <DiffViewer diff={diff} scrollRef={scrollRef} />
              ) : (
                <p className="py-16 text-center text-sm text-faint">Pick a file to see its changes.</p>
              )}
            </div>
          </div>
        ) : tab === 'ahead' ? (
          <CommitList commits={result.ahead} total={result.aheadCount} />
        ) : (
          <CommitList commits={result.behind} total={result.behindCount} />
        )}
      </DialogContent>
    </Dialog>
  );
}
