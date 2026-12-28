import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Code,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  History,
  Pencil,
  RefreshCw,
  Trash2,
  UserRoundSearch,
} from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { FileIcon } from '@/components/FileIcon';
import { confirmGuarded } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import {
  FileTree,
  INITIAL_FOLD,
  nextFold,
  treeIndent,
  type FileTreeFold,
  type FileTreeFoldState,
} from '@/components/FileTree';
import { openInEditor, preferredEditor, useEditors } from '@/features/settings/editors';
import { useSettings } from '@/features/settings/store';
import { basename, isMac } from '@/shared/utils';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { InspectorSection } from './InspectorSection';
import { IgnoredFolder } from './IgnoredFolders';

let consumedFileExplorerFocus = 0;

const nodePath = (file: string) => file;

export function FileExplorer({ className }: { className?: string }) {
  const repoPath = useRepo((s) => s.repo?.path ?? '');
  const explorerVersion = useRepo((s) => s.explorerVersion);
  const refreshStatus = useRepo((s) => s.refreshStatus);
  const open = useUi((s) => s.inspectorSections.files ?? true);
  const focusSeq = useUi((s) => s.fileExplorerFocusSeq);
  const showIgnoredFiles = useUi((s) => s.showIgnoredFiles);
  const setShowIgnoredFiles = useUi((s) => s.setShowIgnoredFiles);
  const editorId = useSettings((s) => s.editorId);
  const { editors } = useEditors();
  const editor = preferredEditor(editors, editorId);

  const [files, setFiles] = useState<string[] | null>(null);
  const [ignoredDirs, setIgnoredDirs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [fold, setFold] = useState<FileTreeFold>(INITIAL_FOLD);
  const [foldState, setFoldState] = useState<FileTreeFoldState | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; file: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (!repoPath) {
      setFiles([]);
      return;
    }
    if (!open) return;
    const token = ++requestRef.current;
    setError(null);
    if (showIgnoredFiles) {
      void ipc
        .repoIgnoredDirs(repoPath)
        .then((dirs) => {
          if (requestRef.current === token) setIgnoredDirs(dirs);
        })
        .catch(() => {
          if (requestRef.current === token) setIgnoredDirs([]);
        });
    } else {
      setIgnoredDirs([]);
    }
    void ipc
      .repoWorktreeFiles(repoPath, showIgnoredFiles)
      .then((list) => {
        if (requestRef.current !== token) return;
        setFiles(list);
      })
      .catch((err) => {
        if (requestRef.current !== token) return;
        setFiles([]);
        setError(String((err as { message?: string }).message ?? err));
      });
  }, [repoPath, explorerVersion, reloadSeq, open, showIgnoredFiles]);

  useEffect(() => {
    if (focusSeq === 0 || focusSeq === consumedFileExplorerFocus) return;
    consumedFileExplorerFocus = focusSeq;
    scrollRef.current?.focus();
  }, [focusSeq]);

  const deleteFile = async (file: string) => {
    try {
      await ipc.deleteFile(repoPath, file);
      await refreshStatus();
      setReloadSeq((n) => n + 1);
      toast.success('File deleted');
    } catch (err) {
      toast.error(`Delete failed: ${(err as { message?: string }).message ?? err}`);
    }
  };

  const requestDeleteFile = (file: string) => {
    setMenu(null);
    void confirmGuarded(
      {
        title: 'Delete file?',
        description:
          'The file will be removed from your working tree. Tracked files can be restored with Discard; untracked files cannot be recovered.',
        path: file,
        confirmLabel: 'Delete',
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmDeleteFile,
        onDismiss: () => useSettings.getState().setConfirmDeleteFile(false),
      },
    ).then((ok) => {
      if (ok) void deleteFile(file);
    });
  };

  const renderFile = (file: string, depth: number) => (
    <div
      key={file}
      role="button"
      tabIndex={-1}
      title={file}
      onClick={() => useUi.getState().openEditor(file)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, file });
      }}
      className="group flex cursor-pointer items-center gap-1.5 rounded-md py-1 pr-2 text-xs hover:bg-surface-raised"
      style={{ paddingLeft: treeIndent(depth) }}
    >
      <FileIcon path={file} />
      <span className="max-w-full shrink-0 truncate text-foreground">{basename(file)}</span>
    </div>
  );

  const renderIgnoredFolder = (dir: string, depth: number) => (
    <IgnoredFolder
      key={dir}
      repoPath={repoPath}
      dir={dir}
      depth={depth}
      reloadKey={reloadSeq + explorerVersion}
      onContextMenu={(e, file) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, file });
      }}
    />
  );

  return (
    <InspectorSection
      className={cn(className)}
      title="Files"
      count={files?.length}
      open={open}
      onToggle={() => useUi.getState().setInspectorSection('files', !open)}
      actions={
        <span className="flex items-center">
          <Hint label={showIgnoredFiles ? 'Hide ignored files' : 'Show ignored files'}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={showIgnoredFiles ? 'Hide ignored files' : 'Show ignored files'}
              aria-pressed={showIgnoredFiles}
              className={showIgnoredFiles ? 'bg-surface-raised text-foreground' : undefined}
              onClick={() => setShowIgnoredFiles(!showIgnoredFiles)}
            >
              {showIgnoredFiles ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </Button>
          </Hint>
          <Hint label="Refresh files">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh files"
              onClick={() => setReloadSeq((n) => n + 1)}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </Hint>
          {foldState?.hasFolders && (
            <Hint label={foldState.allCollapsed ? 'Expand all folders' : 'Collapse all folders'}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={foldState.allCollapsed ? 'Expand all folders' : 'Collapse all folders'}
                onClick={() => setFold((f) => nextFold(f, foldState.allCollapsed ? 'expand' : 'collapse'))}
              >
                {foldState.allCollapsed ? (
                  <ChevronsUpDown className="size-3.5" />
                ) : (
                  <ChevronsDownUp className="size-3.5" />
                )}
              </Button>
            </Hint>
          )}
        </span>
      }
    >
      <div
        ref={scrollRef}
        tabIndex={0}
        aria-label="Repository files"
        className="relative min-h-0 flex-1 overflow-y-auto p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        {files === null ? (
          <div className="flex h-full items-center justify-center py-4">
            <Spinner className="size-4" />
          </div>
        ) : error !== null ? (
          <p className="px-2 py-2 text-xs text-danger [overflow-wrap:anywhere]">{error}</p>
        ) : files.length === 0 && ignoredDirs.length === 0 ? (
          <p className="px-2 py-2 text-xs text-faint">No files.</p>
        ) : (
          <>
            <FileTree
              items={files}
              pathOf={nodePath}
              renderFile={renderFile}
              extraFolders={ignoredDirs}
              renderExtraFolder={renderIgnoredFolder}
              fold={fold}
              onFoldState={setFoldState}
              defaultCollapsed
            />
          </>
        )}
      </div>

      {menu && (
        <DropdownMenu open onOpenChange={(o) => !o && setMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: menu.x, top: menu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuLabel className="max-w-64 truncate font-mono">{menu.file}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => useUi.getState().openEditor(menu.file)}>
              <Pencil /> <ShortcutLabel text="Edit file" shortcutKey="e" />
            </DropdownMenuItem>
            {editor && (
              <DropdownMenuItem onClick={() => void openInEditor(editor.id, `${repoPath}/${menu.file}`)}>
                <Code /> <ShortcutLabel text="Open in" shortcutKey="o" /> {editor.label}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => useUi.getState().openFileHistory(menu.file)}>
              <History /> <ShortcutLabel text="File history" shortcutKey="h" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => useUi.getState().openBlame(menu.file)}>
              <UserRoundSearch /> <ShortcutLabel text="Blame" shortcutKey="b" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                void ipc
                  .openPath(`${repoPath}/${menu.file}`)
                  .catch((err) =>
                    toast.error(`Could not open the file: ${(err as { message?: string }).message ?? err}`),
                  )
              }
            >
              <ExternalLink /> <ShortcutLabel text="Open in external app" shortcutKey="x" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                void ipc
                  .revealPath(`${repoPath}/${menu.file}`)
                  .catch((err) =>
                    toast.error(`Could not reveal the file: ${(err as { message?: string }).message ?? err}`),
                  )
              }
            >
              <FolderOpen />{' '}
              {isMac ? (
                <ShortcutLabel text="Show in Finder" shortcutKey="w" />
              ) : (
                <ShortcutLabel text="Show in file manager" shortcutKey="w" />
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(menu.file);
                toast.success('Path copied');
              }}
            >
              <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard.writeText(`${repoPath}/${menu.file}`);
                toast.success('Absolute path copied');
              }}
            >
              <Copy /> Copy absolute path
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onClick={() => requestDeleteFile(menu.file)}>
              <Trash2 /> <ShortcutLabel text="Delete file…" shortcutKey="t" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </InspectorSection>
  );
}
