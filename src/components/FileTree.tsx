import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder } from 'lucide-react';
import { Button, Checkbox, Hint, cn } from '@darkmagicstudios/design-system';

interface TreeFolder<T> {
  name: string;
  path: string;
  folders: TreeFolder<T>[];
  files: T[];
  extras: string[];
  count: number;
}

function buildFileTree<T>(
  items: T[],
  pathOf: (item: T) => string,
  extraFolders: string[] = [],
): TreeFolder<T> {
  interface Node {
    name: string;
    path: string;
    folders: Map<string, Node>;
    files: T[];
    extras: string[];
  }
  const root: Node = { name: '', path: '', folders: new Map(), files: [], extras: [] };
  const descend = (parts: string[]): Node => {
    let node = root;
    for (const name of parts) {
      let child = node.folders.get(name);
      if (!child) {
        child = {
          name,
          path: node.path ? `${node.path}/${name}` : name,
          folders: new Map(),
          files: [],
          extras: [],
        };
        node.folders.set(name, child);
      }
      node = child;
    }
    return node;
  };
  for (const item of items) {
    const parts = pathOf(item).split('/');
    descend(parts.slice(0, -1)).files.push(item);
  }
  for (const dir of extraFolders) {
    const parts = dir.split('/');
    descend(parts.slice(0, -1)).extras.push(dir);
  }
  const finalize = (node: Node): TreeFolder<T> => {
    let current = node;
    let name = node.name;
    while (
      name !== '' &&
      current.folders.size === 1 &&
      current.files.length === 0 &&
      current.extras.length === 0
    ) {
      const only = [...current.folders.values()][0];
      name = `${name}/${only.name}`;
      current = only;
    }
    const folders = [...current.folders.values()]
      .map(finalize)
      .sort((a, b) => a.name.localeCompare(b.name));
    const files = [...current.files].sort((a, b) => pathOf(a).localeCompare(pathOf(b)));
    return {
      name,
      path: current.path,
      folders,
      files,
      extras: [...current.extras].sort((a, b) => a.localeCompare(b)),
      count: files.length + folders.reduce((sum, f) => sum + f.count, 0),
    };
  };
  return finalize(root);
}

export interface FileTreeFolderInfo<T> {
  name: string;
  path: string;
  count: number;
  items: T[];
}

export function FolderStageGutter({
  checked,
  ariaLabel,
  onCheckedChange,
}: {
  checked: boolean | 'indeterminate';
  ariaLabel: string;
  onCheckedChange: () => void;
}) {
  const staged = checked === true;
  const showCheckbox = staged || checked === 'indeterminate';
  return (
    <span
      className="relative flex size-4 shrink-0 items-center justify-center"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Folder
        className={cn(
          'pointer-events-none absolute size-3 text-muted transition-opacity',
          showCheckbox ? 'opacity-0' : 'opacity-100 group-hover/folder:opacity-0',
        )}
      />
      <Checkbox
        className={cn(
          'size-4 transition-opacity',
          showCheckbox ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover/folder:pointer-events-auto group-hover/folder:opacity-100',
        )}
        checked={checked}
        aria-label={ariaLabel}
        onCheckedChange={onCheckedChange}
        onClick={(e) => e.stopPropagation()}
      />
    </span>
  );
}

function collectDescendants<T>(folder: TreeFolder<T>): T[] {
  const out: T[] = [...folder.files];
  for (const child of folder.folders) out.push(...collectDescendants(child));
  return out;
}

function TreeLevel<T>({
  folder,
  depth,
  collapsed,
  onToggle,
  renderFile,
  renderFolderGutter,
  renderFolderActions,
  folderRowClassName,
  renderExtraFolder,
}: {
  folder: TreeFolder<T>;
  depth: number;
  collapsed: Set<string>;
  onToggle: (path: string) => void;
  renderExtraFolder?: (path: string, depth: number) => React.ReactNode;
  renderFile: (item: T, depth: number) => React.ReactNode;
  renderFolderGutter?: (folder: FileTreeFolderInfo<T>, depth: number) => React.ReactNode;
  renderFolderActions?: (folder: FileTreeFolderInfo<T>, depth: number) => React.ReactNode;
  folderRowClassName?: (folder: FileTreeFolderInfo<T>, depth: number) => string | undefined;
}) {
  return (
    <>
      {folder.folders.map((child) => {
        const info: FileTreeFolderInfo<T> = {
          name: child.name,
          path: child.path,
          count: child.count,
          items: collectDescendants(child),
        };
        return (
        <div key={child.path}>
          <div
            className={cn(
              'group/folder flex w-full items-center gap-1 rounded-md pr-1 text-xs text-muted hover:bg-surface-raised',
              folderRowClassName?.(info, depth),
            )}
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            <div
              role="button"
              tabIndex={0}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
              onClick={() => onToggle(child.path)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggle(child.path);
                }
              }}
              aria-label={`${collapsed.has(child.path) ? 'Expand' : 'Collapse'} folder ${child.path}`}
              aria-expanded={!collapsed.has(child.path)}
            >
              <ChevronRight
                className={cn('size-3 shrink-0 transition-transform', !collapsed.has(child.path) && 'rotate-90')}
              />
              {renderFolderGutter ? renderFolderGutter(info, depth) : <Folder className="size-3 shrink-0" />}
              <span className="min-w-0 flex-1 truncate text-left font-medium">{child.name}</span>
              <span className="shrink-0 text-[10px] text-faint">{child.count}</span>
            </div>
            {renderFolderActions ? (
              <span className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
                {renderFolderActions(info, depth)}
              </span>
            ) : null}
          </div>
          {!collapsed.has(child.path) && (
            <TreeLevel
              folder={child}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
              renderFile={renderFile}
              renderFolderGutter={renderFolderGutter}
              renderFolderActions={renderFolderActions}
              folderRowClassName={folderRowClassName}
              renderExtraFolder={renderExtraFolder}
            />
          )}
        </div>
        );
      })}
      {renderExtraFolder && folder.extras.map((dir) => renderExtraFolder(dir, depth))}
      {folder.files.map((item) => renderFile(item, depth))}
    </>
  );
}

function folderPaths<T>(folder: TreeFolder<T>, into: string[] = []): string[] {
  for (const child of folder.folders) {
    into.push(child.path);
    folderPaths(child, into);
  }
  return into;
}

export interface FileTreeFold {
  epoch: number;
  mode: 'collapse' | 'expand';
}

export interface FileTreeFoldState {
  hasFolders: boolean;
  allCollapsed: boolean;
}

export const INITIAL_FOLD: FileTreeFold = { epoch: 0, mode: 'expand' };

export function nextFold(fold: FileTreeFold, mode: FileTreeFold['mode']): FileTreeFold {
  return { epoch: fold.epoch + 1, mode };
}

export function FileTreeFoldButton({
  state,
  onFold,
}: {
  state: FileTreeFoldState | null;
  onFold: (mode: FileTreeFold['mode']) => void;
}) {
  if (!state?.hasFolders) return null;
  const label = state.allCollapsed ? 'Expand all folders' : 'Collapse all folders';
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        onClick={() => onFold(state.allCollapsed ? 'expand' : 'collapse')}
      >
        {state.allCollapsed ? <ChevronsUpDown className="size-3.5" /> : <ChevronsDownUp className="size-3.5" />}
      </Button>
    </Hint>
  );
}

export function treeIndent(depth: number): number {
  return 8 + depth * 14 + 14;
}

const EMPTY_COLLAPSED = new Set<string>();

export function FileTree<T>({
  items,
  pathOf,
  renderFile,
  renderFolderGutter,
  renderFolderActions,
  folderRowClassName,
  fold,
  onFoldState,
  defaultCollapsed = false,
  extraFolders,
  renderExtraFolder,
}: {
  items: T[];
  pathOf: (item: T) => string;
  extraFolders?: string[];
  renderExtraFolder?: (path: string, depth: number) => React.ReactNode;
  renderFile: (item: T, depth: number) => React.ReactNode;
  renderFolderGutter?: (folder: FileTreeFolderInfo<T>, depth: number) => React.ReactNode;
  renderFolderActions?: (folder: FileTreeFolderInfo<T>, depth: number) => React.ReactNode;
  folderRowClassName?: (folder: FileTreeFolderInfo<T>, depth: number) => string | undefined;
  fold?: FileTreeFold;
  onFoldState?: (state: FileTreeFoldState) => void;
  defaultCollapsed?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string> | null>(null);
  const root = useMemo(() => buildFileTree(items, pathOf, extraFolders), [items, pathOf, extraFolders]);
  const paths = useMemo(() => folderPaths(root), [root]);
  const collapsedSet = useMemo(
    () => collapsed ?? (defaultCollapsed ? new Set(paths) : EMPTY_COLLAPSED),
    [collapsed, defaultCollapsed, paths],
  );
  useEffect(() => {
    if (!fold || fold.epoch === 0) return;
    setCollapsed(fold.mode === 'collapse' ? new Set(paths) : new Set());
  }, [fold, paths]);
  const report = useRef(onFoldState);
  report.current = onFoldState;
  useEffect(() => {
    report.current?.({
      hasFolders: paths.length > 0,
      allCollapsed: paths.length > 0 && paths.every((p) => collapsedSet.has(p)),
    });
  }, [paths, collapsedSet]);
  useEffect(() => () => report.current?.({ hasFolders: false, allCollapsed: false }), []);
  const onToggle = (path: string) =>
    setCollapsed((prev) => {
      const base = prev ?? (defaultCollapsed ? new Set(paths) : new Set<string>());
      const next = new Set(base);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  return (
    <TreeLevel
      folder={root}
      depth={0}
      collapsed={collapsedSet}
      onToggle={onToggle}
      renderFile={renderFile}
      renderFolderGutter={renderFolderGutter}
      renderFolderActions={renderFolderActions}
      folderRowClassName={folderRowClassName}
      renderExtraFolder={renderExtraFolder}
    />
  );
}
