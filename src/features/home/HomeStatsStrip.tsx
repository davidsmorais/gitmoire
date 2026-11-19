import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  BarChart3,
  Clock,
  FolderGit2,
  GitCommitHorizontal,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react';
import { Button, cn } from '@darkmagicstudios/design-system';
import type { RepoCommitTotal } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { timeAgo } from '@/shared/utils';
import { logoFromMap, uniqueRepoPaths, useProjects } from './projectsStore';

interface StatCard {
  id: string;
  label: string;
  icon: LucideIcon;
  repo: string | null;
  value: string;
  empty: string;
  logo?: string;
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function HomeStatsStrip() {
  const navigate = useNavigate();
  const recents = useRepo((s) => s.recents);
  const discoveries = useProjects((s) => s.discoveries);
  const logos = useProjects((s) => s.logos);
  const [totals, setTotals] = useState<RepoCommitTotal[]>([]);

  const commitPaths = useMemo(
    () =>
      uniqueRepoPaths([
        ...recents.map((repo) => repo.path),
        ...discoveries.map((repo) => repo.path),
      ]),
    [recents, discoveries],
  );

  useEffect(() => {
    let cancelled = false;
    if (commitPaths.length === 0) {
      setTotals([]);
      return;
    }
    void ipc
      .statsCommitTotals(commitPaths)
      .then((list) => {
        if (!cancelled) setTotals(list);
      })
      .catch(() => {
        if (!cancelled) setTotals([]);
      });
    return () => {
      cancelled = true;
    };
  }, [commitPaths]);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const repo of recents) map.set(repo.path, repo.name);
    for (const repo of discoveries) {
      if (!map.has(repo.path)) map.set(repo.path, repo.name);
    }
    return map;
  }, [recents, discoveries]);

  const mostOpened = useMemo(
    () =>
      [...recents]
        .filter((repo) => (repo.openCount ?? 0) > 0)
        .sort((a, b) => (b.openCount ?? 0) - (a.openCount ?? 0))[0],
    [recents],
  );

  const mostTerminals = useMemo(
    () =>
      [...recents]
        .filter((repo) => (repo.terminalCount ?? 0) > 0)
        .sort((a, b) => (b.terminalCount ?? 0) - (a.terminalCount ?? 0))[0],
    [recents],
  );

  const mostCommits = useMemo(
    () =>
      [...totals]
        .filter((entry) => entry.commits > 0)
        .sort((a, b) => b.commits - a.commits)[0],
    [totals],
  );

  const latest = recents[0];

  if (recents.length === 0 && discoveries.length === 0) return null;

  const cards: StatCard[] = [
    {
      id: 'opened',
      label: 'Most opened',
      icon: FolderGit2,
      repo: mostOpened?.name ?? null,
      value: mostOpened ? `${mostOpened.openCount ?? 0} opens` : '',
      empty: 'Open a repository to start tracking',
      logo: mostOpened ? logoFromMap(logos, mostOpened.path) : undefined,
    },
    {
      id: 'terminals',
      label: 'Most terminal sessions',
      icon: SquareTerminal,
      repo: mostTerminals?.name ?? null,
      value: mostTerminals ? `${mostTerminals.terminalCount ?? 0} sessions` : '',
      empty: 'No terminals opened yet',
      logo: mostTerminals ? logoFromMap(logos, mostTerminals.path) : undefined,
    },
    {
      id: 'commits',
      label: 'Most commits',
      icon: GitCommitHorizontal,
      repo: mostCommits ? (names.get(mostCommits.path) ?? basename(mostCommits.path)) : null,
      value: mostCommits ? `${mostCommits.commits.toLocaleString()} commits` : '',
      empty: 'Index a repository in Stats',
      logo: mostCommits ? logoFromMap(logos, mostCommits.path) : undefined,
    },
    {
      id: 'recent',
      label: 'Most recent',
      icon: Clock,
      repo: latest?.name ?? null,
      value: latest ? timeAgo(latest.lastOpenedAt) : '',
      empty: 'Nothing opened yet',
      logo: latest ? logoFromMap(logos, latest.path) : undefined,
    },
  ];

  return (
    <section className="mb-8">
      <div className="mb-2 flex items-center gap-2">
        <BarChart3 className="size-4 text-muted" />
        <span className="text-sm font-medium">At a glance</span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto text-muted"
          onClick={() => navigate('/stats')}
        >
          View stats <ArrowUpRight className="size-3.5" />
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => navigate('/stats')}
              className={cn(
                'group flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-3 text-left shadow-soft transition-colors',
                'hover:border-primary/50 hover:bg-surface-raised',
              )}
            >
              <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{card.label}</span>
              </span>
              {card.repo ? (
                <>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-primary/10">
                      {card.logo ? (
                        <img src={card.logo} alt="" className="size-6 object-cover" />
                      ) : (
                        <Icon className="size-3.5 text-primary" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                      {card.repo}
                    </span>
                  </span>
                  <span className="truncate text-xs text-muted">{card.value}</span>
                </>
              ) : (
                <span className="py-1 text-xs text-faint">{card.empty}</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
