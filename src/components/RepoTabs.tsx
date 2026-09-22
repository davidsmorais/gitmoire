import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FolderTree, Plus, X } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { pickDirectory } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useUi } from '@/features/ui/store';

export function RepoTabs() {
  const repo = useRepo((s) => s.repo);
  const tabs = useUi((s) => s.repoTabs);
  const worktreeTabs = useUi((s) => s.worktreeTabs);
  const logos = useProjects((s) => s.logos);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const [dropTab, setDropTab] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const activePath = repo?.path ?? null;
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activePath) return;
    strip
      .querySelector(`[data-tab-path="${CSS.escape(activePath)}"]`)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activePath, tabs]);

  const activate = (path: string) => {
    if (path === repo?.path) return;
    void useRepo
      .getState()
      .open(path)
      .catch((error) => {
        toast.error(
          `Could not open: ${(error as { message?: string }).message ?? error}`,
        );
        useUi.getState().closeRepoTab(path);
        killTerminalSession(path);
      });
  };

  const close = (path: string) => {
    const remaining = tabs.filter((t) => t !== path);
    useUi.getState().closeRepoTab(path);
    killTerminalSession(path);
    if (repo?.path !== path) return;
    if (remaining.length > 0) activate(remaining[remaining.length - 1]);
    else useRepo.getState().close();
  };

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
    <div className="glass-chrome flex h-9 shrink-0 items-end gap-0.5 border-b border-border-subtle px-2">
      <div
        ref={stripRef}
        className="scrollbar-none flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        {tabs.map((path) => {
          const active = path === repo?.path;
          const logo = logoFromMap(logos, path);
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
                <img src={logo} alt="" className="size-3.5 shrink-0 rounded-sm object-cover" />
              )}
              {worktreeTabs.includes(path) && (
                <FolderTree
                  className={cn('size-3 shrink-0', active ? 'text-primary' : 'text-faint')}
                  aria-label="Worktree"
                />
              )}
              <span className="min-w-0 truncate">{label(path)}</span>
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
    </div>
  );
}
