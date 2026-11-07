import { useEffect, useMemo, useState } from 'react';
import { GitBranch } from 'lucide-react';
import type { CommitInfo } from '@darkmagicstudios/core';
import { layoutGraph } from '@darkmagicstudios/core';
import { Spinner, cn } from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import {
  CommitRow,
  GraphTailDefs,
  gutterWidthFor,
  laneWidthFor,
} from '@/features/graph/GraphRow';
import type { GraphColumns } from '@/features/ui/store';

const LIMIT = 18;

const MINI_COLUMNS: GraphColumns = {
  refs: false,
  message: true,
  author: false,
  hash: false,
  date: false,
};

export function MiniCommitGraph({
  repoPath,
  className,
  onOpenCommit,
}: {
  repoPath: string | null;
  className?: string;
  onOpenCommit?: (oid: string) => void;
}) {
  const [commits, setCommits] = useState<CommitInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoPath) {
      setCommits([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const page = await ipc.history(repoPath, { skip: 0, limit: LIMIT });
        if (cancelled) return;
        setCommits(page.commits);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setCommits([]);
        setLoading(false);
        setError((err as { message?: string }).message ?? String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoPath]);

  const { rows, maxLane } = useMemo(() => {
    if (commits.length === 0) return { rows: [], maxLane: 0 };
    return layoutGraph(commits);
  }, [commits]);

  const laneWidth = laneWidthFor(maxLane);
  const gutterWidth = gutterWidthFor(maxLane, laneWidth);

  const label = repoPath?.split(/[\\/]/).filter(Boolean).pop() ?? '';

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          <GitBranch className="size-3 shrink-0" />
          <span className="truncate">History</span>
        </span>
        {loading && <Spinner className="size-3 shrink-0" />}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <GraphTailDefs />
        {!repoPath && (
          <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">Select a repository to preview recent commits.</p>
        )}
        {repoPath && error && (
          <p className="px-3 py-3 text-[11px] text-danger">{error}</p>
        )}
        {repoPath && !error && commits.length === 0 && !loading && (
          <p className="px-3 py-3 text-[11px] text-faint">No commits yet.</p>
        )}
        {repoPath && commits.length > 0 && (
          <div className="py-1">
            <p className="truncate px-3 pb-1 font-mono text-[10px] text-faint" title={repoPath}>
              {label}
            </p>
            {rows.map((row, i) => {
              const commit = commits[i];
              if (!commit) return null;
              return (
                <CommitRow
                  key={commit.oid}
                  commit={commit}
                  row={row}
                  gutterWidth={gutterWidth}
                  laneWidth={laneWidth}
                  selected={false}
                  columns={MINI_COLUMNS}
                  showTail={false}
                  onSelect={(oid) => onOpenCommit?.(oid)}
                  onContextMenu={(e) => e.preventDefault()}
                  onCheckoutRef={() => undefined}
                  onRefMenu={(e) => e.preventDefault()}
                  onResetToRemote={() => undefined}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
