import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { BarChart3, Bot, Check, FolderTree, Home, ImageOff, ImagePlus, List, Plus, X } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  cn,
} from '@darkmagicstudios/design-system';
import { WindowControls } from '@/components/WindowControls';
import { RepoGroupAssignSubmenu, RepoJumpShortcutSubmenu } from '@/components/RepoGroupMenus';
import { pickDirectory, toggleMaximizeWindow } from '@/core/ipc';
import { LogoPickerDialog } from '@/features/home/LogoPickerDialog';
import { useRepo } from '@/features/repository/store';
import { activateRepo, requestCloseRepo } from '@/features/repository/repoActions';
import {
  UNGROUPED_TAB_GROUP,
  assignRepoToGroup,
  buildTabGroupSegments,
  groupColorStyle,
} from '@/features/repository/repoGroups';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { worktreeGroupHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { isMac } from '@/shared/utils';
import { useAgents } from '@/features/agents/store';

function SlotChip({ n }: { n: number }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-primary/20 font-mono text-[10px] font-semibold text-primary">
      {n}
    </span>
  );
}

function RepoTabChip({
  path,
  index,
  active,
  modHeld,
  isWt,
  mainPath,
  logo,
  draggingTab,
  dropTab,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onActivate,
  onClose,
  onContextMenu,
}: {
  path: string;
  index: number;
  active: boolean;
  modHeld: boolean;
  isWt: boolean;
  mainPath: string | null;
  logo: string | undefined;
  draggingTab: string | null;
  dropTab: string | null;
  onDragStart: (path: string, e: React.DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (path: string, e: React.DragEvent) => void;
  onDragLeave: (path: string) => void;
  onDrop: (path: string, e: React.DragEvent) => void;
  onActivate: (path: string) => void;
  onClose: (path: string) => void;
  onContextMenu: (path: string, e: React.MouseEvent) => void;
}) {
  const hue = isWt ? worktreeGroupHueFor(path, mainPath) : 0;
  const label = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return (
    <div
      role="tab"
      aria-selected={active}
      data-tab-path={path}
      title={isWt ? `${path} (worktree)` : path}
      draggable
      onDragStart={(e) => onDragStart(path, e)}
      onDragEnd={onDragEnd}
      onDragOver={(e) => onDragOver(path, e)}
      onDragLeave={() => onDragLeave(path)}
      onDrop={(e) => onDrop(path, e)}
      onClick={() => onActivate(path)}
      onContextMenu={(e) => onContextMenu(path, e)}
      onAuxClick={(e) => {
        if (e.button === 1) onClose(path);
      }}
      className={cn(
        'group flex h-8 min-w-0 max-w-44 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 px-3 text-xs',
        active
          ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
          : 'border-transparent text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
        draggingTab === path && 'opacity-40',
        dropTab === path && 'ring-1 ring-inset ring-primary/60',
      )}
    >
      {logo && (
        <img
          src={logo}
          alt=""
          className="size-3.5 shrink-0 rounded-sm object-cover"
          style={isWt ? { filter: worktreeLogoFilter(hue) } : undefined}
        />
      )}
      {isWt && (
        <FolderTree
          className={cn('size-3 shrink-0', active ? 'text-primary' : 'text-faint')}
          aria-label="Worktree"
        />
      )}
      <span className="min-w-0 truncate">{label}</span>
      {modHeld ? (
        <SlotChip n={index + 1} />
      ) : (
        <button
          type="button"
          aria-label={`Close ${label}`}
          className={cn(
            'shrink-0 rounded-sm p-0.5 hover:bg-surface-overlay hover:text-foreground',
            active ? 'text-muted' : 'text-transparent group-hover:text-muted',
          )}
          onClick={(e) => {
            e.stopPropagation();
            onClose(path);
          }}
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

export function RepoTabs({
  showWindowControls = true,
  showOpenRepoButton = true,
  extraActions,
}: {
  showWindowControls?: boolean;
  showOpenRepoButton?: boolean;
  extraActions?: ReactNode;
} = {}) {
  const repo = useRepo((s) => s.repo);
  const tabs = useUi((s) => s.repoTabs);
  const worktreeTabs = useUi((s) => s.worktreeTabs);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const collapsedGroups = useUi((s) => s.collapsedRepoTabGroups);
  const repositoryGroups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const logos = useProjects((s) => s.logos);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const [dropTab, setDropTab] = useState<string | null>(null);
  const [dropGroup, setDropGroup] = useState<string | null>(null);
  const [tabMenuPath, setTabMenuPath] = useState<string | null>(null);
  const [tabMenuPos, setTabMenuPos] = useState({ x: 0, y: 0 });
  const [logoRepo, setLogoRepo] = useState<{ path: string; name: string } | null>(null);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [stripOverflow, setStripOverflow] = useState(false);
  const [modHeld, setModHeld] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const modName = isMac ? 'Meta' : 'Control';
  const agentTabs = useAgents((s) => s.tabs);
  const agentsAttentionCount = useMemo(
    () => agentTabs.filter((t) => t.status === 'attention').length,
    [agentTabs],
  );

  const segments = useMemo(
    () => buildTabGroupSegments(tabs, repositoryGroups, assignments, worktreeMainPaths),
    [tabs, repositoryGroups, assignments, worktreeMainPaths],
  );

  const tabIndex = useMemo(() => {
    const map = new Map<string, number>();
    tabs.forEach((path, index) => map.set(path, index));
    return map;
  }, [tabs]);

  const activePath = repo?.path ?? null;

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activePath) return;
    strip
      .querySelector(`[data-tab-path="${CSS.escape(activePath)}"]`)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activePath, tabs]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const check = () => setStripOverflow(strip.scrollWidth > strip.clientWidth + 2);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [tabs, segments, collapsedGroups]);

  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.key === modName) setModHeld(true);
    };
    const onUp = (event: KeyboardEvent) => {
      if (event.key === modName) setModHeld(false);
    };
    const onBlur = () => setModHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [modName]);

  const activate = (path: string) => activateRepo(path);
  const close = (path: string) => void requestCloseRepo(path);

  const addNew = () => {
    void (async () => {
      const dir = await pickDirectory('Open a repository');
      if (!dir) return;
      try {
        await useRepo.getState().open(dir);
      } catch (error) {
        toast.error(
          `Could not open repository: ${(error as { message?: string }).message ?? error}`,
        );
      }
    })();
  };

  const onDragStart = (path: string, e: React.DragEvent) => {
    setDraggingTab(path);
    e.dataTransfer.setData('text/gitmoire-repo-tab', path);
    e.dataTransfer.effectAllowed = 'move';
  };

  const onDropTab = (path: string, e: React.DragEvent) => {
    e.preventDefault();
    const source = e.dataTransfer.getData('text/gitmoire-repo-tab');
    setDraggingTab(null);
    setDropTab(null);
    setDropGroup(null);
    if (source && source !== path) useUi.getState().moveRepoTab(source, path);
  };

  const logoFor = (path: string) => {
    let logo = logoFromMap(logos, path);
    if (!logo && path === repo?.path && repo.isWorktree && repo.mainPath) {
      logo = logoFromMap(logos, repo.mainPath);
    }
    if (!logo && worktreeMainPaths[path]) {
      logo = logoFromMap(logos, worktreeMainPaths[path]);
    }
    return logo;
  };

  const askForLogo = (path: string) => {
    const label = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    setTabMenuPath(null);
    setLogoRepo({ path, name: label });
  };

  const removeLogo = async (path: string) => {
    setTabMenuPath(null);
    try {
      const direct = logoFromMap(logos, path);
      await useProjects.getState().clearLogo(path);
      if (!direct && worktreeMainPaths[path]) {
        await useProjects.getState().clearLogo(worktreeMainPaths[path]);
      }
      toast.success('Logo removed');
    } catch (error) {
      toast.error(`Could not remove logo: ${(error as { message?: string }).message ?? error}`);
    }
  };

  return (
    <div
      onMouseDownCapture={(event) => {
        if (event.button !== 0 || event.detail !== 2) return;
        if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-tauri-drag-region')) return;
        event.preventDefault();
        event.stopPropagation();
        void toggleMaximizeWindow();
      }}
      data-tauri-drag-region
      className="glass-chrome flex h-9 shrink-0 items-end gap-0.5 border-b border-border-subtle px-2"
    >
      {isMac && showWindowControls && (
        <WindowControls className="mr-1.5 shrink-0 self-center" />
      )}
      <div className="flex shrink-0 items-end gap-0.5 border-r border-border-subtle/60 pr-1">
        <button
          type="button"
          role="tab"
          aria-selected={pathname === '/welcome'}
          onClick={() => navigate('/welcome')}
          className={cn(
            'flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 border-transparent px-3 text-xs',
            pathname === '/welcome'
              ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
              : 'text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
          )}
        >
          <Home className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Home</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pathname === '/agents'}
          onClick={() => navigate('/agents')}
          className={cn(
            'relative flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 border-transparent px-3 text-xs',
            pathname === '/agents'
              ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
              : 'text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
          )}
        >
          <Bot className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Agents</span>
          {agentsAttentionCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-warning text-[10px] font-semibold text-background">
              {agentsAttentionCount > 9 ? '9+' : agentsAttentionCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pathname === '/stats'}
          onClick={() => navigate('/stats')}
          className={cn(
            'flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 border-transparent px-3 text-xs',
            pathname === '/stats'
              ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
              : 'text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
          )}
        >
          <BarChart3 className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Stats</span>
        </button>
      </div>
      <div
        ref={stripRef}
        data-tauri-drag-region
        className="scrollbar-none flex min-w-0 flex-1 items-end self-stretch gap-0.5 overflow-x-auto"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        {segments.map((segment) => {
          const collapsed = !!collapsedGroups[segment.groupId];
          const showGroupChrome = repositoryGroups.length > 0 && segment.groupId !== UNGROUPED_TAB_GROUP;
          if (showGroupChrome && collapsed) {
            return (
              <button
                key={segment.groupId}
                type="button"
                draggable={false}
                onDragOver={(e) => {
                  if (!draggingTab) return;
                  e.preventDefault();
                  setDropGroup(segment.groupId);
                }}
                onDragLeave={() => setDropGroup((g) => (g === segment.groupId ? null : g))}
                onDrop={(e) => {
                  e.preventDefault();
                  const source = e.dataTransfer.getData('text/gitmoire-repo-tab');
                  setDraggingTab(null);
                  setDropGroup(null);
                  if (source) assignRepoToGroup(source, segment.groupId);
                }}
                onClick={() => useUi.getState().toggleRepoTabGroupCollapsed(segment.groupId)}
                className={cn(
                  'flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-xs',
                  'border-transparent bg-surface-raised/40 text-muted hover:bg-surface-raised/70 hover:text-foreground',
                  dropGroup === segment.groupId && 'ring-1 ring-inset ring-primary/60',
                )}
              >
                {segment.colorId && (
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={groupColorStyle(segment.colorId)}
                  />
                )}
                <span className="max-w-24 truncate font-medium">{segment.label}</span>
                <span className="rounded-sm bg-primary/15 px-1.5 font-mono text-[10px] text-primary">
                  {segment.paths.length}
                </span>
              </button>
            );
          }
          return (
            <div key={segment.groupId} className="flex shrink-0 items-end gap-0.5">
              {showGroupChrome && (
                <button
                  type="button"
                  onDragOver={(e) => {
                    if (!draggingTab) return;
                    e.preventDefault();
                    setDropGroup(segment.groupId);
                  }}
                  onDragLeave={() => setDropGroup((g) => (g === segment.groupId ? null : g))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const source = e.dataTransfer.getData('text/gitmoire-repo-tab');
                    setDraggingTab(null);
                    setDropGroup(null);
                    if (source) assignRepoToGroup(source, segment.groupId);
                  }}
                  onClick={() => useUi.getState().toggleRepoTabGroupCollapsed(segment.groupId)}
                  className={cn(
                    'mb-0.5 flex h-6 shrink-0 cursor-default items-center gap-1 rounded-sm px-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint hover:bg-surface-raised/60 hover:text-muted',
                    dropGroup === segment.groupId && 'ring-1 ring-inset ring-primary/60',
                  )}
                >
                  {segment.colorId && (
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={groupColorStyle(segment.colorId)}
                    />
                  )}
                  {segment.label}
                </button>
              )}
              {segment.paths.map((path) => (
                <RepoTabChip
                  key={path}
                  path={path}
                  index={tabIndex.get(path) ?? 0}
                  active={path === repo?.path}
                  modHeld={modHeld}
                  isWt={worktreeTabs.includes(path)}
                  mainPath={
                    worktreeMainPaths[path] ??
                    (repo?.isWorktree && repo.path === path ? (repo.mainPath ?? null) : null)
                  }
                  logo={logoFor(path)}
                  draggingTab={draggingTab}
                  dropTab={dropTab}
                  onDragStart={onDragStart}
                  onDragEnd={() => {
                    setDraggingTab(null);
                    setDropTab(null);
                    setDropGroup(null);
                  }}
                  onDragOver={(tabPath, e) => {
                    if (draggingTab && draggingTab !== tabPath) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDropTab(tabPath);
                    }
                  }}
                  onDragLeave={(tabPath) => setDropTab((t) => (t === tabPath ? null : t))}
                  onDrop={onDropTab}
                  onActivate={activate}
                  onClose={close}
                  onContextMenu={(tabPath, e) => {
                    e.preventDefault();
                    setTabMenuPath(tabPath);
                    setTabMenuPos({ x: e.clientX, y: e.clientY });
                  }}
                />
              ))}
            </div>
          );
        })}
      </div>
      {extraActions && (
        <div className="mb-0.5 flex shrink-0 items-center gap-1 self-center">{extraActions}</div>
      )}
      {stripOverflow && tabs.length > 0 && (
        <DropdownMenu open={overflowOpen} onOpenChange={setOverflowOpen}>
          <Hint label="All repository tabs">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="mb-0.5 shrink-0" aria-label="All repository tabs">
                <List className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
            <DropdownMenuLabel>Open repositories</DropdownMenuLabel>
            {tabs.map((path) => {
              const label = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
              return (
                <DropdownMenuItem
                  key={path}
                  onClick={() => {
                    setOverflowOpen(false);
                    activate(path);
                  }}
                >
                  {path === repo?.path ? <Check className="text-primary" /> : <span className="size-4" />}
                  <span className="min-w-0 truncate">{label}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {showOpenRepoButton && (
        <Hint label="Open another repository">
          <Button
            variant="ghost"
            size="icon-sm"
            className="mb-0.5 shrink-0"
            aria-label="Open another repository"
            onClick={addNew}
          >
            <Plus className="size-4" />
          </Button>
        </Hint>
      )}
      {!isMac && showWindowControls && (
        <WindowControls size="icon-sm" className="mb-0.5 shrink-0" />
      )}
      {tabMenuPath && (
        <DropdownMenu open onOpenChange={(open) => !open && setTabMenuPath(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: tabMenuPos.x, top: tabMenuPos.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel className="max-w-64 truncate font-mono text-[10px]">
              {tabMenuPath}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => close(tabMenuPath)}>
              <X /> Close tab
            </DropdownMenuItem>
            <RepoGroupAssignSubmenu repoPath={tabMenuPath} />
            <RepoJumpShortcutSubmenu repoPath={tabMenuPath} />
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => askForLogo(tabMenuPath)}>
              <ImagePlus /> Set logo…
            </DropdownMenuItem>
            {logoFor(tabMenuPath) && (
              <DropdownMenuItem onClick={() => void removeLogo(tabMenuPath)}>
                <ImageOff /> Remove logo
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <LogoPickerDialog repo={logoRepo} onClose={() => setLogoRepo(null)} />
    </div>
  );
}
