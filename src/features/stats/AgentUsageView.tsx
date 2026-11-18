import { formatDuration, type AgentUsage } from '@darkmagicstudios/core';
import { AgentGroupList } from './AgentGroupList';
import { SectionCard } from './SectionCard';
import { StatTile } from './StatTile';
import { repoLabel } from './dates';

const dayRuns = (usage: AgentUsage): { day: string; count: number }[] =>
  usage.byDay.map((entry) => ({ day: entry.day, count: entry.runs }));

interface AgentUsageViewProps {
  usage: AgentUsage;
}

export function AgentUsageView({ usage }: AgentUsageViewProps) {
  const total = usage.runs.length;
  const finished = usage.runs.filter((run) => run.outcome === 'finished').length;
  const failed = usage.runs.filter((run) => run.outcome === 'failed').length;
  const cancelled = usage.runs.filter((run) => run.outcome === 'cancelled').length;
  const days = dayRuns(usage);
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const seconds = usage.byAgent.reduce((sum, group) => sum + group.totalSecs, 0);
  if (total === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted">
        No agent runs yet. Runs launched from inside gitmoire show up here.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Runs" value={String(total)} />
        <StatTile label="Finished" value={String(finished)} />
        <StatTile label="Failed" value={String(failed)} hint={`${cancelled} cancelled`} />
        <StatTile label="Total time" value={formatDuration(seconds)} />
      </div>
      <SectionCard title="Runs over time">
        <div className="flex h-24 items-end gap-[3px]" role="img" aria-label="Agent runs per day">
          {days.map((entry) => (
            <div
              key={entry.day}
              title={`${entry.day}: ${entry.count}`}
              className="min-w-[4px] flex-1 rounded-[2px] bg-primary/80"
              style={{ height: `${Math.max(6, (entry.count / maxDay) * 100)}%` }}
            />
          ))}
        </div>
      </SectionCard>
      <div className="grid gap-3 lg:grid-cols-2">
        <SectionCard title="Per agent" aside="green finished · red failed · amber cancelled">
          <AgentGroupList groups={usage.byAgent} />
        </SectionCard>
        <SectionCard title="Per repo">
          <AgentGroupList groups={usage.byRepo} label={repoLabel} />
        </SectionCard>
      </div>
      <SectionCard title="Per run type">
        <AgentGroupList groups={usage.byKind} />
      </SectionCard>
    </div>
  );
}
