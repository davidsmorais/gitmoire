import { failToast } from '@/shared/copy';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Bot, FolderTree, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Hint,
  Kbd,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { confirmGuarded } from '@/components/confirm';
import { useSettings } from '@/features/settings/store';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession } from '@/features/terminal/sessions';
import { modKey } from '@/shared/utils';
import { detectWorktreeCliAgents, openWorktreeCli } from './openWorktreeAgent';

export function ManageWorktreesDialog() {
  const repo = useRepo((s) => s.repo);
  const worktrees = useRepo((s) => s.worktrees);
  const status = useRepo((s) => s.status);
  const refresh = useRepo((s) => s.refresh);
  const dialog = useUi((s) => s.dialog);
  const closeDialog = useUi((s) => s.closeDialog);
  const openDialog = useUi((s) => s.openDialog);
  const open = dialog === 'manageWorktrees';
  const path = repo?.path ?? '';
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [cliCount, setCliCount] = useState<number | null>(null);
  const [cliName, setCliName] = useState('');

  const rows = useMemo(() => worktrees.filter((w) => !w.isMain), [worktrees]);

  useEffect(() => {
    if (open) setSelected(0);
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setCliCount(null);
    void detectWorktreeCliAgents().then((agents) => {
      if (!live) return;
      setCliCount(agents.length);
      setCliName(agents[0]?.label ?? '');
    });
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (selected >= rows.length) setSelected(Math.max(0, rows.length - 1));
  }, [open, rows.length, selected]);

  const refreshAll = async () => {
    await refresh();
    if (path) await useGraph.getState().reload(path);
  };

  const switchTo = async (index: number) => {
    const wt = rows[index];
    if (!wt || wt.isCurrent || wt.isMissing) return;
    try {
      await useRepo.getState().open(wt.path);
      closeDialog();
    } catch (error) {
      toast.error(`Could not open ${wt.displayName}: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const openCli = async (index: number) => {
    const wt = rows[index];
    if (!wt || wt.isMissing) return;
    closeDialog();
    await openWorktreeCli(wt);
  };

  const remove = async (index: number, deleteBranch: boolean) => {
    const wt = rows[index];
    if (!wt || !repo) return;
    const dirty = wt.isCurrent
      ? (status?.files.length ?? 0) > 0
      : wt.isDirty === true;
    if (wt.isMissing) {
      setBusy(wt.name);
      try {
        await ipc.worktreeRemove(path, wt.name, false);
        toast.success(`Forgot ${wt.displayName}`);
        await refreshAll();
      } catch (error) {
        failToast('Forget', error);
      } finally {
        setBusy(null);
      }
      return;
    }
    const ok = await confirmGuarded(
      {
        title: deleteBranch && wt.branch
          ? `Remove worktree "${wt.displayName}" and delete branch "${wt.branch}"?`
          : `Remove worktree "${wt.displayName}"?`,
        description: dirty
          ? `This folder has uncommitted changes. Removing it deletes the folder and everything in it. The branch and its commits stay unless you delete the branch too.`
          : `The folder is deleted. The branch and its commits stay unless you delete the branch too.`,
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
    setBusy(wt.name);
    try {
      const targetPath = wt.isCurrent
        ? (worktrees.find((w) => w.isMain)?.path ?? path)
        : path;
      if (wt.isCurrent) {
        const main = worktrees.find((w) => w.isMain);
        if (main) {
          await useRepo.getState().open(main.path);
          useUi.getState().closeRepoTab(wt.path);
          killTerminalSession(wt.path);
        }
      }
      await ipc.worktreeRemove(targetPath, wt.name, dirty);
      if (deleteBranch && wt.branch && !wt.isDetached) {
        try {
          await ipc.deleteBranch(targetPath, wt.branch, false);
          toast.success(`Removed ${wt.displayName} and deleted ${wt.branch}`);
        } catch (error) {
          failToast(`Worktree removed, but deleting ${wt.branch}`, error);
        }
      } else {
        toast.success(`Removed worktree ${wt.displayName}`);
      }
      await useRepo.getState().refresh();
      await useGraph.getState().reload(useRepo.getState().repo?.path ?? targetPath);
    } catch (error) {
      failToast('Remove', error);
    } finally {
      setBusy(null);
    }
  };

  const deleteBranchOnly = async (index: number) => {
    const wt = rows[index];
    if (!wt?.branch || wt.isDetached) return;
    const ok = await confirmGuarded(
      {
        title: `Delete branch "${wt.branch}"?`,
        description: `The worktree folder stays. Commits on ${wt.branch} become unreachable unless merged.`,
        confirmLabel: 'Delete branch',
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmDeleteBranch,
        onDismiss: () => useSettings.getState().setConfirmDeleteBranch(false),
      },
    );
    if (!ok) return;
    setBusy(wt.name);
    try {
      await ipc.deleteBranch(path, wt.branch, false);
      toast.success(`Deleted branch ${wt.branch}`);
      await refreshAll();
    } catch (error) {
      failToast('Delete', error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderTree className="size-4 text-primary" />
            Worktrees
          </DialogTitle>
          <DialogDescription>
            Switch with ↑ ↓ and Enter. Delete removes the folder. Add Shift to also delete the branch.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-72 flex-col gap-1 overflow-y-auto" role="listbox" aria-label="Worktrees">
          {rows.length === 0 && (
            <p className="rounded-md border border-dashed border-border-subtle px-3 py-4 text-center text-xs text-faint">
              No linked worktrees. Create one to work on two branches at once.
            </p>
          )}
          {rows.map((wt, index) => {
            const active = index === selected;
            const subtitle = wt.isMissing
              ? 'folder missing'
              : wt.isDetached
                ? `detached @ ${wt.headOid?.slice(0, 8) ?? '?'}`
                : wt.branch ?? 'no branch';
            return (
              <div
                key={wt.path}
                role="option"
                aria-selected={active}
                tabIndex={0}
                onClick={() => setSelected(index)}
                onDoubleClick={() => void switchTo(index)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelected(Math.min(rows.length - 1, index + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelected(Math.max(0, index - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    void switchTo(index);
                  } else if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault();
                    void remove(index, e.shiftKey);
                  }
                }}
                className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none ${active ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : 'hover:bg-surface-raised'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {wt.displayName}
                    {wt.isCurrent && <span className="ml-2 text-[10px] text-primary">current</span>}
                    {wt.isMerged && (
                      <Badge tone="success" className="ml-2">
                        Merged
                      </Badge>
                    )}
                  </span>
                  <span className="block truncate font-mono text-[10px] text-faint">{subtitle} · {wt.path}</span>
                </span>
                <Hint
                  label={
                    wt.isMissing
                      ? 'Folder missing'
                      : cliCount === null
                        ? 'Checking for an installed AI CLI…'
                        : cliCount === 0
                          ? 'No AI CLI detected'
                          : `Open ${cliName} here`
                  }
                >
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Open AI CLI in ${wt.displayName}`}
                    disabled={busy === wt.name || wt.isMissing || !cliCount}
                    onClick={(e) => {
                      e.stopPropagation();
                      void openCli(index);
                    }}
                  >
                    <Bot className="size-3.5" />
                  </Button>
                </Hint>
                {wt.isMerged && wt.branch && !wt.isDetached && !wt.isMissing && (
                  <Hint label={`Remove worktree and delete branch ${wt.branch}`}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${wt.displayName} and delete branch ${wt.branch}`}
                      disabled={busy === wt.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        void remove(index, true);
                      }}
                    >
                      <Trash2 className="size-3.5 text-success" />
                    </Button>
                  </Hint>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${wt.displayName}`}
                  disabled={busy === wt.name}
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(index, e.shiftKey);
                  }}
                  title="Remove worktree (Shift+click also deletes the branch)"
                >
                  <Trash2 className="size-3.5 text-danger" />
                </Button>
              </div>
            );
          })}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <span className="mr-auto hidden items-center gap-1 text-[11px] text-faint sm:flex">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> move · <Kbd>⏎</Kbd> switch · <Kbd>⌫</Kbd> remove · <Kbd>⇧</Kbd>+<Kbd>⌫</Kbd> remove + branch
          </span>
          <Button variant="ghost" onClick={closeDialog}>
            Close
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              closeDialog();
              openDialog('createWorktree');
            }}
          >
            <Plus className="size-3.5" /> New worktree
          </Button>
          <Button
            disabled={rows.length === 0}
            onClick={() => {
              const wt = rows[selected];
              if (wt) void deleteBranchOnly(selected);
            }}
          >
            Delete branch
          </Button>
        </DialogFooter>
        <p className="text-[11px] text-faint">
          Shortcut <Kbd>{modKey()}</Kbd>+<Kbd>⇧</Kbd>+<Kbd>W</Kbd> opens this dialog. Single <Kbd>W</Kbd> still creates a worktree directly.
        </p>
      </DialogContent>
    </Dialog>
  );
}
