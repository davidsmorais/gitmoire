import { useMemo } from 'react';
import { Checkbox, cn } from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { reposMatchingGroup, UNGROUPED_TAB_GROUP } from '@/features/repository/repoGroups';
import { repoLabel } from './dates';
import { toggleScopePaths, useGlobalScope } from './globalScope';
import { useGlobalCandidates } from './useGlobalCandidates';

export function GlobalScopePicker({ disabled }: { disabled?: boolean }) {
  const { candidates, active, selected } = useGlobalCandidates();
  const setSelected = useGlobalScope((state) => state.setSelected);
  const groups = useSettings((state) => state.repositoryGroups);
  const assignments = useSettings((state) => state.repoGroupAssignments);
  const worktreeMainPaths = useUi((state) => state.worktreeMainPaths);
  const chips = useMemo(
    () =>
      [...groups.map((group) => ({ id: group.id, name: group.name })), { id: UNGROUPED_TAB_GROUP, name: 'Ungrouped' }]
        .map((group) => ({ ...group, paths: reposMatchingGroup(group.id, candidates, assignments, worktreeMainPaths) }))
        .filter((group) => group.paths.length > 0),
    [groups, assignments, worktreeMainPaths, candidates],
  );
  const activeSet = new Set(active);
  const toggle = (paths: readonly string[]) => setSelected(toggleScopePaths(candidates, selected, paths));
  return (
    <fieldset className="flex flex-col gap-2" aria-label="Repositories included" disabled={disabled}>
      <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">
        Repositories · {active.length} of {candidates.length}
      </legend>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-pressed={selected === null}
          onClick={() => setSelected(null)}
          className={cn('rounded-md border px-2 py-1 text-xs transition-colors', selected === null ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised')}
        >
          All repos
        </button>
        {chips.map((group) => {
          const on = group.paths.every((path) => activeSet.has(path));
          return (
            <button
              key={group.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(group.paths)}
              className={cn('rounded-md border px-2 py-1 text-xs transition-colors', on ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised')}
            >
              {group.name} · {group.paths.length}
            </button>
          );
        })}
      </div>
      <div className="grid max-h-32 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
        {candidates.map((path) => (
          <label key={path} className="flex min-w-0 cursor-pointer items-center gap-2 text-xs" title={path}>
            <Checkbox checked={activeSet.has(path)} onCheckedChange={() => toggle([path])} />
            <span className="truncate">{repoLabel(path)}</span>
          </label>
        ))}
        {candidates.length === 0 && <span className="text-xs text-muted">No repositories yet. Open one first.</span>}
      </div>
    </fieldset>
  );
}
