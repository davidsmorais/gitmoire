import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { CommitFileInfo, CommitInfo } from '@darkmagicstudios/core';
import { X } from 'lucide-react';
import { Hint, Button } from '@darkmagicstudios/design-system';
import { useGraph } from '@/features/graph/store';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { ipc } from '@/core/ipc';
import { WorkingCopyPanel } from '@/features/commit/WorkingCopyPanel';
import { ScriptsPanel } from '@/features/scripts/ScriptsPanel';
import { CommitDetails } from './CommitDetails';

export function Inspector() {
  const selectedOid = useGraph((s) => s.selectedOid);
  const repoPath = useRepo((s) => s.repo?.path);

  const [commit, setCommit] = useState<CommitInfo | null>(null);
  const [diffs, setDiffs] = useState<CommitFileInfo[]>([]);
  const [loadingDiffs, setLoadingDiffs] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [diffsError, setDiffsError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    const { centerDiff, closeCenterDiff } = useUi.getState();
    if (centerDiff?.oid && centerDiff.oid !== selectedOid) closeCenterDiff();

    if (!selectedOid || !repoPath) {
      setCommit(null);
      setDiffs([]);
      setCommitError(null);
      setDiffsError(null);
      return;
    }
    const local = useGraph.getState().commits.find((c) => c.oid === selectedOid) ?? null;
    setCommit(local);
    setDiffs([]);
    setCommitError(null);
    setDiffsError(null);
    setLoadingDiffs(true);
    let cancelled = false;
    if (!local) {
      void ipc
        .commitInfo(repoPath, selectedOid)
        .then((info) => {
          if (!cancelled) setCommit(info);
        })
        .catch((error) => {
          if (cancelled) return;
          const message = String((error as { message?: string }).message ?? error);
          toast.error(`Could not load commit: ${message}`);
          setCommitError(message);
        });
    }
    const stash = useRepo.getState().stashes.find((s) => s.oid === selectedOid);
    void (stash ? ipc.stashFiles(repoPath, stash.index) : ipc.commitFiles(repoPath, selectedOid))
      .then((result) => {
        if (!cancelled) setDiffs(result);
      })
      .catch((error) => {
        if (cancelled) return;
        setDiffsError(String((error as { message?: string }).message ?? error));
      })
      .finally(() => {
        if (!cancelled) setLoadingDiffs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOid, repoPath, retrySeq]);

  const retry = () => setRetrySeq((n) => n + 1);
  const isStash = useRepo((s) => !!selectedOid && s.stashes.some((entry) => entry.oid === selectedOid));

  return (
    <aside className="glass-panel flex h-full min-w-0 flex-col overflow-x-hidden" aria-label="Inspector">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border-subtle px-2">
        <span className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
          {commit || commitError ? (isStash ? 'Stash' : 'Commit') : 'Working copy'}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          {(commit || commitError) && (
            <Hint label="Back to working copy">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Back to working copy"
                onClick={() => {
                  useUi.getState().closeCenterDiff();
                  useGraph.getState().select(null);
                }}
              >
                <X className="size-3.5" />
              </Button>
            </Hint>
          )}
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {commit ? (
          <CommitDetails
            key={commit.oid}
            commit={commit}
            diffs={diffs}
            loading={loadingDiffs}
            error={diffsError}
            onRetry={retry}
          />
        ) : commitError ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
            <p className="text-xs text-danger [overflow-wrap:anywhere]">
              Could not load commit: {commitError}
            </p>
            <Button variant="ghost" size="sm" onClick={retry}>
              Retry
            </Button>
          </div>
        ) : (
          <WorkingCopyPanel />
        )}
      </div>
      <ScriptsPanel />
    </aside>
  );
}
