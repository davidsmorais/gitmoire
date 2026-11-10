import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  Bot,
  ChevronRight,
  EyeOff,
  FolderGit2,
  GitBranch,
  History,
  Plus,
  Sparkles,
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
  Spinner,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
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
import { MiniCommitGraph } from '@/features/graph/MiniCommitGraph';
import { activateRepo } from '@/features/repository/repoActions';
import { useAgents } from './store';
import { AgentsSidebarSessions } from './AgentsSidebarSessions';
import { AgentsSidebarPrevious } from './AgentsSidebarPrevious';
import { AgentsSidebarDetected } from './AgentsSidebarDetected';
import { AgentsSidebarSection } from './AgentsSidebarSection';
import { AgentsInventoryRepoRows } from './AgentsInventoryRepoRows';
import {
  inventoryBasename,
  mainPathsForOpenTabs,
  mergeOpenTabsIntoInventory,
  openTabInventoryRows,
  type AgentsInventoryRow,
  type WorktreeListState,
} from './agentsInventory';

function inventorySectionOpen(sections: Partial<Record<string, boolean>>, id: string): boolean {
  return sections[id] !== false;
}

export function AgentsSidebar({ className }: { className?: string }) {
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
  const hiddenInventoryPaths = useAgents((s) => s.hiddenInventoryPaths);
  const collapsedInventoryRepos = useAgents((s) => s.collapsedInventoryRepos);
  const inventorySections = useAgents((s) => s.inventorySections);
  const hideInventoryPath = useAgents((s) => s.hideInventoryPath);
  const unhideInventoryPath = useAgents((s) => s.unhideInventoryPath);
  const toggleInventoryRepoCollapsed = useAgents((s) => s.toggleInventoryRepoCollapsed);
  const setInventorySection = useAgents((s) => s.setInventorySection);
  const agentTabCount = useAgents((s) => (s.launchPath ? s.tabs.filter((t) => t.repoPath === s.launchPath).length : 0));
  const recentCount = useAgents((s) => s.recents.filter((r) => !r.archived).length);
  const detectedCount = useAgents((s) => s.detected.length);
  const detectingAgents = useAgents((s) => s.detecting);

  const [lists, setLists] = useState<Record<string, WorktreeListState>>({});
  const [repoMenu, setRepoMenu] = useState<{ path: string; x: number; y: number } | null>(null);

  const reposOpen = inventorySectionOpen(inventorySections, 'repositories');
  const installedOpen = inventorySectionOpen(inventorySections, 'installed');
  const sessionsOpen = inventorySectionOpen(inventorySections, 'sessions');
  const previousOpen = inventorySectionOpen(inventorySections, 'previous');
  const graphOpen = inventorySectionOpen(inventorySections, 'graph');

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

  const openTabPathSet = useMemo(
    () => new Set(repoTabs.filter((p) => !hiddenSet.has(p))),
    [repoTabs, hiddenSet],
  );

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

  const catalogRows = useMemo(
    () => visibleRows.filter((row) => scannedMainPaths.has(row.main.path)),
    [visibleRows, scannedMainPaths],
  );

  const selectablePaths = useMemo(() => {
    const paths = new Set<string>();
    for (const tab of repoTabs) {
      if (!hiddenSet.has(tab)) paths.add(tab);
    }
    for (const row of visibleRows) {
      paths.add(row.main.path);
      if (!collapsedInventoryRepos[row.main.path]) {
        for (const wt of row.linked) paths.add(wt.path);
      }
    }
    return Array.from(paths);
  }, [repoTabs, visibleRows, collapsedInventoryRepos, hiddenSet]);

  const segments = useMemo(
    () =>
      buildTabGroupSegments(
        catalogRows.map((r) => r.main.path),
        repositoryGroups,
        assignments,
        worktreeMainPaths,
      ),
    [catalogRows, repositoryGroups, assignments, worktreeMainPaths],
  );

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

  const selectRepoPath = (path: string) => {
    setLaunchPath(path);
    if (repoTabs.includes(path) && useRepo.getState().repo?.path !== path) {
      void useRepo.getState().open(path).catch(() => undefined);
    }
  };

  const openRepoMenu = (path: string, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRepoMenu({ path, x: e.clientX, y: e.clientY });
  };

  return (
    <aside className={cn('flex h-full min-h-0 w-full flex-col bg-surface/40', className)}>
      <AgentsSidebarSection
        className={cn(reposOpen && 'min-h-0 flex-1')}
        icon={<FolderGit2 className="size-3.5 shrink-0" />}
        title="Repositories"
        count={catalogRows.length + (openRows.length > 0 ? openRows.length : 0)}
        open={reposOpen}
        onToggle={() => setInventorySection('repositories', !reposOpen)}
        action={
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
        }
      >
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
              <div className="flex flex-col gap-0.5">
                <AgentsInventoryRepoRows
                  rows={openRows}
                  openTabPaths={openTabPathSet}
                  launchPath={launchPath}
                  logos={logos}
                  collapsedInventoryRepos={collapsedInventoryRepos}
                  openTabsOnly
                  onSelectPath={selectRepoPath}
                  onToggleWorktrees={toggleInventoryRepoCollapsed}
                  onContextMenu={openRepoMenu}
                />
              </div>
            </div>
          )}
          {visibleRows.length === 0 && openRows.length === 0 && (discoveries.length > 0 || repoTabs.length > 0) && (
            <p className="px-2 py-4 text-xs leading-relaxed text-muted">
              Every repository is hidden. Use the eye button above to restore one.
            </p>
          )}
          {catalogRows.length > 0 &&
            segments.map((segment) => {
              const rows = catalogRows.filter((row) => {
                const gid =
                  groupIdForPath(row.main.path, assignments, worktreeMainPaths) ?? UNGROUPED_TAB_GROUP;
                return gid === segment.groupId;
              });
              if (rows.length === 0) return null;
              const showLabel = repositoryGroups.length > 0;
              const groupCollapsed = !!collapsedGroups[segment.groupId];
              if (showLabel && groupCollapsed) {
                return (
                  <button
                    key={segment.groupId}
                    type="button"
                    onClick={() => toggleRepoTabGroupCollapsed(segment.groupId)}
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
                      {rows.length}
                    </span>
                  </button>
                );
              }
              return (
                <div key={segment.groupId} className="mb-3 last:mb-0">
                  {showLabel && (
                    <button
                      type="button"
                      onClick={() => toggleRepoTabGroupCollapsed(segment.groupId)}
                      className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-surface-raised/50"
                    >
                      <ChevronRight className="size-3 shrink-0 text-faint" />
                      {segment.colorId && (
                        <span
                          className="size-1.5 shrink-0 rounded-full"
                          style={groupColorStyle(segment.colorId)}
                        />
                      )}
                      <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
                        {segment.label}
                      </span>
                    </button>
                  )}
                  <div className="flex flex-col gap-0.5">
                    <AgentsInventoryRepoRows
                      rows={rows}
                      openTabPaths={openTabPathSet}
                      launchPath={launchPath}
                      logos={logos}
                      collapsedInventoryRepos={collapsedInventoryRepos}
                      onSelectPath={selectRepoPath}
                      onToggleWorktrees={toggleInventoryRepoCollapsed}
                      onContextMenu={openRepoMenu}
                    />
                  </div>
                </div>
              );
            })}
        </div>
      </AgentsSidebarSection>

      <div className="flex shrink-0 flex-col gap-1.5 border-t border-border-subtle p-2">
        <Hint label="Start an agent in the selected folder">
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
        <Hint label="Plan and deploy several agents">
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

      <div className="flex max-h-[55%] min-h-0 shrink flex-col overflow-y-auto">
      <AgentsSidebarSection
        className="shrink-0"
        icon={<Sparkles className="size-3.5 shrink-0" />}
        title="Installed"
        count={detectedCount}
        open={installedOpen}
        onToggle={() => setInventorySection('installed', !installedOpen)}
        action={
          detectingAgents && detectedCount === 0 ? (
            <Spinner className="mr-2 size-3.5 shrink-0 text-primary" />
          ) : undefined
        }
      >
        <AgentsSidebarDetected />
      </AgentsSidebarSection>

      <AgentsSidebarSection
        className="shrink-0"
        icon={<Bot className="size-3.5 shrink-0" />}
        title="Agents"
        count={agentTabCount}
        open={sessionsOpen}
        onToggle={() => setInventorySection('sessions', !sessionsOpen)}
      >
        <AgentsSidebarSessions />
      </AgentsSidebarSection>

      <AgentsSidebarSection
        className="shrink-0"
        icon={<History className="size-3.5 shrink-0" />}
        title="Previous"
        count={recentCount}
        open={previousOpen}
        onToggle={() => setInventorySection('previous', !previousOpen)}
      >
        <AgentsSidebarPrevious />
      </AgentsSidebarSection>

      <AgentsSidebarSection
        className="shrink-0"
        icon={<GitBranch className="size-3.5 shrink-0" />}
        title="Graph"
        open={graphOpen}
        onToggle={() => setInventorySection('graph', !graphOpen)}
      >
        <MiniCommitGraph
          repoPath={graphOpen ? launchPath : null}
          className="h-52 border-t border-border-subtle"
          onOpenCommit={() => {
            if (launchPath) void activateRepo(launchPath);
          }}
        />
      </AgentsSidebarSection>

      </div>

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
