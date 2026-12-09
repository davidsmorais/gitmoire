import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Spinner,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@darkmagicstudios/design-system';
import { STATS_RANGE_PRESETS, type StatsProgress } from '@darkmagicstudios/core';
import { CommandPalette } from '@/components/CommandPalette';
import { RepoTabs } from '@/components/RepoTabs';
import { listen } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { AgentUsageView } from './AgentUsageView';
import { ExportMenu } from './ExportMenu';
import { IndexProgress } from './IndexProgress';
import { RepoStatsView } from './RepoStatsView';
import { SectionCard } from './SectionCard';
import { ShareCardDialog } from './ShareCardDialog';
import { useGlobalScope } from './globalScope';
import { StatsRangeControl } from './StatsRangeControl';
import { UserStatsView } from './UserStatsView';
import {
  agentExportTarget,
  exportCsv,
  exportJson,
  repoExportTarget,
  userExportTarget,
  type ExportTarget,
} from './exportActions';
import { repoLabel } from './dates';
import { useStats, type StatsTab } from './store';
import { useReplay } from '@/features/replay/store';

const ReplayDialog = lazy(() => import('@/features/replay/ReplayDialog').then((m) => ({ default: m.ReplayDialog })));

const noRefresh = async (): Promise<void> => undefined;

export function StatsPage() {
  const tab = useStats((s) => s.tab);
  const preset = useStats((s) => s.preset);
  const excludeMerges = useStats((s) => s.excludeMerges);
  const dateRange = useStats((s) => s.dateRange);
  const repo = useStats((s) => s.repo);
  const history = useStats((s) => s.history);
  const user = useStats((s) => s.user);
  const agents = useStats((s) => s.agents);
  const progress = useStats((s) => s.progress);
  const indexingPath = useStats((s) => s.indexingPath);
  const loading = useStats((s) => s.loading);
  const error = useStats((s) => s.error);
  const setTab = useStats((s) => s.setTab);
  const setExcludeMerges = useStats((s) => s.setExcludeMerges);
  const cancelIndexing = useStats((s) => s.cancelIndexing);
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const scope = useGlobalScope((s) => s.selected);
  const projectLogos = useProjects((s) => s.logos);
  const repoLogos = useMemo(
    () => Object.fromEntries((user?.topRepos ?? []).flatMap((entry) => { const logo = logoFromMap(projectLogos, entry.repo); return logo ? [[entry.repo, logo]] : []; })),
    [user, projectLogos],
  );
  const repoLogo = useProjects((s) => (repoPath ? logoFromMap(s.logos, repoPath) : undefined));
  const [shareOpen, setShareOpen] = useState(false);
  const replayOpen = useReplay((s) => s.open);
  const setReplayOpen = useReplay((s) => s.setOpen);

  useEffect(() => {
    void useProjects.getState().load();
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void listen('stats-progress', (payload) => useStats.getState().setProgress(payload as StatsProgress)).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const state = useStats.getState();
    if (tab === 'repo' && repoPath) { void state.loadRepo(repoPath); void state.loadAgents(); }
    if (tab === 'global') void state.loadGlobal(repoPath);
  }, [tab, preset, excludeMerges, dateRange, repoPath, scope]);

  const target: ExportTarget | null = useMemo(() => {
    if (tab === 'repo') return repo && repoPath ? repoExportTarget(repoPath, repo, history) : null;
    if (user) return userExportTarget(user);
    return agents ? agentExportTarget(agents) : null;
  }, [tab, repo, repoPath, history, user, agents]);

  const rangeLabel = dateRange
    ? `${new Date((dateRange.since ?? 0) * 1000).toISOString().slice(0, 10)} – ${new Date((dateRange.until ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10)} (UTC)`
    : STATS_RANGE_PRESETS.find((option) => option.id === preset)?.label ?? 'All time';
  const shareLogo = tab === 'repo' ? repoLogo ?? null : null;
  const wrappedReady = Boolean(target && agents && !indexingPath && !error && (tab === 'repo' ? repo : user));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <RepoTabs />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 pb-4 pt-3">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3">
          <Tabs value={tab} onValueChange={(value) => setTab(value as StatsTab)}>
            <TabsList>
              <TabsTrigger value="global">Global</TabsTrigger>
              <TabsTrigger value="repo">{repoPath ? `Repo · ${repoLabel(repoPath)}` : 'Repo'}</TabsTrigger>
            </TabsList>
          </Tabs>
          <StatsRangeControl />
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <Switch checked={excludeMerges} onCheckedChange={setExcludeMerges} />
            Exclude merge commits
          </label>
          <span className="ml-auto" />
          <Button size="sm" variant="secondary" disabled={tab === 'repo' && !repoPath} onClick={() => setReplayOpen(true)}>Replay</Button>
          <Button size="sm" disabled={!wrappedReady} onClick={() => setShareOpen(true)}>Repo Wrapped</Button>
          <ExportMenu
            disabled={!wrappedReady}
            onShare={() => setShareOpen(true)}
            onJson={() => target && exportJson(target)}
            onCsv={() => target && exportCsv(target)}
          />
        </div>
        {indexingPath && (
          <div className="mx-auto w-full max-w-5xl">
            <IndexProgress path={indexingPath} progress={progress} onCancel={() => void cancelIndexing()} />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
            {error ? (
              <p className="py-10 text-center text-sm text-danger [overflow-wrap:anywhere]">{error}</p>
            ) : tab === 'repo' && !repoPath ? (
              <p className="py-10 text-center text-sm text-muted">Open a repository to see its stats.</p>
            ) : tab === 'repo' && repo ? (
              <RepoStatsView stats={repo} history={history} logoUrl={repoLogo} />
            ) : tab === 'global' && (user || agents) ? (
              <>
                {user && (
                  <UserStatsView stats={user} onAliasesChanged={() => void useStats.getState().loadUser(repoPath)} />
                )}
                {agents && (
                  <SectionCard title="Agent usage" aside="runs launched from gitmoire">
                    <AgentUsageView usage={agents} />
                  </SectionCard>
                )}
              </>
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
                <Spinner size={16} />
                Counting commits…
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <ShareCardDialog
        open={shareOpen}
        target={target}
        rangeLabel={rangeLabel}
        logoUrl={shareLogo}
        tab={tab}
        onTabChange={setTab}
        hasRepo={Boolean(repoPath)}
        pending={!(agents && (tab === 'repo' ? repo : user))}
        wrapped={agents && (tab === 'repo' ? repo : user) ? { repoPath: tab === 'repo' ? repoPath : null, repo: tab === 'repo' ? repo : null, user: tab === 'global' ? user : null, agents, rangeLabel, logoUrl: shareLogo, logos: repoLogos } : undefined}
        onClose={() => setShareOpen(false)}
      />
      {replayOpen && (
        <Suspense fallback={null}>
          <ReplayDialog open={replayOpen} repoPath={repoPath} initialMode={tab} title={repoPath ? repoLabel(repoPath) : 'gitmoire'} onClose={() => setReplayOpen(false)} />
        </Suspense>
      )}
      <CommandPalette onRefresh={noRefresh} targetPath={repoPath} />
    </div>
  );
}
