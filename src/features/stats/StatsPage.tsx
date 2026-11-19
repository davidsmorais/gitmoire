import { useEffect, useMemo, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@darkmagicstudios/design-system';
import { STATS_RANGE_PRESETS, type StatsProgress, type StatsRangePreset } from '@darkmagicstudios/core';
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

const noRefresh = async (): Promise<void> => undefined;

export function StatsPage() {
  const tab = useStats((s) => s.tab);
  const preset = useStats((s) => s.preset);
  const excludeMerges = useStats((s) => s.excludeMerges);
  const repo = useStats((s) => s.repo);
  const history = useStats((s) => s.history);
  const user = useStats((s) => s.user);
  const agents = useStats((s) => s.agents);
  const progress = useStats((s) => s.progress);
  const indexingPath = useStats((s) => s.indexingPath);
  const loading = useStats((s) => s.loading);
  const error = useStats((s) => s.error);
  const setTab = useStats((s) => s.setTab);
  const setPreset = useStats((s) => s.setPreset);
  const setExcludeMerges = useStats((s) => s.setExcludeMerges);
  const cancelIndexing = useStats((s) => s.cancelIndexing);
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const repoLogo = useProjects((s) => (repoPath ? logoFromMap(s.logos, repoPath) : undefined));
  const [shareOpen, setShareOpen] = useState(false);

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
    if (tab === 'repo' && repoPath) void state.loadRepo(repoPath);
    if (tab === 'global') void state.loadGlobal(repoPath);
  }, [tab, preset, excludeMerges, repoPath]);

  const target: ExportTarget | null = useMemo(() => {
    if (tab === 'repo') return repo && repoPath ? repoExportTarget(repoPath, repo, history) : null;
    if (user) return userExportTarget(user);
    return agents ? agentExportTarget(agents) : null;
  }, [tab, repo, repoPath, history, user, agents]);

  const rangeLabel = STATS_RANGE_PRESETS.find((option) => option.id === preset)?.label ?? 'All time';
  const shareLogo = tab === 'repo' ? repoLogo ?? null : null;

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
          <Select value={preset} onValueChange={(value) => setPreset(value as StatsRangePreset)}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATS_RANGE_PRESETS.map((option) => (
                <SelectItem key={option.id} value={option.id} className="text-xs">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <Switch checked={excludeMerges} onCheckedChange={setExcludeMerges} />
            Exclude merge commits
          </label>
          <span className="ml-auto" />
          <ExportMenu
            disabled={!target}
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
        onClose={() => setShareOpen(false)}
      />
      <CommandPalette onRefresh={noRefresh} targetPath={repoPath} />
    </div>
  );
}
