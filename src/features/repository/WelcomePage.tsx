import { TAGLINE, BUSY, EMPTY } from '@/shared/copy';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  Copy,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranchPlus,
  ImagePlus,
  MoreHorizontal,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Input,
  Logo,
  Spinner,
  TemplePattern,
  Wordmark,
  cn,
} from '@darkmagicstudios/design-system';
import type { DiscoveredRepo, ProjectDirectory, RecentRepository } from '@darkmagicstudios/core';
import { appVersion, ipc, pickDirectory } from '@/core/ipc';
import { WindowControls } from '@/components/WindowControls';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';
import { CloneDialog } from './CloneDialog';
import { lazyDialog } from '@/components/LazyDialog';
import { SettingEmpty } from '@/features/settings/SettingCard';
import { LogoPickerDialog } from '@/features/home/LogoPickerDialog';
import { groupDiscoveries, logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { isMac, timeAgo } from '@/shared/utils';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { RepoGroupAssignSubmenu, RepoJumpShortcutSubmenu } from '@/components/RepoGroupMenus';
import { RepositoryGroupsPanel } from '@/features/repository/RepositoryGroupsPanel';

const SettingsDialog = lazyDialog(
  () => import('@/features/settings/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
  () => useUi((s) => s.dialog === 'settings'),
);

function shortenHome(path: string): string {
  return path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Z]:\\Users\\[^\\]+)(?=[/\\]|$)/, '~');
}

type MenuEntry =
  | { kind: 'recent'; repo: RecentRepository }
  | { kind: 'discovered'; repo: DiscoveredRepo }
  | { kind: 'directory'; directory: ProjectDirectory };

type HomeMenu = MenuEntry & { x: number; y: number };

export function WelcomePage() {
  const navigate = useNavigate();
  const { recents, open, opening, loadRecents } = useRepo();
  const openDialog = useUi((s) => s.openDialog);
  const worktreeTabs = useUi((s) => s.worktreeTabs);
  const directories = useProjects((s) => s.directories);
  const logos = useProjects((s) => s.logos);
  const discoveries = useProjects((s) => s.discoveries);
  const loadingProjects = useProjects((s) => s.loading);
  const scanning = useProjects((s) => s.scanning);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<HomeMenu | null>(null);
  const [logoRepo, setLogoRepo] = useState<{ path: string; name: string } | null>(null);
  const [version, setVersion] = useState('');

  useEffect(() => {
    void appVersion()
      .then(setVersion)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void useProjects
      .getState()
      .load()
      .then(() => useProjects.getState().scan());
  }, []);

  const backToRepo = useMemo<Shortcut[]>(
    () => [
      {
        id: 'home.back',
        allowInInput: true,
        handler: () => {
          if (useRepo.getState().repo) navigate('/repo');
        },
      },
    ],
    [navigate],
  );
  useShortcuts(backToRepo);

  useEffect(() => {
    const paths = Array.from(
      new Set([
        ...recents.map((repo) => repo.path),
        ...directories.map((directory) => directory.path),
        ...discoveries.map((repo) => repo.path),
      ]),
    );
    if (paths.length === 0) {
      setMissing(new Set());
      return;
    }
    let cancelled = false;
    void ipc
      .pathsExist(paths)
      .then((flags) => {
        if (cancelled) return;
        setMissing(new Set(paths.filter((_, index) => !flags[index])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [recents, directories, discoveries]);

  const groups = useMemo(
    () => groupDiscoveries(directories, discoveries),
    [directories, discoveries],
  );

  const filteredRecents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recents;
    return recents.filter(
      (repo) => repo.name.toLowerCase().includes(q) || repo.path.toLowerCase().includes(q),
    );
  }, [recents, query]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.flatMap((group) => {
      const directoryMatch =
        group.directory.name.toLowerCase().includes(q) ||
        group.directory.path.toLowerCase().includes(q);
      const repos = directoryMatch
        ? group.repos
        : group.repos.filter(
            (repo) => repo.name.toLowerCase().includes(q) || repo.path.toLowerCase().includes(q),
          );
      return repos.length > 0 || directoryMatch ? [{ ...group, repos }] : [];
    });
  }, [groups, query]);

  const navPaths = useMemo(
    () =>
      Array.from(
        new Set([
          ...filteredRecents.map((repo) => repo.path),
          ...filteredGroups.flatMap((group) => group.repos.map((repo) => repo.path)),
        ]),
      ),
    [filteredRecents, filteredGroups],
  );

  const recentPaths = useMemo(
    () => new Set(filteredRecents.map((repo) => repo.path)),
    [filteredRecents],
  );

  const navIndex = useMemo(() => {
    const map = new Map<string, number>();
    navPaths.forEach((path, index) => map.set(path, index));
    return map;
  }, [navPaths]);

  const activePath = navPaths[activeIndex];

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const openRepository = async (path: string) => {
    if (useRepo.getState().opening !== null) return;
    if (missing.has(path)) {
      toast.error('This folder no longer exists. Remove it or open it from its new location.');
      return;
    }
    try {
      await open(path);
      navigate('/repo');
    } catch (error) {
      toast.error(`Could not open repository: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const browse = async () => {
    const dir = await pickDirectory('Open a Git repository');
    if (dir) await openRepository(dir);
  };

  const removeRecent = async (path: string) => {
    await ipc.removeRecent(path);
    await loadRecents();
  };

  const addProjectDirectory = async () => {
    const dir = await pickDirectory('Add a project directory');
    if (!dir) return;
    try {
      await useProjects.getState().addDirectory(dir);
      toast.success('Project directory added');
    } catch (error) {
      toast.error(`Could not add directory: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const removeProjectDirectory = async (directory: ProjectDirectory) => {
    try {
      await useProjects.getState().removeDirectory(directory.id);
      toast.success('Project directory removed');
    } catch (error) {
      toast.error(`Could not remove directory: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const clearLogo = async (repoPath: string) => {
    try {
      await useProjects.getState().clearLogo(repoPath);
      toast.success('Logo cleared');
    } catch (error) {
      toast.error(`Could not clear logo: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const copyPath = (path: string) => {
    void navigator.clipboard.writeText(path);
    toast.success('Path copied');
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(navPaths.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      const target = navPaths[activeIndex];
      if (target) void openRepository(target);
    }
  };

  const openMenuAt = (x: number, y: number, entry: MenuEntry) => setMenu({ ...entry, x, y });

  return (
    <motion.div
      className="relative flex h-full justify-center overflow-y-auto p-8"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <TemplePattern className="[mask-image:radial-gradient(ellipse_at_center,transparent_30%,black_75%)]" />
      {isMac && <WindowControls className="absolute left-4 top-3 z-10" />}
      <div className="relative m-auto w-full max-w-3xl">
        <div data-tauri-drag-region className="mb-10 flex items-center gap-4">
          <div className="text-foreground">
            <Logo size={56} />
          </div>
          <div>
            <Wordmark size={24} />
            <p className="text-sm text-muted">{TAGLINE}</p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Hint label="Settings">
              <Button variant="ghost" size="icon" onClick={() => openDialog('settings')} aria-label="Settings">
                <Settings />
              </Button>
            </Hint>
            {!isMac && <WindowControls />}
          </div>
        </div>

        <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            onClick={browse}
            className="group flex items-center gap-4 rounded-lg border border-border bg-surface p-4 text-left shadow-soft transition-colors hover:border-primary/50 hover:bg-surface-raised"
          >
            <span className="rounded-lg bg-primary/15 p-2.5 text-primary">
              <FolderOpen className="size-5" />
            </span>
            <span>
              <span className="block font-medium">Open repository…</span>
              <span className="block text-xs text-muted">Browse for a local folder</span>
            </span>
          </button>
          <button
            onClick={() => openDialog('clone')}
            className="group flex items-center gap-4 rounded-lg border border-border bg-surface p-4 text-left shadow-soft transition-colors hover:border-primary/50 hover:bg-surface-raised"
          >
            <span className="rounded-lg bg-info/15 p-2.5 text-info">
              <GitBranchPlus className="size-5" />
            </span>
            <span>
              <span className="block font-medium">Clone repository…</span>
              <span className="block text-xs text-muted">From a remote URL</span>
            </span>
          </button>
        </div>

        <div className="mb-4">
          <RepositoryGroupsPanel onOpenRepo={(path) => void openRepository(path)} missing={missing} />
        </div>

        <div className="mb-4 rounded-lg border border-border bg-surface shadow-soft">
          <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
            <FolderTree className="size-4 text-muted" />
            <span className="text-sm font-medium">Projects</span>
            {discoveries.length > 0 && <span className="text-xs text-faint">{discoveries.length}</span>}
            {scanning && <Spinner className="size-3.5 text-primary" />}
            <div className="ml-auto flex items-center gap-1">
              <Hint label="Rescan directories">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Rescan directories"
                  onClick={() => void useProjects.getState().scan()}
                >
                  <RefreshCw className="size-3.5" />
                </Button>
              </Hint>
              <Button variant="secondary" size="sm" onClick={() => void addProjectDirectory()}>
                <FolderPlus className="size-3.5" /> Add project directory…
              </Button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto p-2">
            {loadingProjects && directories.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-3 py-8 text-sm text-faint">
                <Spinner className="size-3.5 text-primary" /> {BUSY.projects}
              </p>
            ) : directories.length === 0 ? (
              <SettingEmpty
                icon={<FolderTree className="size-4" />}
                title="No project directories"
                description="Add a folder that holds your repositories. gitmoire scans it and lists every .git repository it finds."
                action={
                  <Button variant="secondary" size="sm" onClick={() => void addProjectDirectory()}>
                    <FolderPlus className="size-3.5" /> Add directory…
                  </Button>
                }
              />
            ) : filteredGroups.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-faint">
                No projects match “{query.trim()}”.
              </p>
            ) : (
              filteredGroups.map((group) => {
                const directoryGone = missing.has(group.directory.path);
                return (
                  <div key={group.directory.id} className="mb-1 last:mb-0">
                    <div
                      className="group flex items-center gap-2 rounded-md px-2.5 py-1.5"
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openMenuAt(e.clientX, e.clientY, {
                          kind: 'directory',
                          directory: group.directory,
                        });
                      }}
                    >
                      <FolderOpen
                        className={cn(
                          'size-3.5 shrink-0',
                          directoryGone ? 'text-danger' : 'text-faint',
                        )}
                      />
                      <span
                        className="min-w-0 flex-1 truncate text-xs font-medium text-muted"
                        title={group.directory.path}
                      >
                        {group.directory.name}
                      </span>
                      {directoryGone && (
                        <span className="flex shrink-0 items-center gap-1 text-[11px] text-danger">
                          <AlertTriangle className="size-3" /> folder missing
                        </span>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={`${group.directory.name} actions`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          openMenuAt(rect.left, rect.bottom + 4, {
                            kind: 'directory',
                            directory: group.directory,
                          });
                        }}
                      >
                        <MoreHorizontal className="size-3.5" />
                      </Button>
                    </div>
                    {group.repos.length === 0 ? (
                      <p className="px-2.5 pb-1.5 pl-8 text-[11px] text-faint">
                        {scanning ? BUSY.scanning : 'No repositories found'}
                      </p>
                    ) : (
                      group.repos.map((repo) => {
                        const gone = missing.has(repo.path);
                        const logo = logoFromMap(logos, repo.path);
                        const index = navIndex.get(repo.path);
                        const active =
                          activePath !== undefined &&
                          activePath === repo.path &&
                          !recentPaths.has(repo.path);
                        return (
                          <div
                            key={repo.path}
                            role="button"
                            tabIndex={0}
                            aria-current={active || undefined}
                            className={cn(
                              'group ml-4 flex items-center gap-3 rounded-md px-2.5 py-2 transition-colors',
                              gone ? 'cursor-default' : 'cursor-pointer hover:bg-surface-raised',
                              active && 'bg-surface-raised ring-1 ring-inset ring-primary/40',
                            )}
                            onMouseEnter={() => {
                              if (index !== undefined) setActiveIndex(index);
                            }}
                            onClick={() => void openRepository(repo.path)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void openRepository(repo.path);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              openMenuAt(e.clientX, e.clientY, { kind: 'discovered', repo });
                            }}
                          >
                            <span
                              className={cn(
                                'flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md',
                                gone ? 'bg-surface-raised text-faint' : 'bg-primary/10 text-primary',
                              )}
                            >
                              {logo ? (
                                <img src={logo} alt="" className="size-8 object-cover" />
                              ) : (
                                <FolderGit2 className="size-4" />
                              )}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col leading-tight">
                              <span className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'truncate text-sm font-medium',
                                    gone ? 'text-muted' : 'text-foreground',
                                  )}
                                >
                                  {repo.name}
                                </span>
                                {gone && (
                                  <span className="flex shrink-0 items-center gap-1 text-[11px] text-danger">
                                    <AlertTriangle className="size-3" /> folder missing
                                  </span>
                                )}
                              </span>
                              <span
                                className="truncate font-mono text-[11px] text-faint"
                                title={repo.path}
                              >
                                {shortenHome(repo.path)}
                              </span>
                            </span>
                            {opening === repo.path && (
                              <Spinner className="size-3.5 shrink-0 text-primary" />
                            )}
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                              aria-label={`${repo.name} actions`}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openMenuAt(rect.left, rect.bottom + 4, { kind: 'discovered', repo });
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
              })
            )}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface shadow-soft">
          <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
            <Clock className="size-4 text-muted" />
            <span className="text-sm font-medium">Recent repositories</span>
            {recents.length > 0 && <span className="text-xs text-faint">{recents.length}</span>}
            {(recents.length > 0 || discoveries.length > 0) && (
              <div className="relative ml-auto w-56">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                <Input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder="Search, ↑↓ to choose, ⏎ to open"
                  aria-label="Search recent repositories"
                  className="h-7 pl-8 text-xs"
                />
              </div>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto p-2">
            {recents.length === 0 ? (
              <SettingEmpty
                icon={<FolderGit2 className="size-4" />}
                title={EMPTY.repositories}
                description="Open a folder that already has a .git directory, or clone one from a URL. Everything you open shows up here."
                action={
                  <span className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={browse}>
                      <FolderOpen className="size-3.5" /> Open…
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => openDialog('clone')}>
                      <GitBranchPlus className="size-3.5" /> Clone…
                    </Button>
                  </span>
                }
              />
            ) : filteredRecents.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-faint">
                No repositories match “{query.trim()}”.
              </p>
            ) : (
              filteredRecents.map((repo) => {
                const gone = missing.has(repo.path);
                const isWorktree = worktreeTabs.includes(repo.path);
                const index = navIndex.get(repo.path);
                const active = activePath !== undefined && activePath === repo.path;
                return (
                  <div
                    key={repo.path}
                    role="button"
                    tabIndex={0}
                    aria-current={active || undefined}
                    className={cn(
                      'group flex items-center gap-3 rounded-md px-2.5 py-2 transition-colors',
                      gone ? 'cursor-default' : 'cursor-pointer hover:bg-surface-raised',
                      active && 'bg-surface-raised ring-1 ring-inset ring-primary/40',
                    )}
                    onMouseEnter={() => {
                      if (index !== undefined) setActiveIndex(index);
                    }}
                    onClick={() => void openRepository(repo.path)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void openRepository(repo.path);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenuAt(e.clientX, e.clientY, { kind: 'recent', repo });
                    }}
                  >
                    <span
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-md',
                        gone ? 'bg-surface-raised text-faint' : 'bg-primary/10 text-primary',
                      )}
                    >
                      {isWorktree ? <FolderTree className="size-4" /> : <FolderGit2 className="size-4" />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="flex items-center gap-2">
                        <span className={cn('truncate text-sm font-medium', gone ? 'text-muted' : 'text-foreground')}>
                          {repo.name}
                        </span>
                        {gone && (
                          <span className="flex shrink-0 items-center gap-1 text-[11px] text-danger">
                            <AlertTriangle className="size-3" /> folder missing
                          </span>
                        )}
                      </span>
                      <span className="truncate font-mono text-[11px] text-faint" title={repo.path}>
                        {shortenHome(repo.path)}
                      </span>
                    </span>
                    {opening === repo.path ? (
                      <Spinner className="size-3.5 shrink-0 text-primary" />
                    ) : (
                      <span className="shrink-0 text-xs text-faint">{timeAgo(repo.lastOpenedAt)}</span>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`${repo.name} actions`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        openMenuAt(rect.left, rect.bottom + 4, { kind: 'recent', repo });
                      }}
                    >
                      <MoreHorizontal className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <p className="mt-6 flex items-center justify-center gap-2 text-[11px] text-faint">
          <span>{version ? `gitmoire v${version}` : 'gitmoire'}</span>
          <span aria-hidden>·</span>
          <button
            type="button"
            className="hover:text-foreground hover:underline"
            onClick={() =>
              void import('@/features/updater/check').then(({ checkForUpdates }) =>
                checkForUpdates({ silent: false }),
              )
            }
          >
            Check for updates
          </button>
        </p>
      </div>

      {menu && (
        <DropdownMenu open onOpenChange={(o) => !o && setMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: menu.x, top: menu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            {menu.kind === 'recent' && (
              <>
                <DropdownMenuLabel className="max-w-72 truncate font-mono">
                  {shortenHome(menu.repo.path)}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={missing.has(menu.repo.path)}
                  onClick={() => void openRepository(menu.repo.path)}
                >
                  <FolderGit2 /> <ShortcutLabel text="Open" shortcutKey="o" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={missing.has(menu.repo.path)}
                  onClick={() => void ipc.revealPath(menu.repo.path)}
                >
                  <FolderOpen />{' '}
                  {isMac ? (
                    <ShortcutLabel text="Reveal in Finder" shortcutKey="v" />
                  ) : (
                    <ShortcutLabel text="Show in file manager" shortcutKey="w" />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => copyPath(menu.repo.path)}>
                  <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
                </DropdownMenuItem>
                <RepoGroupAssignSubmenu repoPath={menu.repo.path} />
                <RepoJumpShortcutSubmenu repoPath={menu.repo.path} />
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onClick={() => void removeRecent(menu.repo.path)}>
                  {missing.has(menu.repo.path) ? <Trash2 /> : <X />}{' '}
                  <ShortcutLabel text="Remove from recents" shortcutKey="r" />
                </DropdownMenuItem>
              </>
            )}
            {menu.kind === 'discovered' && (
              <>
                <DropdownMenuLabel className="max-w-72 truncate font-mono">
                  {shortenHome(menu.repo.path)}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={missing.has(menu.repo.path)}
                  onClick={() => void openRepository(menu.repo.path)}
                >
                  <FolderGit2 /> <ShortcutLabel text="Open" shortcutKey="o" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={missing.has(menu.repo.path)}
                  onClick={() => void ipc.revealPath(menu.repo.path)}
                >
                  <FolderOpen />{' '}
                  {isMac ? (
                    <ShortcutLabel text="Reveal in Finder" shortcutKey="v" />
                  ) : (
                    <ShortcutLabel text="Show in file manager" shortcutKey="w" />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => copyPath(menu.repo.path)}>
                  <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setLogoRepo({ path: menu.repo.path, name: menu.repo.name })}
                >
                  <ImagePlus />{' '}
                  {logoFromMap(logos, menu.repo.path) ? (
                    <ShortcutLabel text="Change logo…" shortcutKey="h" />
                  ) : (
                    <ShortcutLabel text="Set logo…" shortcutKey="s" />
                  )}
                </DropdownMenuItem>
                {logoFromMap(logos, menu.repo.path) && (
                  <DropdownMenuItem destructive onClick={() => void clearLogo(menu.repo.path)}>
                    <Trash2 /> <ShortcutLabel text="Clear logo" shortcutKey="l" />
                  </DropdownMenuItem>
                )}
                <RepoGroupAssignSubmenu repoPath={menu.repo.path} />
                <RepoJumpShortcutSubmenu repoPath={menu.repo.path} />
              </>
            )}
            {menu.kind === 'directory' && (
              <>
                <DropdownMenuLabel className="max-w-72 truncate font-mono">
                  {shortenHome(menu.directory.path)}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={missing.has(menu.directory.path)}
                  onClick={() => void ipc.revealPath(menu.directory.path)}
                >
                  <FolderOpen />{' '}
                  {isMac ? (
                    <ShortcutLabel text="Reveal in Finder" shortcutKey="v" />
                  ) : (
                    <ShortcutLabel text="Show in file manager" shortcutKey="w" />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => copyPath(menu.directory.path)}>
                  <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onClick={() => void removeProjectDirectory(menu.directory)}
                >
                  <Trash2 /> <ShortcutLabel text="Remove project directory" shortcutKey="r" />
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <CloneDialog onCloned={(path) => void openRepository(path)} />
      <SettingsDialog />
      <LogoPickerDialog repo={logoRepo} onClose={() => setLogoRepo(null)} />
    </motion.div>
  );
}
