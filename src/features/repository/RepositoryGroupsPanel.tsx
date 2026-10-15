import { useMemo, useState } from 'react';
import { FolderGit2, Layers, Plus, Trash2 } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  cn,
} from '@darkmagicstudios/design-system';
import type { RecentRepository } from '@darkmagicstudios/core';
import { useProjects } from '@/features/home/projectsStore';
import { useRepo } from '@/features/repository/store';
import {
  REPO_GROUP_COLOR_IDS,
  groupColorStyle,
  reposMatchingGroup,
  type RepoGroupColorId,
} from '@/features/repository/repoGroups';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { logoFromMap } from '@/features/home/projectsStore';

export function RepositoryGroupsPanel({
  onOpenRepo,
  missing,
}: {
  onOpenRepo: (path: string) => void;
  missing: Set<string>;
}) {
  const groups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const addGroup = useSettings((s) => s.addRepositoryGroup);
  const removeGroup = useSettings((s) => s.removeRepositoryGroup);
  const recents = useRepo((s) => s.recents);
  const discoveries = useProjects((s) => s.discoveries);
  const logos = useProjects((s) => s.logos);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const [showCreate, setShowCreate] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState<RepoGroupColorId>('0');

  const allPaths = useMemo(() => {
    const set = new Set<string>();
    for (const repo of recents) set.add(repo.path);
    for (const repo of discoveries) set.add(repo.path);
    return Array.from(set);
  }, [recents, discoveries]);

  const recentByPath = useMemo(() => {
    const map = new Map<string, RecentRepository>();
    for (const repo of recents) map.set(repo.path, repo);
    for (const repo of discoveries) {
      if (!map.has(repo.path)) {
        map.set(repo.path, {
          path: repo.path,
          name: repo.name,
          lastOpenedAt: 0,
        });
      }
    }
    return map;
  }, [recents, discoveries]);

  if (groups.length === 0 && !showCreate) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle bg-surface/50 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Layers className="size-4 text-muted" />
          <span className="text-sm text-muted">Organize repositories into coloured groups.</span>
          <Button
            variant="secondary"
            size="sm"
            className="ml-auto"
            onClick={() => setShowCreate(true)}
          >
            <Plus className="size-3.5" /> New group
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface shadow-soft">
      <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-3">
        <Layers className="size-4 text-muted" />
        <span className="text-sm font-medium">Repository groups</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Group name"
            className="h-7 w-36 text-xs"
            aria-label="New group name"
          />
          <div className="flex items-center gap-1">
            {REPO_GROUP_COLOR_IDS.map((colorId) => (
              <button
                key={colorId}
                type="button"
                aria-label={`Colour ${colorId}`}
                className={cn(
                  'size-5 rounded-full ring-2 ring-offset-1 ring-offset-surface',
                  draftColor === colorId ? 'ring-primary' : 'ring-transparent',
                )}
                style={groupColorStyle(colorId)}
                onClick={() => setDraftColor(colorId)}
              />
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!draftName.trim()}
            onClick={() => {
              addGroup(draftName.trim(), draftColor);
              setDraftName('');
              setShowCreate(false);
            }}
          >
            <Plus className="size-3.5" /> Add
          </Button>
        </div>
      </div>
      <div className="max-h-64 space-y-3 overflow-y-auto p-3">
        {groups.map((group) => {
          const paths = reposMatchingGroup(
            group.id,
            allPaths,
            assignments,
            worktreeMainPaths,
          );
          return (
            <div key={group.id} className="rounded-md border border-border-subtle bg-surface-raised/30">
              <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
                <span className="size-2.5 shrink-0 rounded-full" style={groupColorStyle(group.colorId)} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{group.name}</span>
                <span className="text-xs text-faint">{paths.length}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${group.name} actions`}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem destructive onClick={() => removeGroup(group.id)}>
                      <Trash2 /> Remove group
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {paths.length === 0 ? (
                <p className="px-3 py-2 text-xs text-faint">Assign repositories from the row menu.</p>
              ) : (
                paths.map((path) => {
                  const repo = recentByPath.get(path);
                  const gone = missing.has(path);
                  const logo = logoFromMap(logos, path);
                  return (
                    <button
                      key={path}
                      type="button"
                      disabled={gone}
                      onClick={() => onOpenRepo(path)}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-raised/60',
                        gone && 'cursor-default opacity-60',
                      )}
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-primary/10">
                        {logo ? (
                          <img src={logo} alt="" className="size-7 object-cover" />
                        ) : (
                          <FolderGit2 className="size-3.5 text-primary" />
                        )}
                      </span>
                      <span className="min-w-0 truncate">{repo?.name ?? path.split(/[\\/]/).pop()}</span>
                    </button>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
