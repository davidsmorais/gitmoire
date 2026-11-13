import { FolderTree, GitBranch } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';
import { worktreeGroupHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { MiniCommitGraph } from '@/features/graph/MiniCommitGraph';
import { useUi } from '@/features/ui/store';
import { openPathGraph } from './openRowTarget';
import { AgentsSidebarWorkingChanges } from './AgentsSidebarWorkingChanges';
import { inventoryBasename, type WorktreeListState } from './agentsInventory';

export function AgentsSidebarGit({
  repoPath,
  version,
  lists,
  onSelectPath,
}: {
  repoPath: string | null;
  version: number;
  lists: Record<string, WorktreeListState>;
  onSelectPath: (path: string) => void;
}) {
  const logos = useProjects((s) => s.logos);
  const repoTabs = useUi((s) => s.repoTabs);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const mainPath = repoPath ? (worktreeMainPaths[repoPath] ?? repoPath) : null;
  const list = mainPath ? lists[mainPath] : undefined;
  const worktrees = Array.isArray(list) ? list : [];
  const openPaths = new Set(repoTabs);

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
              const selected = worktree.path === repoPath;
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
                    onClick={() => onSelectPath(worktree.path)}
                    onDoubleClick={() => openPathGraph(worktree.path)}
                    className={cn(
                      'flex h-6 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[11px] transition-colors',
                      selected ? 'bg-primary/15 text-foreground' : 'text-muted hover:bg-surface-raised/60',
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
