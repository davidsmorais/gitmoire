import { useEffect, useMemo, useState } from 'react';
import { FolderTree, Plus } from 'lucide-react';
import { Button, cn, Hint } from '@darkmagicstudios/design-system';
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

type ListState = WorktreeInfo[] | 'loading' | 'error';

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function AgentsSidebar({ className }: { className?: string }) {
  const discoveries = useProjects((s) => s.discoveries);
  const logos = useProjects((s) => s.logos);
  const scanning = useProjects((s) => s.scanning);
  const repositoryGroups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const launchPath = useAgents((s) => s.launchPath);
  const setLaunchPath = useAgents((s) => s.setLaunchPath);
  const ensureLaunchPath = useAgents((s) => s.ensureLaunchPath);

  const [lists, setLists] = useState<Record<string, ListState>>({});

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
      const linked = list.filter((w) => !w.isMain);
      const prev = byMain.get(key);
      if (!prev) {
        byMain.set(key, { main, linked, labelName: d.name });
      } else if (d.path === main.path) {
        prev.labelName = d.name;
      }
    }
    return Array.from(byMain.values());
  }, [discoveries, lists]);

  const mainPaths = useMemo(() => mainRows.map((r) => r.main.path), [mainRows]);

  const segments = useMemo(
    () => buildTabGroupSegments(mainPaths, repositoryGroups, assignments, worktreeMainPaths),
    [mainPaths, repositoryGroups, assignments, worktreeMainPaths],
  );

  useEffect(() => {
    if (mainPaths.length === 0) return;
    const first = mainPaths[0];
    ensureLaunchPath(first);
    if (launchPath && mainPaths.includes(launchPath)) return;
    setLaunchPath(first);
  }, [mainPaths, launchPath, ensureLaunchPath, setLaunchPath]);

  return (
    <aside
      className={cn(
        'flex h-full min-h-0 w-full flex-col bg-surface/40',
        className,
      )}
    >
      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Repositories</span>
        {scanning && <span className="text-[10px] text-faint">Scanning…</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {discoveries.length === 0 && (
          <p className="px-2 py-4 text-xs leading-relaxed text-muted">
            Add a project directory on Home so gitmoire can list repositories and worktrees here.
          </p>
        )}
        {discoveries.length > 0 &&
          segments.map((segment) => {
            const rows = mainRows.filter((row) => {
              const gid =
                groupIdForPath(row.main.path, assignments, worktreeMainPaths) ?? UNGROUPED_TAB_GROUP;
              return gid === segment.groupId;
            });
            if (rows.length === 0) return null;
            const showLabel = repositoryGroups.length > 0;
            return (
              <div key={segment.groupId} className="mb-3 last:mb-0">
                {showLabel && (
                  <div className="mb-1 flex items-center gap-2 px-2 py-1">
                    {segment.colorId && (
                      <span className="size-1.5 shrink-0 rounded-full" style={groupColorStyle(segment.colorId)} />
                    )}
                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
                      {segment.label}
                    </span>
                  </div>
                )}
                <div className="flex flex-col gap-0.5">
                  {rows.map((row) => {
                    const mainSel = launchPath === row.main.path;
                    const mainLogo = logoFromMap(logos, row.main.path);
                    return (
                      <div key={row.main.path} className="rounded-md">
                        <button
                          type="button"
                          onClick={() => setLaunchPath(row.main.path)}
                          title={row.main.path}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                            mainSel ? 'bg-primary/15 text-foreground' : 'text-muted hover:bg-surface-raised/60',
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
                        {row.linked.map((wt) => {
                          const sel = launchPath === wt.path;
                          const hue = worktreeHueFor(wt.path);
                          let wtLogo = logoFromMap(logos, wt.path);
                          if (!wtLogo) wtLogo = logoFromMap(logos, row.main.path);
                          return (
                            <button
                              key={wt.path}
                              type="button"
                              onClick={() => setLaunchPath(wt.path)}
                              title={wt.path}
                              className={cn(
                                'flex w-full items-center gap-2 rounded-md py-1 pl-7 pr-2 text-left text-xs transition-colors',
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
      <AgentsSidebarSessions />
      <MiniCommitGraph
        repoPath={launchPath}
        className="h-52 shrink-0 border-t border-border-subtle"
        onOpenCommit={() => {
          if (launchPath) void activateRepo(launchPath);
        }}
      />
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
    </aside>
  );
}
