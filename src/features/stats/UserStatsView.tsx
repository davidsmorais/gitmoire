import { formatCompact, formatDuration, WEEKDAY_LABELS, type LanguageStat, type RepoCount, type UserStats } from '@darkmagicstudios/core';
import { AliasesEditor } from './AliasesEditor';
import { DistributionBars } from './DistributionBars';
import { Heatmap } from './Heatmap';
import { SectionCard } from './SectionCard';
import { ShowMore, useSectionLimit } from './ShowMore';
import { StatTile } from './StatTile';
import { repoLabel } from './dates';

const HOUR_LABELS = Array.from({ length: 24 }, (_, hour) => String(hour));

function RepoBars({ repos }: { repos: RepoCount[] }) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(repos);
  const max = Math.max(1, ...repos.map((repo) => repo.commits));
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col gap-1.5">
        {visible.map((repo) => (
          <li key={repo.repo} className="flex items-center gap-2 text-xs">
            <span className="w-32 shrink-0 truncate" title={repo.repo}>
              {repoLabel(repo.repo)}
            </span>
            <div className="h-2 flex-1 rounded-full bg-surface-raised">
              <div className="h-2 rounded-full bg-primary/70" style={{ width: `${(repo.commits / max) * 100}%` }} />
            </div>
            <span className="w-12 shrink-0 text-right tabular-nums text-muted">{repo.commits}</span>
          </li>
        ))}
      </ul>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}

function LanguageBars({ languages }: { languages: LanguageStat[] }) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(languages);
  const max = Math.max(1, ...languages.map((language) => language.loc));
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col gap-1.5">
        {visible.map((language) => (
          <li key={language.name} className="flex items-center gap-2 text-xs">
            <span className="w-24 shrink-0 truncate">{language.name}</span>
            <div className="h-2 flex-1 rounded-full bg-surface-raised">
              <div className="h-2 rounded-full bg-primary/70" style={{ width: `${(language.loc / max) * 100}%` }} />
            </div>
            <span className="w-16 shrink-0 text-right tabular-nums text-muted">{formatCompact(language.loc)}</span>
          </li>
        ))}
      </ul>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}

interface UserStatsViewProps {
  stats: UserStats;
  onAliasesChanged: () => void;
}

export function UserStatsView({ stats, onAliasesChanged }: UserStatsViewProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Commits" value={formatCompact(stats.totalCommits)} hint={`${stats.reposCounted} repos`} />
        <StatTile label="Longest streak" value={`${stats.longestStreak} days`} />
        <StatTile label="Current streak" value={`${stats.currentStreak} days`} />
        <StatTile
          label="Time between commits"
          value={formatDuration(stats.shortestGapSecs)}
          hint={`longest ${formatDuration(stats.longestGapSecs)}`}
        />
      </div>
      {stats.missing.length > 0 && (
        <p className="rounded-md border border-border-subtle px-3 py-2 text-xs text-muted">
          Indexing {stats.missing.length} more {stats.missing.length === 1 ? 'repository' : 'repositories'} in the background.
        </p>
      )}
      <SectionCard title="Activity across all repos" aside={`${stats.totalCommits} commits`}>
        <Heatmap days={stats.days} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Weekday pattern</span>
            <DistributionBars labels={WEEKDAY_LABELS} values={stats.weekdays} ariaLabel="Your commits per weekday" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Time-of-day pattern</span>
            <DistributionBars labels={HOUR_LABELS} values={stats.hours} ariaLabel="Your commits per hour" showEvery={3} />
          </div>
        </div>
      </SectionCard>
      <div className="grid gap-3 lg:grid-cols-2">
        <SectionCard title="Top repos">
          {stats.topRepos.length === 0 ? (
            <p className="py-2 text-center text-sm text-faint">No commits matched your identity yet.</p>
          ) : (
            <RepoBars repos={stats.topRepos} />
          )}
        </SectionCard>
        <SectionCard title="Top languages" aside="by changed lines">
          {stats.topLanguages.length === 0 ? (
            <p className="py-2 text-center text-sm text-faint">No recognised languages yet.</p>
          ) : (
            <LanguageBars languages={stats.topLanguages} />
          )}
        </SectionCard>
      </div>
      <SectionCard title="Identity aliases">
        <AliasesEditor onChanged={onAliasesChanged} />
      </SectionCard>
    </div>
  );
}
