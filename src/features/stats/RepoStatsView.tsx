import { formatCompact, WEEKDAY_LABELS, type Milestone, type RepoStats } from '@darkmagicstudios/core';
import { DistributionBars } from './DistributionBars';
import { ContributorsTable } from './ContributorsTable';
import { Heatmap } from './Heatmap';
import { HistoryTimeline } from './HistoryTimeline';
import { HotspotsTable } from './HotspotsTable';
import { MakeupPanel } from './MakeupPanel';
import { SectionCard } from './SectionCard';
import { StatTile } from './StatTile';

const HOUR_LABELS = Array.from({ length: 24 }, (_, hour) => String(hour));

interface RepoStatsViewProps {
  stats: RepoStats;
  history: Milestone[];
}

export function RepoStatsView({ stats, history }: RepoStatsViewProps) {
  const { activity } = stats;
  const additions = stats.contributors.reduce((sum, c) => sum + c.additions, 0);
  const deletions = stats.contributors.reduce((sum, c) => sum + c.deletions, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Commits" value={formatCompact(activity.total)} />
        <StatTile label="Contributors" value={String(stats.contributors.length)} />
        <StatTile label="Lines added" value={`+${formatCompact(additions)}`} />
        <StatTile label="Lines removed" value={`−${formatCompact(deletions)}`} />
      </div>
      <SectionCard title="Commit activity" aside={`${activity.total} commits`}>
        <Heatmap days={activity.days} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Busiest weekdays</span>
            <DistributionBars labels={WEEKDAY_LABELS} values={activity.weekdays} ariaLabel="Commits per weekday" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Busiest hours</span>
            <DistributionBars labels={HOUR_LABELS} values={activity.hours} ariaLabel="Commits per hour" showEvery={3} />
          </div>
        </div>
      </SectionCard>
      <SectionCard title="Contributors">
        <ContributorsTable contributors={stats.contributors} />
      </SectionCard>
      <div className="grid gap-3 lg:grid-cols-2">
        <SectionCard title="Hotspots" aside="most changed files">
          <HotspotsTable hotspots={stats.hotspots} emptyText="No file changes in this range." />
        </SectionCard>
        <SectionCard title="Bus factor hint" aside="single-author files">
          <HotspotsTable hotspots={stats.singleAuthorFiles} emptyText="Every busy file has more than one author." />
        </SectionCard>
      </div>
      <SectionCard title="Codebase makeup">
        <MakeupPanel makeup={stats.makeup} />
      </SectionCard>
      <SectionCard title="History">
        <HistoryTimeline milestones={history} />
      </SectionCard>
    </div>
  );
}
