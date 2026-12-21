import { useEffect, useMemo, useState, useCallback, type MouseEvent } from 'react';
import {
  Bot,
  ChevronRight,
  EyeOff,
  FolderGit2,
  GitBranch,
  History,
  Plus,
  Sparkles,
  SquareTerminal,
  Swords,
} from 'lucide-react';
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  Spinner,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { formatCombo } from '@/shared/keymap';
import { useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { useRepo } from '@/features/repository/store';
import {
  buildTabGroupSegments,
  groupColorStyle,
  groupIdForPath,
  UNGROUPED_TAB_GROUP,
} from '@/features/repository/repoGroups';
import { useAgents } from './store';
import { openAgentsShell } from './openAgentsShell';
import { AgentsSidebarSessions } from './AgentsSidebarSessions';
import { AgentsSidebarPrevious } from './AgentsSidebarPrevious';
import { AgentsSidebarDetected } from './AgentsSidebarDetected';
import { AgentsSidebarRecentAgents } from './AgentsSidebarRecentAgents';
import { AgentsSidebarStack, type AgentsSidebarStackItem } from './AgentsSidebarStack';
import { AgentsSidebarViewMenu } from './AgentsSidebarViewMenu';
import { AgentsSidebarGit } from './AgentsSidebarGit';
import { useWorkingStat } from './useWorkingStat';
import { selectAgentRepo, selectAgentWorktree } from './agentRepoNav';
import { AgentsInventoryRepoRows } from './AgentsInventoryRepoRows';
import {
  inventoryBasename,
  mainPathsForOpenTabs,
  mergeOpenTabsIntoInventory,
  openTabInventoryRows,
  type AgentsInventoryRow,
  type WorktreeListState,
} from './agentsInventory';

export function AgentsSidebar({ className, side = 'left' }: { className?: string; side?: 'left' | 'right' }) {
  const discoveries = useProjects((s) => s.discoveries);
  const logos = useProjects((s) => s.logos);
  const scanning = useProjects((s) => s.scanning);
  const repositoryGroups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const repoTabs = useUi((s) => s.repoTabs);
  const worktreeTabs = useUi((s) => s.worktreeTabs);
  const collapsedGroups = useUi((s) => s.collapsedRepoTabGroups);
  const toggleRepoTabGroupCollapsed = useUi((s) => s.toggleRepoTabGroupCollapsed);
  const launchPath = useAgents((s) => s.launchPath);
  const setLaunchPath = useAgents((s) => s.setLaunchPath);
  const ensureLaunchPath = useAgents((s) => s.ensureLaunchPath);
  const setRepoNavPaths = useAgents((s) => s.setRepoNavPaths);
  const statusVersion = useRepo((s) => s.statusVersion);
  const hiddenInventoryPaths = useAgents((s) => s.hiddenInventoryPaths);
  const collapsedInventoryRepos = useAgents((s) => s.collapsedInventoryRepos);
  const hideInventoryPath = useAgents((s) => s.hideInventoryPath);
  const unhideInventoryPath = useAgents((s) => s.unhideInventoryPath);
  const toggleInventoryRepoCollapsed = useAgents((s) => s.toggleInventoryRepoCollapsed);
  const agentTabCount = useAgents((s) => (s.launchPath ? s.tabs.filter((t) => t.repoPath === s.launchPath).length : 0));
  const recentCount = useAgents((s) => s.recents.filter((r) => !r.archived).length);
  const detectedCount = useAgents((s) => s.detected.filter((agent) => !s.hiddenAgents.includes(agent.id)).length);
  const detectingAgents = useAgents((s) => s.detecting);
  const changedFileCount = useWorkingStat(launchPath).stat?.files.length;

  const [lists, setLists] = useState<Record<string, WorktreeListState>>({});
  const [repoMenu, setRepoMenu] = useState<{ path: string; x: number; y: number } | null>(null);

  const openMainPaths = useMemo(
    () => mainPathsForOpenTabs(repoTabs, worktreeTabs, worktreeMainPaths),
    [repoTabs, worktreeTabs, worktreeMainPaths],
  );

  const fetchPaths = useMemo(() => {
    const paths = new Set(discoveries.map((d) => d.path));
    for (const main of openMainPaths) paths.add(main);
    return Array.from(paths);
  }, [discoveries, openMainPaths]);

  useEffect(() => {
    let cancelled = false;
    for (const p of fetchPaths) {
      setLists((s) => (s[p] === undefined ? { ...s, [p]: 'loading' } : s));
    }
    const run = async () => {
      for (const path of fetchPaths) {
        try {
          const wts = await ipc.worktrees(path, false);
          if (cancelled) return;
          setLists((s) => ({ ...s, [path]: wts }));
        } catch {
          if (cancelled) return;
          setLists((s) => ({ ...s, [path]: 'error' }));
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [fetchPaths]);

  const reloadWorktrees = useCallback(async (path: string) => {
    try {
      const wts = await ipc.worktrees(path, false);
      setLists((s) => ({ ...s, [path]: wts }));
    } catch {
      setLists((s) => ({ ...s, [path]: 'error' }));
    }
  }, []);

  const mainRows = useMemo(() => {
    const byMain = new Map<string, AgentsInventoryRow>();
    const hidden = new Set(hiddenInventoryPaths);
    for (const d of discoveries) {
      const list = lists[d.path];
      if (!list || list === 'loading' || list === 'error') continue;
      const main = list.find((w) => w.isMain) ?? list[0];
      if (!main) continue;
      const key = main.path;
      const linked = list.filter((w) => !w.isMain && !hidden.has(w.path));
      const prev = byMain.get(key);
      if (!prev) {
        byMain.set(key, { main, linked, labelName: d.name });
      } else if (d.path === main.path) {
        prev.labelName = d.name;
        prev.linked = linked;
      }
    }
    mergeOpenTabsIntoInventory(byMain, repoTabs, worktreeTabs, worktreeMainPaths, lists, hidden);
    return Array.from(byMain.values());
  }, [discoveries, lists, hiddenInventoryPaths, repoTabs, worktreeTabs, worktreeMainPaths]);

  const hiddenSet = useMemo(() => new Set(hiddenInventoryPaths), [hiddenInventoryPaths]);

  const openRows = useMemo(
    () =>
      openTabInventoryRows(repoTabs, worktreeTabs, worktreeMainPaths, lists, hiddenSet),
    [repoTabs, worktreeTabs, worktreeMainPaths, lists, hiddenSet],
  );

  const scannedMainPaths = useMemo(() => {
    const set = new Set<string>();
    for (const d of discoveries) {
      const list = lists[d.path];
      if (!list || list === 'loading' || list === 'error') continue;
      const main = list.find((w) => w.isMain) ?? list[0];
      if (main) set.add(main.path);
    }
    return set;
  }, [discoveries, lists]);

  const visibleRows = useMemo(
    () => mainRows.filter((row) => !hiddenSet.has(row.main.path)),
    [mainRows, hiddenSet],
  );

  const openMainSet = useMemo(() => new Set(openRows.map((row) => row.main.path)), [openRows]);

  // Catalog ("Other") lists only repos that are not open; open repos live in the Open section.
  const catalogRows = useMemo(
    () =>
      visibleRows.filter((row) => scannedMainPaths.has(row.main.path) && !openMainSet.has(row.main.path)),
    [visibleRows, scannedMainPaths, openMainSet],
  );

  const selectablePaths = useMemo(() => {
    const paths = new Set<string>();
    for (const tab of repoTabs) {
      if (!hiddenSet.has(tab)) paths.add(tab);
    }
    for (const row of [...openRows, ...visibleRows]) {
      paths.add(row.main.path);
      if (!collapsedInventoryRepos[row.main.path]) {
        for (const wt of row.linked) paths.add(wt.path);
      }
    }
    return Array.from(paths);
  }, [repoTabs, openRows, visibleRows, collapsedInventoryRepos, hiddenSet]);

  const navPaths = useMemo(() => {
    const paths: string[] = [];
    const seen = new Set<string>();
    const push = (path: string) => {
      if (seen.has(path) || hiddenSet.has(path)) return;
      seen.add(path);
      paths.push(path);
    };
    for (const tab of repoTabs) push(tab);
    for (const row of [...openRows, ...visibleRows]) {
      push(row.main.path);
      for (const worktree of row.linked) push(worktree.path);
    }
    return paths;
  }, [repoTabs, openRows, visibleRows, hiddenSet]);

  useEffect(() => {
    setRepoNavPaths(navPaths);
  }, [navPaths, setRepoNavPaths]);

  const segmentsFor = (rows: AgentsInventoryRow[]) =>
    buildTabGroupSegments(
      rows.map((r) => r.main.path),
      repositoryGroups,
      assignments,
      worktreeMainPaths,
    );

  const renderGrouped = (rows: AgentsInventoryRow[], keyPrefix: string, hideUngroupedLabel = false) =>
    segmentsFor(rows).map((segment) => {
      const segRows = rows.filter((row) => {
        const gid = groupIdForPath(row.main.path, assignments, worktreeMainPaths) ?? UNGROUPED_TAB_GROUP;
        return gid === segment.groupId;
      });
      if (segRows.length === 0) return null;
      const collapseKey = segment.groupId;
      const showLabel =
        repositoryGroups.length > 0 && !(hideUngroupedLabel && segment.groupId === UNGROUPED_TAB_GROUP);
      const groupCollapsed = !!collapsedGroups[collapseKey];
      if (showLabel && groupCollapsed) {
        return (
          <button
            key={`${keyPrefix}-${segment.groupId}`}
            type="button"
            onClick={() => toggleRepoTabGroupCollapsed(collapseKey)}
            className={cn(
              'mb-2 flex h-8 w-full shrink-0 cursor-default items-center gap-1.5 rounded-md border border-transparent px-2.5 text-xs',
              'bg-surface-raised/40 text-muted hover:bg-surface-raised/70 hover:text-foreground',
            )}
          >
            {segment.colorId && (
              <span className="size-2 shrink-0 rounded-full" style={groupColorStyle(segment.colorId)} />
            )}
            <span className="max-w-full truncate font-medium">{segment.label}</span>
            <span className="rounded-sm bg-primary/15 px-1.5 font-mono text-[10px] text-primary">
              {segRows.length}
            </span>
          </button>
        );
      }
      return (
        <div key={`${keyPrefix}-${segment.groupId}`} className="mb-3 last:mb-0">
          {showLabel && (
            <button
              type="button"
              onClick={() => toggleRepoTabGroupCollapsed(collapseKey)}
              className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-surface-raised/50"
            >
              <ChevronRight className="size-3 shrink-0 text-faint" />
              {segment.colorId && (
                <span className="size-1.5 shrink-0 rounded-full" style={groupColorStyle(segment.colorId)} />
              )}
              <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
                {segment.label}
              </span>
            </button>
          )}
          <div className="flex flex-col gap-0.5">
            <AgentsInventoryRepoRows
              rows={segRows}
              launchPath={launchPath}
              logos={logos}
              collapsedInventoryRepos={collapsedInventoryRepos}
              onSelectPath={selectAgentRepo}
              onSelectWorktree={selectAgentWorktree}
              onToggleWorktrees={toggleInventoryRepoCollapsed}
              onContextMenu={openRepoMenu}
            />
          </div>
        </div>
      );
    });

  useEffect(() => {
    if (selectablePaths.length === 0) {
      if (launchPath !== null) setLaunchPath(null);
      return;
    }
    if (launchPath && selectablePaths.includes(launchPath)) return;
    const first = selectablePaths[0];
    ensureLaunchPath(first);
    setLaunchPath(first);
  }, [selectablePaths, launchPath, ensureLaunchPath, setLaunchPath]);

  const hiddenLabels = useMemo(
    () =>
      hiddenInventoryPaths.map((path) => ({
        path,
        label: inventoryBasename(path),
      })),
    [hiddenInventoryPaths],
  );

  const openRepoMenu = (path: string, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRepoMenu({ path, x: e.clientX, y: e.clientY });
  };

  const items: AgentsSidebarStackItem[] = [
    {
      id: 'repositories',
      icon: <FolderGit2 className="size-3.5 shrink-0" />,
      count: catalogRows.length + openRows.length,
      action: (
      hiddenLabels.length > 0 ? (
        <DropdownMenu>
          <Hint label="Restore hidden repositories">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="size-7 shrink-0" aria-label="Hidden repositories">
                <EyeOff className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="max-h-64 overflow-y-auto">
            <DropdownMenuLabel>Hidden from Agents</DropdownMenuLabel>
            {hiddenLabels.map(({ path, label }) => (
              <DropdownMenuItem key={path} onClick={() => unhideInventoryPath(path)}>
                <span className="min-w-0 truncate">{label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : scanning ? (
        <span className="pr-1 text-[10px] text-faint">Scanning…</span>
      ) : undefined
      ),
      body: (
      <div className="p-2 pt-1">
        {discoveries.length === 0 && repoTabs.length === 0 && (
          <p className="px-2 py-4 text-xs leading-relaxed text-muted">
            Add a project directory on Home so gitmoire can list repositories and worktrees here.
          </p>
        )}
        {openRows.length > 0 && (
          <div className="mb-3">
            <div className="mb-1 flex items-center gap-2 px-2 py-1">
              <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
                Open
              </span>
              <span className="rounded-sm bg-primary/15 px-1.5 font-mono text-[10px] text-primary">
                {repoTabs.filter((p) => !hiddenSet.has(p)).length}
              </span>
            </div>
            {renderGrouped(openRows, 'open', true)}
          </div>
        )}
        {visibleRows.length === 0 && openRows.length === 0 && (discoveries.length > 0 || repoTabs.length > 0) && (
          <p className="px-2 py-4 text-xs leading-relaxed text-muted">
            Every repository is hidden. Use the eye button above to restore one.
          </p>
        )}
        {catalogRows.length > 0 && renderGrouped(catalogRows, 'catalog')}
      </div>
      ),
    },
    {
      id: 'installed',
      icon: <Sparkles className="size-3.5 shrink-0" />,
      count: detectedCount,
      action:
        detectingAgents && detectedCount === 0 ? (
          <Spinner className="mr-2 size-3.5 shrink-0 text-primary" />
        ) : undefined,
      body: <AgentsSidebarDetected />,
    },
    {
      id: 'sessions',
      icon: <Bot className="size-3.5 shrink-0" />,
      count: agentTabCount,
      body: <AgentsSidebarSessions />,
    },
    {
      id: 'previous',
      icon: <History className="size-3.5 shrink-0" />,
      count: recentCount,
      body: <AgentsSidebarPrevious />,
    },
    {
      id: 'graph',
      icon: <GitBranch className="size-3.5 shrink-0" />,
      count: changedFileCount,
      body: (
        <AgentsSidebarGit
          repoPath={launchPath}
          version={statusVersion}
          lists={lists}
          onSelectPath={selectAgentWorktree}
          onWorktreesChanged={reloadWorktrees}
        />
      ),
    },
  ];

  return (
    <aside className={cn('flex h-full min-h-0 w-full flex-col bg-surface/40', className)}>
      <AgentsSidebarStack items={items} side={side} />

      {side === 'left' && (
      <div className="flex shrink-0 items-end gap-1.5 border-t border-border-subtle p-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Hint
            label={
              <span className="flex items-center gap-1">
                Start an agent in the selected folder
                {formatCombo('alt+t').map((cap) => (
                  <Kbd key={cap}>{cap}</Kbd>
                ))}
              </span>
            }
          >
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              disabled={!launchPath}
              onClick={() => useUi.getState().openDialog('addAgent')}
            >
              <Plus className="size-3.5" /> Add agent
            </Button>
          </Hint>
          <Hint
            label={
              <span className="flex items-center gap-1">
                Open a shell in the selected folder
                {formatCombo('ctrl+`').map((cap) => (
                  <Kbd key={cap}>{cap}</Kbd>
                ))}
              </span>
            }
          >
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              disabled={!launchPath}
              onClick={() => openAgentsShell(launchPath)}
            >
              <SquareTerminal className="size-3.5" /> Add terminal
            </Button>
          </Hint>
          <Hint
            label={
              <span className="flex items-center gap-1">
                Plan and deploy several agents
                {formatCombo('alt+o').map((cap) => (
                  <Kbd key={cap}>{cap}</Kbd>
                ))}
              </span>
            }
          >
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-center"
              onClick={() => useUi.getState().openDialog('orchestrator')}
            >
              <Swords className="size-3.5" /> Orchestrator
            </Button>
          </Hint>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <AgentsSidebarRecentAgents />
          <AgentsSidebarViewMenu />
        </div>
      </div>
      )}

      {repoMenu && (
        <DropdownMenu open onOpenChange={(open) => !open && setRepoMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: repoMenu.x, top: repoMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel className="max-w-64 truncate font-mono text-[10px]">
              {repoMenu.path}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                hideInventoryPath(repoMenu.path);
                setRepoMenu(null);
              }}
            >
              <EyeOff /> Hide from Agents
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </aside>
  );
}
