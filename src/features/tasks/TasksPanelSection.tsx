import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, GitBranchPlus, RefreshCw, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Logo,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@darkmagicstudios/design-system';
import { listTaskProviders, taskProviderErrorMessage, type Task, type TaskListQuery } from '@darkmagicstudios/core';
import { openExternal } from '@/core/ipc';
import { cn } from '@darkmagicstudios/design-system';
import { failToast } from '@/shared/copy';
import { createBranchFromTask } from './branchActions';
import { providerStatusMessage, useTasks } from './store';

type StatusFilter = TaskListQuery['status'];

export function TasksPanelSection({
  repoPath,
  linearProjectId,
  onOpenSettings,
  searchQuery,
}: {
  repoPath: string | null;
  linearProjectId: string | null;
  onOpenSettings: () => void;
  searchQuery: string;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [localSearch, setLocalSearch] = useState('');
  const [branchBusy, setBranchBusy] = useState(false);
  const selected = useTasks((s) => s.selected);
  const loading = useTasks((s) => s.loading);
  const load = useTasks((s) => s.load);
  const select = useTasks((s) => s.select);

  const combinedSearch = (localSearch.trim() || searchQuery.trim()).trim();
  const query = useMemo<TaskListQuery>(
    () => ({ status: statusFilter, search: combinedSearch || undefined, projectId: linearProjectId }),
    [statusFilter, combinedSearch, linearProjectId],
  );

  useEffect(() => {
    void load(repoPath, linearProjectId, query);
  }, [repoPath, linearProjectId, query, load]);

  const results = useTasks((s) => s.resultsFor(repoPath, query));
  const providers = useMemo(() => listTaskProviders(), []);
  const providerLabel = useMemo(() => {
    const map = new Map(providers.map((provider) => [provider.meta.id, provider.meta.label]));
    return (id: string) => map.get(id) ?? id;
  }, [providers]);

  const grouped = useMemo(() => {
    const rows: Array<{ provider: string; group: string; tasks: Task[] }> = [];
    for (const result of results) {
      const byGroup = new Map<string, Task[]>();
      for (const task of result.tasks) {
        const group = task.group ?? '';
        const bucket = byGroup.get(group) ?? [];
        bucket.push(task);
        byGroup.set(group, bucket);
      }
      for (const [group, tasks] of byGroup) {
        rows.push({ provider: result.provider, group, tasks });
      }
    }
    return rows;
  }, [results]);

  const handleCreateBranch = async (task: Task) => {
    if (branchBusy) return;
    setBranchBusy(true);
    try {
      const outcome = await createBranchFromTask(task);
      await useTasks.getState().load(repoPath, linearProjectId, query, true);
      return outcome;
    } catch (error) {
      failToast('Create branch', error);
    } finally {
      setBranchBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 px-2 pl-7">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <Input
              value={localSearch}
              onChange={(event) => setLocalSearch(event.target.value)}
              placeholder="Filter tasks"
              className="h-8 pl-8"
              aria-label="Filter tasks"
            />
          </div>
          <Select value={statusFilter ?? 'all'} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
            <SelectTrigger className="h-8 w-[7.5rem]" aria-label="Task status filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="done">Done</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh tasks"
            onClick={() => void load(repoPath, linearProjectId, query, true)}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>
      {results.map((result) => {
        const message = providerStatusMessage(result);
        if (message && result.tasks.length === 0) {
          const tone =
            result.error?.code === 'auth'
              ? 'text-muted'
              : result.error?.code === 'rate_limit' || result.error?.code === 'offline'
                ? 'text-muted'
                : result.connect.kind === 'disconnected'
                  ? 'text-muted'
                  : 'text-faint';
          return (
            <div key={result.provider} className="px-2 py-1 pl-7 text-xs [overflow-wrap:anywhere]">
              <div className="font-semibold text-faint">{providerLabel(result.provider)}</div>
              {result.connect.kind === 'disconnected' && result.provider === 'linear' ? (
                <button type="button" className={cn('text-left hover:bg-surface-raised', tone)} onClick={onOpenSettings}>
                  {message}
                </button>
              ) : (
                <p className={tone} title={result.error?.message ?? message}>
                  {result.error?.code ? taskProviderErrorMessage(result.error.code) : message}
                </p>
              )}
            </div>
          );
        }
        return null;
      })}
      {loading && grouped.length === 0 && (
        <div className="flex items-center gap-2 px-2 py-1 pl-7 text-xs text-faint">
          <Logo size={14} animated="loop" className="logo-draw-loop shrink-0" />
          Loading tasks…
        </div>
      )}
      {!loading && grouped.length === 0 && results.every((entry) => entry.tasks.length === 0) && (
        <div className="px-2 py-1 pl-7 text-xs text-faint">No tasks match this filter</div>
      )}
      {grouped.map(({ provider, group, tasks }) => (
        <div key={`${provider}\0${group}`}>
          <div className="px-2 pb-0.5 pl-7 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">
            {providerLabel(provider)}
            {group ? ` · ${group}` : ''}
          </div>
          {tasks.map((task) => {
            const active = selected?.provider === task.provider && selected.id === task.id;
            return (
              <button
                key={`${task.provider}:${task.id}`}
                type="button"
                className={cn(
                  'group flex w-full items-center gap-2 rounded-md px-2 py-1 pl-7 text-left text-sm hover:bg-surface-raised',
                  active && 'bg-primary/10',
                )}
                onClick={() => select(active ? null : task)}
              >
                <span className="min-w-0 flex-1 truncate">
                  {task.key ? <span className="font-mono text-faint">{task.key} </span> : null}
                  {task.title}
                </span>
                {task.status === 'done' ? <Badge tone="neutral">Done</Badge> : null}
              </button>
            );
          })}
        </div>
      ))}
      {selected ? (
        <div className="mx-2 mb-2 mt-1 rounded-md border border-border bg-surface-raised p-3 text-xs">
          <div className="mb-2 text-sm font-medium text-foreground">{selected.title}</div>
          <div className="flex flex-wrap items-center gap-2 text-muted">
            <span>{providerLabel(selected.provider)}</span>
            {selected.group ? <span>· {selected.group}</span> : null}
            {selected.key ? <span className="font-mono">{selected.key}</span> : null}
          </div>
          {selected.description ? (
            <p className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">
              {selected.description}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={branchBusy} onClick={() => void handleCreateBranch(selected)}>
              <GitBranchPlus className="size-3.5" />
              Create branch
            </Button>
            {selected.url ? (
              <Button size="sm" variant="secondary" onClick={() => void openExternal(selected.url!)}>
                <ExternalLink className="size-3.5" />
                Open source
              </Button>
            ) : null}
            {selected.status === 'done' ? (
              <span className="inline-flex items-center gap-1 text-muted">
                <Check className="size-3.5" />
                Done
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}