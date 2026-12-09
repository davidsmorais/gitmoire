import { EMPTY, BUSY } from '@/shared/copy';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FolderGit2, FolderOpen, GitBranchPlus } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { pickDirectory } from '@/core/ipc';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';
import { useProjects } from '@/features/home/projectsStore';

interface RepoEntry {
  path: string;
  name: string;
}

export function OpenRepoDialog() {
  const navigate = useNavigate();
  const dialog = useUi((s) => s.dialog);
  const closeDialog = useUi((s) => s.closeDialog);
  const openDialog = useUi((s) => s.openDialog);
  const recents = useRepo((s) => s.recents);
  const opening = useRepo((s) => s.opening);
  const currentPath = useRepo((s) => s.repo?.path ?? null);
  const discoveries = useProjects((s) => s.discoveries);
  const loadingProjects = useProjects((s) => s.loading);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const isOpen = dialog === 'openRepo';

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    void useProjects
      .getState()
      .load()
      .then(() => useProjects.getState().scan());
  }, [isOpen]);

  const entries = useMemo<RepoEntry[]>(() => {
    const seen = new Set<string>();
    const list: RepoEntry[] = [];
    for (const recent of recents) {
      if (seen.has(recent.path)) continue;
      seen.add(recent.path);
      list.push({ path: recent.path, name: recent.name });
    }
    for (const discovered of discoveries) {
      if (seen.has(discovered.path)) continue;
      seen.add(discovered.path);
      list.push({ path: discovered.path, name: discovered.name });
    }
    return list;
  }, [recents, discoveries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (entry) => entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q),
    );
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!isOpen) return;
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, activeIndex, filtered]);

  const openRepo = async (path: string) => {
    if (useRepo.getState().opening !== null) return;
    try {
      await useRepo.getState().open(path);
      closeDialog();
      navigate('/repo');
    } catch (error) {
      toast.error(`Could not open repository: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const browse = async () => {
    const dir = await pickDirectory('Open a Git repository');
    if (dir) await openRepo(dir);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) void openRepo(target.path);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Open repository</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search repositories, ↑↓ to choose, ⏎ to open"
            aria-label="Search repositories"
            role="combobox"
            aria-expanded={isOpen}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={filtered[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          />
          <div ref={listRef} id={listId} className="max-h-72 overflow-y-auto" role="listbox" aria-label="Repositories">
            {loadingProjects && entries.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-3 py-8 text-sm text-faint">
                <Spinner className="size-3.5 text-primary" /> {BUSY.repositories}
              </p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-faint">
                {entries.length === 0
                  ? EMPTY.repositories
                  : `No repositories match “${query.trim()}”.`}
              </p>
            ) : (
              filtered.map((entry, index) => {
                const active = index === activeIndex;
                const isCurrent = entry.path === currentPath;
                return (
                  <div
                    key={entry.path}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={active}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 transition-colors',
                      active && 'bg-surface-raised ring-1 ring-inset ring-primary/40',
                    )}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => void openRepo(entry.path)}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <FolderGit2 className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {entry.name}
                        </span>
                        {isCurrent && <Badge tone="primary">Current</Badge>}
                      </span>
                      <span className="truncate font-mono text-[11px] text-faint" title={entry.path}>
                        {entry.path}
                      </span>
                    </span>
                    {opening === entry.path && (
                      <Spinner className="size-3.5 shrink-0 text-primary" />
                    )}
                  </div>
                );
              })
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-border-subtle pt-3">
            <Button variant="secondary" size="sm" onClick={() => void browse()}>
              <FolderOpen className="size-3.5" /> Open other repository…
            </Button>
            <Button variant="ghost" size="sm" onClick={() => openDialog('clone')}>
              <GitBranchPlus className="size-3.5" /> Clone repository…
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
