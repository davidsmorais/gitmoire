import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Eraser } from 'lucide-react';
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
  Spinner,
} from '@darkmagicstudios/design-system';
import { ipc, type CleanupBranch } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';

export type CleanupScope = 'local' | 'remote';

function splitRemote(full: string): { remote: string; short: string } {
  const slash = full.indexOf('/');
  if (slash === -1) return { remote: 'origin', short: full };
  return { remote: full.slice(0, slash), short: full.slice(slash + 1) };
}

export function BranchCleanupDialog({
  path,
  scope,
  onClose,
  onDone,
}: {
  path: string;
  scope: CleanupScope | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<CleanupBranch[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!scope) return;
    setLoading(true);
    setRows([]);
    setSelected(new Set());
    ipc
      .cleanupBranches(path)
      .then((all) => {
        const filtered = all
          .filter((b) => (scope === 'local' ? !b.isRemote : b.isRemote))
          .sort((a, b) => a.lastCommitTime - b.lastCommitTime);
        setRows(filtered);
        setSelected(
          new Set(
            filtered.filter((b) => !b.protection && b.merged === 'Merged').map((b) => b.name),
          ),
        );
      })
      .catch((error) => failToast('Load branches', error))
      .finally(() => setLoading(false));
  }, [path, scope]);

  const deletable = useMemo(() => rows.filter((b) => !b.protection), [rows]);

  const toggle = (name: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const selectMerged = () =>
    setSelected(new Set(deletable.filter((b) => b.merged === 'Merged').map((b) => b.name)));

  const selectAll = () => setSelected(new Set(deletable.map((b) => b.name)));

  const runDelete = async () => {
    const names = [...selected].filter((name) => rows.some((b) => b.name === name && !b.protection));
    if (names.length === 0) return;
    const hasRemote = scope === 'remote';
    const unmerged = rows.filter((b) => names.includes(b.name) && b.merged !== 'Merged').length;
    const ok = await confirmDialog({
      title: `Delete ${names.length} ${scope} branch${names.length === 1 ? '' : 'es'}?`,
      description: hasRemote || unmerged > 0
        ? 'Remote deletes cannot be undone. Unmerged branches lose commits that are not reachable elsewhere.'
        : 'Local branches are deleted from this repository. Merged commits stay reachable from the branch they merged into.',
      path: names.slice(0, 8).join(', ') + (names.length > 8 ? `, +${names.length - 8} more` : ''),
      confirmLabel: `Delete ${names.length} branches`,
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    let deleted = 0;
    const failed: string[] = [];
    for (const name of names) {
      try {
        if (scope === 'remote') {
          const { remote, short } = splitRemote(name);
          await ipc.deleteRemoteBranch(path, remote, short);
        } else {
          await ipc.deleteBranch(path, name, false);
        }
        deleted += 1;
      } catch {
        failed.push(name);
      }
    }
    setDeleting(false);
    if (deleted > 0) toast.success(`Deleted ${deleted} branch${deleted === 1 ? '' : 'es'}`);
    if (failed.length > 0) toast.error(`Could not delete: ${failed.join(', ')}`);
    onDone();
  };

  return (
    <Dialog open={scope !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Eraser className="size-4 shrink-0 text-muted" />
            Clean up {scope === 'remote' ? 'remote' : 'local'} branches
          </DialogTitle>
          <DialogDescription>
            Stale branches ordered by last change, oldest first. Merged branches are pre-selected.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted">
            <Spinner className="size-4" /> Loading branches…
          </div>
        ) : rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-faint">No branches in this section.</div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 pb-1">
              <Button variant="ghost" size="sm" onClick={selectMerged}>
                Select merged
              </Button>
              <Button variant="ghost" size="sm" onClick={selectAll}>
                Select all
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              <span className="ml-auto text-xs text-faint">
                {selected.size} of {deletable.length} selected
              </span>
            </div>
            <div className="max-h-80 overflow-y-auto rounded-md border border-border-subtle">
              {rows.map((branch) => {
                const disabled = branch.protection !== null;
                return (
                  <label
                    key={branch.name}
                    className="flex cursor-pointer items-center gap-2.5 border-b border-border-subtle px-3 py-2 text-sm last:border-b-0 hover:bg-surface-raised"
                    title={disabled ? branch.protection ?? 'Protected' : branch.name}
                  >
                    <Checkbox
                      checked={selected.has(branch.name)}
                      disabled={disabled}
                      onCheckedChange={() => toggle(branch.name)}
                    />
                    <span className="min-w-0 flex-1 truncate font-mono">{branch.name}</span>
                    {branch.merged === 'Merged' ? (
                      <Badge tone="success">Merged</Badge>
                    ) : branch.merged === 'Unmerged' ? (
                      <Badge tone="info">Unmerged</Badge>
                    ) : null}
                    <span className="shrink-0 text-xs text-faint">
                      {branch.lastCommitTime > 0 ? timeAgo(branch.lastCommitTime) : 'Unknown age'}
                    </span>
                    {disabled && (
                      <span className="max-w-32 shrink-0 truncate text-[11px] text-faint">
                        {branch.protection}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={selected.size === 0 || deleting || loading}
            onClick={() => void runDelete()}
          >
            {deleting ? 'Deleting…' : `Delete selected (${selected.size})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
