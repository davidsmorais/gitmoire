import { FolderTree, List, Search } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { useUi } from '@/features/ui/store';

export function FileViewToggles() {
  const fileTree = useUi((s) => s.fileTree);
  const setFileTree = useUi((s) => s.setFileTree);
  const fileFilterOpen = useUi((s) => s.fileFilterOpen);
  const setFileFilterOpen = useUi((s) => s.setFileFilterOpen);

  return (
    <span className="flex items-center gap-0.5">
      <Hint label={fileFilterOpen ? 'Hide file filter' : 'Filter files'}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={fileFilterOpen ? 'Hide file filter' : 'Filter files'}
          aria-pressed={fileFilterOpen}
          className={cn(fileFilterOpen && 'bg-surface-raised text-foreground')}
          onClick={() => setFileFilterOpen(!fileFilterOpen)}
        >
          <Search className="size-3.5" />
        </Button>
      </Hint>
      <span className="mx-1 h-4 w-px bg-border-subtle" />
      <Hint label="Flat list">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Flat file list"
          className={cn(!fileTree && 'bg-surface-raised text-foreground')}
          onClick={() => setFileTree(false)}
        >
          <List className="size-3.5" />
        </Button>
      </Hint>
      <Hint label="Folder tree">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Folder tree"
          className={cn(fileTree && 'bg-surface-raised text-foreground')}
          onClick={() => setFileTree(true)}
        >
          <FolderTree className="size-3.5" />
        </Button>
      </Hint>
    </span>
  );
}
