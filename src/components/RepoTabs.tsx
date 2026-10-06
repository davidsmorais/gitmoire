import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FolderTree, Home, Plus, X } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { WindowControls } from '@/components/WindowControls';
import { pickDirectory } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { activateRepo, closeRepo } from '@/features/repository/repoActions';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useUi } from '@/features/ui/store';
import { worktreeHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { isMac } from '@/shared/utils';

function SlotChip({ n }: { n: number }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-primary/20 font-mono text-[10px] font-semibold text-primary">
      {n}
    </span>
  );
}

export function RepoTabs() {
  const repo = useRepo((s) => s.repo);
  const tabs = useUi((s) => s.repoTabs);
  const worktreeTabs = useUi((s) => s.worktreeTabs);
  const logos = useProjects((s) => s.logos);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const [dropTab, setDropTab] = useState<string | null>(null);
  const [modHeld, setModHeld] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const modName = isMac ? 'Meta' : 'Control';

  const activePath = repo?.path ?? null;
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activePath) return;
    strip
      .querySelector(`[data-tab-path="${CSS.escape(activePath)}"]`)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activePath, tabs]);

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

  const close = (path: string) => closeRepo(path);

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

  const label = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

  return (
    <div
      data-tauri-drag-region
      className="glass-chrome flex h-9 shrink-0 items-end gap-0.5 border-b border-border-subtle px-2"
    >
      {isMac && <WindowControls className="mr-1.5 shrink-0 self-center" />}
      <div
        ref={stripRef}
        data-tauri-drag-region
        className="scrollbar-none flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={false}
          onClick={() => navigate('/welcome')}
          className={cn(
            'flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 border-transparent px-3 text-xs',
            'text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
          )}
        >
          <Home className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Home</span>
        </button>
        {tabs.map((path, index) => {
          const active = path === repo?.path;
          const isWt = worktreeTabs.includes(path);
          let logo = logoFromMap(logos, path);
          if (!logo && active && repo?.isWorktree && repo.mainPath) {
            logo = logoFromMap(logos, repo.mainPath);
          }
          const hue = isWt ? worktreeHueFor(path) : 0;
          return (
            <div
              key={path}
              role="tab"
              aria-selected={active}
              data-tab-path={path}
              title={worktreeTabs.includes(path) ? `${path} (worktree)` : path}
              draggable
              onDragStart={(e) => {
                setDraggingTab(path);
                e.dataTransfer.setData('text/gitmoire-repo-tab', path);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDraggingTab(null);
                setDropTab(null);
              }}
              onDragOver={(e) => {
                if (draggingTab && draggingTab !== path) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropTab(path);
                }
              }}
              onDragLeave={() => setDropTab((t) => (t === path ? null : t))}
              onDrop={(e) => {
                e.preventDefault();
                const source = e.dataTransfer.getData('text/gitmoire-repo-tab');
                setDraggingTab(null);
                setDropTab(null);
                if (source && source !== path) useUi.getState().moveRepoTab(source, path);
              }}
              onClick={() => activate(path)}
              onAuxClick={(e) => {
                if (e.button === 1) close(path); // middle-click closes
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
                  title={isWt ? `Worktree logo · hue +${Math.round(hue)}°` : undefined}
                />
              )}
              {worktreeTabs.includes(path) && (
                <FolderTree
                  className={cn('size-3 shrink-0', active ? 'text-primary' : 'text-faint')}
                  aria-label="Worktree"
                />
              )}
              <span className="min-w-0 truncate">{label(path)}</span>
              {modHeld ? (
                <SlotChip n={index + 1} />
              ) : (
                <button
                  type="button"
                  aria-label={`Close ${label(path)}`}
                  className={cn(
                    'shrink-0 rounded-sm p-0.5 hover:bg-surface-overlay hover:text-foreground',
                    active ? 'text-muted' : 'text-transparent group-hover:text-muted',
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    close(path);
                  }}
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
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
      {!isMac && <WindowControls size="icon-sm" className="mb-0.5 shrink-0" />}
    </div>
  );
}
