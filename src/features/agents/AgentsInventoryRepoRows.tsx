import { ChevronRight, FolderTree } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';
import { logoFromMap } from '@/features/home/projectsStore';
import { worktreeHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import type { MouseEvent } from 'react';
import { RowActions } from './RowActions';
import { RowLineStat } from './RowLineStat';
import { openPathGraph } from './openRowTarget';
import { inventoryBasename, type AgentsInventoryRow } from './agentsInventory';

export function AgentsInventoryRepoRows({
  rows,
  openTabPaths,
  launchPath,
  logos,
  collapsedInventoryRepos,
  onSelectPath,
  onToggleWorktrees,
  onContextMenu,
  openTabsOnly = false,
}: {
  rows: AgentsInventoryRow[];
  openTabPaths: Set<string>;
  launchPath: string | null;
  logos: Record<string, string>;
  collapsedInventoryRepos: Record<string, boolean>;
  onSelectPath: (path: string) => void;
  onToggleWorktrees: (mainPath: string) => void;
  onContextMenu: (path: string, e: MouseEvent) => void;
  openTabsOnly?: boolean;
}) {
  return (
    <>
      {rows.map((row) => {
        const mainSel = launchPath === row.main.path;
        const mainLogo = logoFromMap(logos, row.main.path);
        const mainOpen = openTabPaths.has(row.main.path);
        const worktreesCollapsed = !!collapsedInventoryRepos[row.main.path];
        const linked = openTabsOnly ? row.linked.filter((w) => openTabPaths.has(w.path)) : row.linked;
        const hasLinked = linked.length > 0;
        const showLinked = !worktreesCollapsed ? linked : [];
        return (
          <div key={row.main.path} className="rounded-md">
            <div className="flex items-stretch">
              {hasLinked ? (
                <button
                  type="button"
                  aria-expanded={!worktreesCollapsed}
                  aria-label={worktreesCollapsed ? 'Show worktrees' : 'Hide worktrees'}
                  className="flex w-6 shrink-0 items-center justify-center rounded-md text-faint hover:bg-surface-raised/60 hover:text-muted"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleWorktrees(row.main.path);
                  }}
                >
                  <ChevronRight
                    className={cn(
                      'size-3 transition-transform duration-150',
                      !worktreesCollapsed && 'rotate-90',
                    )}
                  />
                </button>
              ) : (
                <span className="w-6 shrink-0" />
              )}
              <div className="group/row relative flex min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onSelectPath(row.main.path)}
                onDoubleClick={() => openPathGraph(row.main.path)}
                onContextMenu={(e) => onContextMenu(row.main.path, e)}
                data-agents-repo-path={row.main.path}
                title={row.main.path}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pl-2 pr-8 text-left text-xs transition-colors',
                  mainSel
                    ? 'bg-primary/15 text-foreground'
                    : 'text-muted hover:bg-surface-raised/60',
                )}
              >
                {mainLogo && (
                  <img src={mainLogo} alt="" className="size-5 shrink-0 rounded-sm object-cover" />
                )}
                <span className="min-w-0 flex-auto truncate font-medium">{row.labelName}</span>
                {mainOpen && (
                  <span className="shrink-0 rounded-sm bg-primary/20 px-1 font-mono text-[9px] text-primary">
                    tab
                  </span>
                )}
                {row.main.branch && (
                  <span className="max-w-20 min-w-8 shrink-[999] truncate font-mono text-[10px] text-faint">
                    {row.main.branch}
                  </span>
                )}
                <RowLineStat path={row.main.path} />
              </button>
              <RowActions path={row.main.path} name={row.labelName} />
              </div>
            </div>
            {showLinked.map((wt) => {
              const sel = launchPath === wt.path;
              const hue = worktreeHueFor(wt.path);
              let wtLogo = logoFromMap(logos, wt.path);
              if (!wtLogo) wtLogo = logoFromMap(logos, row.main.path);
              const wtOpen = openTabPaths.has(wt.path);
              return (
                <div key={wt.path} className="group/row relative">
                <button
                  type="button"
                  onClick={() => onSelectPath(wt.path)}
                  onDoubleClick={() => openPathGraph(wt.path)}
                  onContextMenu={(e) => onContextMenu(wt.path, e)}
                  data-agents-repo-path={wt.path}
                  title={wt.path}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md py-1 pl-9 pr-8 text-left text-xs transition-colors',
                    sel ? 'bg-primary/15 text-foreground' : 'text-muted hover:bg-surface-raised/60',
                  )}
                >
                  <FolderTree
                    className="size-3 shrink-0 text-faint"
                    style={wtLogo ? { filter: worktreeLogoFilter(hue) } : undefined}
                    aria-hidden
                  />
                  {wtLogo && (
                    <img
                      src={wtLogo}
                      alt=""
                      className="size-4 shrink-0 rounded-sm object-cover"
                      style={{ filter: worktreeLogoFilter(hue) }}
                    />
                  )}
                  <span className="min-w-0 flex-auto truncate">{inventoryBasename(wt.path)}</span>
                  {wtOpen && (
                    <span className="shrink-0 rounded-sm bg-primary/20 px-1 font-mono text-[9px] text-primary">
                      tab
                    </span>
                  )}
                  {wt.branch && (
                    <span className="max-w-16 min-w-8 shrink-[999] truncate font-mono text-[10px] text-faint">
                      {wt.branch}
                    </span>
                  )}
                  <RowLineStat path={wt.path} />
                </button>
                <RowActions path={wt.path} name={inventoryBasename(wt.path)} />
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
