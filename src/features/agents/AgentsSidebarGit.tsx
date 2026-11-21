import { useState } from 'react';
import { toast } from 'sonner';
import { FolderTree, GitBranch } from 'lucide-react';
import { Button, Checkbox, cn } from '@darkmagicstudios/design-system';
import { worktreeGroupHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { confirmGuarded } from '@/components/confirm';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { MiniCommitGraph } from '@/features/graph/MiniCommitGraph';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useAgents } from './store';
import { openPathGraph } from './openRowTarget';
import { AgentsSidebarWorkingChanges } from './AgentsSidebarWorkingChanges';
import { inventoryBasename, type WorktreeListState } from './agentsInventory';

export function AgentsSidebarGit({
  repoPath,
  version,
  lists,
  onSelectPath,
  onWorktreesChanged,
}: {
  repoPath: string | null;
  version: number;
  lists: Record<string, WorktreeListState>;
  onSelectPath: (path: string) => void;
  onWorktreesChanged?: (path: string) => void;
}) {
  const logos = useProjects((s) => s.logos);
  const repoTabs = useUi((s) => s.repoTabs);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const mainPath = repoPath ? (worktreeMainPaths[repoPath] ?? repoPath) : null;
  const list = mainPath ? lists[mainPath] : undefined;
  const worktrees = Array.isArray(list) ? list : [];
  const openPaths = new Set(repoTabs);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState(false);

  const toggleSelected = (path: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const removable = worktrees.filter((w) => selected.has(w.path) && !w.isMain && !w.isMissing);
  const forgettable = worktrees.filter((w) => selected.has(w.path) && w.isMissing);

  const cleanupRemovedWorktree = (path: string) => {
    useUi.getState().closeRepoTab(path);
    killTerminalSession(path);
    useAgents.getState().closeAllForRepo(path);
  };

  const removeSelected = async () => {
    if (!mainPath || removing) return;
    const targets = removable;
    if (targets.length === 0) return;
    const dirtyCount = targets.filter((w) => w.isDirty === true).length;
    const ok = await confirmGuarded(
      {
        title: `Remove ${targets.length} worktree${targets.length === 1 ? '' : 's'}?`,
        description:
          dirtyCount > 0
            ? `${dirtyCount} of the folders have uncommitted changes. Removing them deletes the folders and everything in them. Branches and commits stay in the repository.`
            : 'The folders are deleted. Branches and commits stay in the repository.',
        path:
          targets.slice(0, 8).map((w) => w.name).join(', ') +
          (targets.length > 8 ? `, +${targets.length - 8} more` : ''),
        confirmLabel: dirtyCount > 0 ? 'Delete changes and remove' : `Remove ${targets.length} worktrees`,
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmRemoveWorktree,
        onDismiss: () => useSettings.getState().setConfirmRemoveWorktree(false),
      },
    );
    if (!ok) return;
    setRemoving(true);
    let removed = 0;
    const failed: string[] = [];
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(mainPath, wt.name, wt.isDirty === true);
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        failed.push(wt.name);
      }
    }
    setRemoving(false);
    setSelected(new Set());
    if (removed > 0) {
      toast.success(`Removed ${removed} worktree${removed === 1 ? '' : 's'}`);
      onWorktreesChanged?.(mainPath);
    }
    for (const name of failed) toast.error(`Could not remove ${name}`);
  };

  const forgetSelected = async () => {
    if (!mainPath || removing) return;
    const targets = forgettable;
    if (targets.length === 0) return;
    setRemoving(true);
    let removed = 0;
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(mainPath, wt.name, false);
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        toast.error(`Could not forget ${wt.name}`);
      }
    }
    setRemoving(false);
    setSelected(new Set());
    if (removed > 0) {
      toast.success(`Forgot ${removed} missing worktree${removed === 1 ? '' : 's'}`);
      onWorktreesChanged?.(mainPath);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {worktrees.length > 1 && (
        <div className="shrink-0 border-b border-border-subtle">
          <div className="flex items-center gap-2 px-3 py-1.5">
            <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
              Worktrees
            </span>
            <span className="rounded-sm bg-surface-raised px-1.5 font-mono text-[10px] text-faint">
              {worktrees.length}
            </span>
          </div>
          <ul className="max-h-28 overflow-y-auto pb-1">
            {worktrees.map((worktree) => {
              const sel = worktree.path === repoPath;
              const isSelected = selected.has(worktree.path);
              const open = openPaths.has(worktree.path);
              const logo =
                logoFromMap(logos, worktree.path) ??
                (mainPath ? logoFromMap(logos, mainPath) : undefined);
              const filter = worktree.isMain
                ? undefined
                : worktreeLogoFilter(worktreeGroupHueFor(worktree.path, mainPath));
              return (
                <li key={worktree.path} className="px-1">
                  <button
                    type="button"
                    title={`${worktree.path}${open ? ' · open' : ''}`}
                    onClick={(e) => {
                      if ((e.metaKey || e.ctrlKey) && !worktree.isMain) {
                        toggleSelected(worktree.path);
                        return;
                      }
                      onSelectPath(worktree.path);
                    }}
                    onDoubleClick={() => openPathGraph(worktree.path)}
                    className={cn(
                      'group/wt flex h-6 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[11px] transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-foreground'
                        : sel
                          ? 'bg-primary/15 text-foreground'
                          : 'text-muted hover:bg-surface-raised/60',
                    )}
                  >
                    <span className="relative flex size-4 shrink-0 items-center justify-center">
                      <span
                        className={cn(
                          'absolute inset-0 flex items-center justify-center',
                          isSelected && 'opacity-0',
                        )}
                      >
                        {logo ? (
                          <img
                            src={logo}
                            alt=""
                            className="size-4 shrink-0 rounded-sm object-cover"
                            style={filter ? { filter } : undefined}
                          />
                        ) : worktree.isMain ? (
                          <GitBranch className="size-3 shrink-0 text-faint" />
                        ) : (
                          <FolderTree className="size-3 shrink-0 text-faint" />
                        )}
                      </span>
                      <span
                        className={cn(
                          'absolute inset-0 items-center justify-center',
                          isSelected ? 'flex' : 'hidden group-hover/wt:flex',
                        )}
                      >
                        <Checkbox
                          className="size-3"
                          checked={isSelected}
                          aria-label={`Select ${worktree.name}`}
                          onCheckedChange={() => toggleSelected(worktree.path)}
                        />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {worktree.isMain ? inventoryBasename(worktree.path) : worktree.name}
                    </span>
                    {worktree.branch && (
                      <span className="max-w-20 shrink-[999] truncate font-mono text-[10px] text-faint">
                        {worktree.branch}
                      </span>
                    )}
                    {open && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="Open in a tab" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {selected.size > 0 && (
            <div className="mx-1 mb-1 flex items-center gap-1 rounded-md border border-border-subtle bg-surface-raised px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-[10px] text-muted">
                {selected.size} selected
                {selected.size - removable.length - forgettable.length > 0 && ' · main stays'}
              </span>
              {forgettable.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  disabled={removing}
                  onClick={() => void forgetSelected()}
                >
                  Forget
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => setSelected(new Set())}
              >
                Clear
              </Button>
              <Button
                variant="danger"
                size="sm"
                className="h-6 px-2 text-[11px]"
                disabled={removable.length === 0 || removing}
                onClick={() => void removeSelected()}
              >
                {removing ? 'Removing…' : `Remove ${removable.length}`}
              </Button>
            </div>
          )}
        </div>
      )}
      <MiniCommitGraph
        repoPath={repoPath}
        version={version}
        className="min-h-24 flex-[2]"
        onOpenCommit={() => repoPath && openPathGraph(repoPath)}
      />
      <div className="flex min-h-24 flex-[3] flex-col overflow-hidden border-t border-border-subtle">
        <div className="shrink-0 px-3 py-1.5">
          <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
            Working changes
          </span>
        </div>
        <div className="min-h-0 flex-1">
          <AgentsSidebarWorkingChanges repoPath={repoPath} />
        </div>
      </div>
    </div>
  );
}
