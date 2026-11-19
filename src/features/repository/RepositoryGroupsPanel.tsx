import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FolderGit2, FolderOpen, Layers, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Input,
  cn,
} from '@darkmagicstudios/design-system';
import type { RecentRepository } from '@darkmagicstudios/core';
import { useRepo } from '@/features/repository/store';
import {
  REPO_GROUP_COLOR_IDS,
  assignRepoToGroup,
  groupColorStyle,
  openAllReposInGroup,
  reposMatchingGroup,
  type RepoGroupColorId,
} from '@/features/repository/repoGroups';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import {
  logoFromMap,
  normalizeRepoPath,
  uniqueRepoPaths,
  useProjects,
} from '@/features/home/projectsStore';
import { HOME_REPO_DND_TYPE, HomeRepoMenuItems } from './HomeRepoMenu';

interface GroupRepoMenu {
  path: string;
  name: string;
  x: number;
  y: number;
}

export function RepositoryGroupsPanel({
  onOpenRepo,
  onSetLogo,
  missing,
}: {
  onOpenRepo: (path: string) => void;
  onSetLogo: (repo: { path: string; name: string }) => void;
  missing: Set<string>;
}) {
  const navigate = useNavigate();
  const groups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const addGroup = useSettings((s) => s.addRepositoryGroup);
  const removeGroup = useSettings((s) => s.removeRepositoryGroup);
  const updateGroup = useSettings((s) => s.updateRepositoryGroup);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const commitRename = () => {
    if (renamingId && renameDraft.trim()) updateGroup(renamingId, { name: renameDraft });
    setRenamingId(null);
  };
  const recents = useRepo((s) => s.recents);
  const discoveries = useProjects((s) => s.discoveries);
  const logos = useProjects((s) => s.logos);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const [showCreate, setShowCreate] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState<RepoGroupColorId>('0');
  const [menu, setMenu] = useState<GroupRepoMenu | null>(null);
  const [dropGroup, setDropGroup] = useState<string | null>(null);

  const allPaths = useMemo(() => {
    return uniqueRepoPaths([
      ...recents.map((repo) => repo.path),
      ...discoveries.map((repo) => repo.path),
    ]);
  }, [recents, discoveries]);

  const recentByPath = useMemo(() => {
    const map = new Map<string, RecentRepository>();
    for (const repo of recents) map.set(normalizeRepoPath(repo.path), repo);
    for (const repo of discoveries) {
      const key = normalizeRepoPath(repo.path);
      if (!map.has(key)) {
        map.set(key, {
          path: repo.path,
          name: repo.name,
          lastOpenedAt: 0,
        });
      }
    }
    return map;
  }, [recents, discoveries]);

  const missingKeys = useMemo(
    () => new Set(Array.from(missing, normalizeRepoPath)),
    [missing],
  );

  const openMenuAt = (x: number, y: number, entry: Omit<GroupRepoMenu, 'x' | 'y'>) =>
    setMenu({ ...entry, x, y });

  const openAll = async (groupId: string, paths: string[]) => {
    if (paths.length === 0) return;
    await openAllReposInGroup(groupId);
    navigate('/repo');
  };

  const dropRepoToGroup = (groupId: string, path: string) => {
    if (!path) return;
    assignRepoToGroup(path, groupId);
    toast.success('Added to group');
  };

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
          const accepting = dropGroup === group.id;
          return (
            <div
              key={group.id}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(HOME_REPO_DND_TYPE)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDropGroup(group.id);
              }}
              onDragLeave={() => setDropGroup((current) => (current === group.id ? null : current))}
              onDrop={(e) => {
                e.preventDefault();
                setDropGroup(null);
                dropRepoToGroup(group.id, e.dataTransfer.getData(HOME_REPO_DND_TYPE));
              }}
              className={cn(
                'rounded-md border border-border-subtle bg-surface-raised/30 transition-colors',
                accepting && 'border-primary ring-1 ring-inset ring-primary/50',
              )}
            >
              <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
                <span className="size-2.5 shrink-0 rounded-full" style={groupColorStyle(group.colorId)} />
                {renamingId === group.id ? (
                  <Input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    aria-label={`Rename ${group.name}`}
                    className="h-7 min-w-0 flex-1 text-sm"
                  />
                ) : (
                  <span
                    className="min-w-0 flex-1 truncate text-sm font-medium"
                    onDoubleClick={() => {
                      setRenameDraft(group.name);
                      setRenamingId(group.id);
                    }}
                    title="Double-click to rename"
                  >
                    {group.name}
                  </span>
                )}
                <span className="text-xs text-faint">{paths.length}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${group.name} actions`}>
                      <MoreHorizontal className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={paths.length === 0}
                      onClick={() => void openAll(group.id, paths)}
                    >
                      <FolderOpen /> Open all in group
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameDraft(group.name);
                        setRenamingId(group.id);
                      }}
                    >
                      <Pencil /> Rename group
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <span
                          className="size-3.5 shrink-0 rounded-full"
                          style={groupColorStyle(group.colorId)}
                        />{' '}
                        Group colour
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {REPO_GROUP_COLOR_IDS.map((colorId) => (
                          <DropdownMenuItem
                            key={colorId}
                            onClick={() => updateGroup(group.id, { colorId })}
                          >
                            <span
                              className="size-4 shrink-0 rounded-full"
                              style={groupColorStyle(colorId)}
                            />
                            <span className="min-w-0 truncate">Colour {colorId}</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive onClick={() => removeGroup(group.id)}>
                      <Trash2 /> Remove group
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {paths.length === 0 ? (
                <p className="px-3 py-2 text-xs text-faint">
                  Drag repositories here, or assign them from the row menu.
                </p>
              ) : (
                paths.map((path) => {
                  const key = normalizeRepoPath(path);
                  const repo = recentByPath.get(key);
                  const name = repo?.name ?? path.split(/[\\/]/).pop() ?? path;
                  const gone = missingKeys.has(key);
                  const logo = logoFromMap(logos, path);
                  return (
                    <div
                      key={path}
                      role="button"
                      tabIndex={0}
                      aria-disabled={gone || undefined}
                      draggable={!gone}
                      onDragStart={(e) => {
                        if (gone) return;
                        e.dataTransfer.setData(HOME_REPO_DND_TYPE, path);
                        e.dataTransfer.setData('text/plain', path);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => {
                        if (!gone) onOpenRepo(path);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !gone) onOpenRepo(path);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openMenuAt(e.clientX, e.clientY, { path, name });
                      }}
                      className={cn(
                        'group flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-raised/60',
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
                      <span className="min-w-0 flex-1 truncate">{name}</span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={`${name} actions`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          openMenuAt(rect.left, rect.bottom + 4, { path, name });
                        }}
                      >
                        <MoreHorizontal className="size-3.5" />
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>

      {menu && (
        <DropdownMenu open onOpenChange={(o) => !o && setMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: menu.x, top: menu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <HomeRepoMenuItems
              repoPath={menu.path}
              repoName={menu.name}
              missing={missingKeys.has(normalizeRepoPath(menu.path))}
              onOpen={onOpenRepo}
              onSetLogo={onSetLogo}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
