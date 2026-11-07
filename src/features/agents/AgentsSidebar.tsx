import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  Bot,
  ChevronRight,
  EyeOff,
  FolderGit2,
  FolderTree,
  GitBranch,
  Plus,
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
} from '@darkmagicstudios/design-system';
import type { WorktreeInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import {
  buildTabGroupSegments,
  groupColorStyle,
  groupIdForPath,
  UNGROUPED_TAB_GROUP,
} from '@/features/repository/repoGroups';
import { worktreeHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { MiniCommitGraph } from '@/features/graph/MiniCommitGraph';
import { activateRepo } from '@/features/repository/repoActions';
import { useAgents } from './store';
import { AgentsSidebarSessions } from './AgentsSidebarSessions';
import { AgentsSidebarSection } from './AgentsSidebarSection';

type ListState = WorktreeInfo[] | 'loading' | 'error';

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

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
  const agentTabCount = useAgents((s) => s.tabs.length);

  const [lists, setLists] = useState<Record<string, ListState>>({});
  const [repoMenu, setRepoMenu] = useState<{ path: string; x: number; y: number } | null>(null);

  const reposOpen = inventorySectionOpen(inventorySections, 'repositories');
  const sessionsOpen = inventorySectionOpen(inventorySections, 'sessions');
  const graphOpen = inventorySectionOpen(inventorySections, 'graph');

  useEffect(() => {
    let cancelled = false;
    const unique = Array.from(new Set(discoveries.map((d) => d.path)));
    for (const p of unique) {
      setLists((s) => (s[p] === undefined ? { ...s, [p]: 'loading' } : s));
    }
    const run = async () => {
      for (const path of unique) {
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
  }, [discoveries]);

  const mainRows = useMemo(() => {
    const byMain = new Map<
      string,
      { main: WorktreeInfo; linked: WorktreeInfo[]; labelName: string }
    >();
    for (const d of discoveries) {
      const list = lists[d.path];
      if (!list || list === 'loading' || list === 'error') continue;
      const main = list.find((w) => w.isMain) ?? list[0];
      if (!main) continue;
      const key = main.path;
      const linked = list.filter((w) => !w.isMain && !hiddenInventoryPaths.includes(w.path));
      const prev = byMain.get(key);
      if (!prev) {
        byMain.set(key, { main, linked, labelName: d.name });
      } else if (d.path === main.path) {
        prev.labelName = d.name;
        prev.linked = linked;
      }
    }
    return Array.from(byMain.values());
  }, [discoveries, lists, hiddenInventoryPaths]);

  const hiddenSet = useMemo(() => new Set(hiddenInventoryPaths), [hiddenInventoryPaths]);

  const visibleRows = useMemo(
    () => mainRows.filter((row) => !hiddenSet.has(row.main.path)),
    [mainRows, hiddenSet],
  );

  const selectablePaths = useMemo(
    () =>
      visibleRows.flatMap((row) => [
        row.main.path,
        ...(collapsedInventoryRepos[row.main.path] ? [] : row.linked.map((w) => w.path)),
      ]),
    [visibleRows, collapsedInventoryRepos],
  );

  const segments = useMemo(
    () =>
      buildTabGroupSegments(
        visibleRows.map((r) => r.main.path),
        repositoryGroups,
        assignments,
        worktreeMainPaths,
      ),
    [visibleRows, repositoryGroups, assignments, worktreeMainPaths],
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
        label: basename(path),
      })),
    [hiddenInventoryPaths],
  );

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
        count={visibleRows.length}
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
          {discoveries.length === 0 && (
            <p className="px-2 py-4 text-xs leading-relaxed text-muted">
              Add a project directory on Home so gitmoire can list repositories and worktrees here.
            </p>
          )}
          {discoveries.length > 0 && visibleRows.length === 0 && (
            <p className="px-2 py-4 text-xs leading-relaxed text-muted">
              Every repository is hidden. Use the eye button above to restore one.
            </p>
          )}
          {discoveries.length > 0 &&
            segments.map((segment) => {
              const rows = visibleRows.filter((row) => {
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
                    {rows.map((row) => {
                      const mainSel = launchPath === row.main.path;
                      const mainLogo = logoFromMap(logos, row.main.path);
                      const worktreesCollapsed = !!collapsedInventoryRepos[row.main.path];
                      const hasLinked = row.linked.length > 0;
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
                                  toggleInventoryRepoCollapsed(row.main.path);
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
                            <button
                              type="button"
                              onClick={() => setLaunchPath(row.main.path)}
                              onContextMenu={(e) => openRepoMenu(row.main.path, e)}
                              title={row.main.path}
                              className={cn(
                                'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                                mainSel
                                  ? 'bg-primary/15 text-foreground'
                                  : 'text-muted hover:bg-surface-raised/60',
                              )}
                            >
                              {mainLogo && (
                                <img
                                  src={mainLogo}
                                  alt=""
                                  className="size-5 shrink-0 rounded-sm object-cover"
                                />
                              )}
                              <span className="min-w-0 flex-1 truncate font-medium">{row.labelName}</span>
                              {row.main.branch && (
                                <span className="max-w-20 shrink-0 truncate font-mono text-[10px] text-faint">
                                  {row.main.branch}
                                </span>
                              )}
                            </button>
                          </div>
                          {!worktreesCollapsed &&
                            row.linked.map((wt) => {
                              const sel = launchPath === wt.path;
                              const hue = worktreeHueFor(wt.path);
                              let wtLogo = logoFromMap(logos, wt.path);
                              if (!wtLogo) wtLogo = logoFromMap(logos, row.main.path);
                              return (
                                <button
                                  key={wt.path}
                                  type="button"
                                  onClick={() => setLaunchPath(wt.path)}
                                  onContextMenu={(e) => openRepoMenu(wt.path, e)}
                                  title={wt.path}
                                  className={cn(
                                    'flex w-full items-center gap-2 rounded-md py-1 pl-9 pr-2 text-left text-xs transition-colors',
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
                                  <span className="min-w-0 flex-1 truncate">{basename(wt.path)}</span>
                                  {wt.branch && (
                                    <span className="max-w-16 shrink-0 truncate font-mono text-[10px] text-faint">
                                      {wt.branch}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
        </div>
      </AgentsSidebarSection>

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

      <div className="shrink-0 border-t border-border-subtle p-2">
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
