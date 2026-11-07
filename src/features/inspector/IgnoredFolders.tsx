import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import { Spinner, cn } from '@darkmagicstudios/design-system';
import type { DirListing } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { FileIcon } from '@/components/FileIcon';
import { treeIndent } from '@/components/FileTree';
import { useUi } from '@/features/ui/store';

type Listing = DirListing | 'loading' | 'error';

interface IgnoredFoldersProps {
  repoPath: string;
  folders: string[];
  reloadKey: number;
  onContextMenu: (event: React.MouseEvent, file: string) => void;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function IgnoredFolders({ repoPath, folders, reloadKey, onContextMenu }: IgnoredFoldersProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [listings, setListings] = useState<Map<string, Listing>>(new Map());

  useEffect(() => {
    setExpanded(new Set());
    setListings(new Map());
  }, [repoPath, reloadKey]);

  const load = useCallback(
    (dir: string) => {
      setListings((current) => new Map(current).set(dir, 'loading'));
      ipc
        .repoDirEntries(repoPath, dir)
        .then((listing) => setListings((current) => new Map(current).set(dir, listing)))
        .catch(() => setListings((current) => new Map(current).set(dir, 'error')));
    },
    [repoPath],
  );

  const toggle = (dir: string) => {
    const next = new Set(expanded);
    if (next.has(dir)) {
      next.delete(dir);
    } else {
      next.add(dir);
      if (!listings.has(dir)) load(dir);
    }
    setExpanded(next);
  };

  const renderDir = (dir: string, depth: number): React.ReactNode => {
    const open = expanded.has(dir);
    const listing = listings.get(dir);
    return (
      <div key={dir}>
        <button
          type="button"
          title={`${dir} (ignored)`}
          aria-expanded={open}
          onClick={() => toggle(dir)}
          className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs text-faint hover:bg-surface-raised"
          style={{ paddingLeft: treeIndent(depth) }}
        >
          {open ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
          <Folder className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{depth === 0 ? dir : nameOf(dir)}</span>
        </button>
        {open && listing === 'loading' && (
          <div className="py-1" style={{ paddingLeft: treeIndent(depth + 1) }}>
            <Spinner className="size-3" />
          </div>
        )}
        {open && listing === 'error' && (
          <p className="py-1 text-xs text-danger" style={{ paddingLeft: treeIndent(depth + 1) }}>
            Could not read this folder.
          </p>
        )}
        {open && listing && listing !== 'loading' && listing !== 'error' && (
          <>
            {listing.entries.map((entry) => {
              const child = `${dir}/${entry.name}`;
              if (entry.isDir) return renderDir(child, depth + 1);
              return (
                <div
                  key={child}
                  role="button"
                  tabIndex={-1}
                  title={`${child} (ignored)`}
                  onClick={() => useUi.getState().openEditor(child)}
                  onContextMenu={(e) => onContextMenu(e, child)}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded-md py-1 pr-2 text-xs text-faint hover:bg-surface-raised',
                  )}
                  style={{ paddingLeft: treeIndent(depth + 1) }}
                >
                  <FileIcon path={child} />
                  <span className="max-w-full shrink-0 truncate">{entry.name}</span>
                </div>
              );
            })}
            {listing.truncated && (
              <p className="py-1 text-xs text-faint" style={{ paddingLeft: treeIndent(depth + 1) }}>
                Showing the first {listing.entries.length} entries.
              </p>
            )}
            {listing.entries.length === 0 && (
              <p className="py-1 text-xs text-faint" style={{ paddingLeft: treeIndent(depth + 1) }}>
                Empty.
              </p>
            )}
          </>
        )}
      </div>
    );
  };

  if (folders.length === 0) return null;
  return (
    <div className="mt-2 border-t border-border-subtle pt-1" aria-label="Ignored folders">
      <p className="px-2 py-1 text-[10px] uppercase tracking-wide text-faint">Ignored folders</p>
      {folders.map((dir) => renderDir(dir, 0))}
    </div>
  );
}
