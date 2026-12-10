import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Columns2,
  Copy,
  Eraser,
  PanelRightClose,
  TextSelect,
  X,
} from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  cn,
} from '@darkmagicstudios/design-system';
import '@xterm/xterm/css/xterm.css';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { modKey } from '@/shared/utils';
import {
  killTerminalPane,
  paneKeyFor,
  sessions,
  drainQueuedTerminalTab,
  terminalClosePaneAction,
  terminalFocusPaneAction,
  terminalOpenTabAction,
  terminalSplitAction,
  type TerminalSpawnRequest,
  type TerminalSession,
} from './sessions';
import { spawnDockShell } from './spawn';
import { useTerminalDock } from './store';
import { terminalThemeFromTokens } from './theme';
import { TerminalWallpaperLayer } from './TerminalWallpaperLayer';
import {
  attachSessionToHost,
  copyTerminalSelection,
  createXtermSession,
  pasteClipboardIntoTerminal,
  terminalPaneNavHijack,
} from './xterm';

function focusSession(session: TerminalSession): void {
  requestAnimationFrame(() => {
    if (!session.killed) session.terminal.focus();
  });
}

function focusInTerminalPane(): boolean {
  const active = document.activeElement as HTMLElement | null;
  return !!active?.closest?.('.terminal-pane-host, .xterm');
}

function TerminalPane({
  repoPath,
  paneId,
  active,
  onActivate,
  onContextMenu,
}: {
  repoPath: string;
  paneId: string;
  active: boolean;
  onActivate: () => void;
  onContextMenu: (e: React.MouseEvent, paneId: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const key = paneKeyFor(repoPath, paneId);
    let session = sessions.get(key);
    if (session?.exited) {
      killTerminalPane(repoPath, paneId);
      session = undefined;
    }
    const fresh = !session;
    if (!session) {
      session = createXtermSession('dock');
      session.repoPath = repoPath;
      sessions.set(key, session);
    }
    const detach = attachSessionToHost(session, host);
    if (fresh) spawnDockShell(session, repoPath, paneId);
    if (active) focusSession(session);

    return () => detach();
  }, [repoPath, paneId, active]);

  useEffect(() => {
    if (!active) return;
    const session = sessions.get(paneKeyFor(repoPath, paneId));
    if (session && !session.exited) focusSession(session);
  }, [active, repoPath, paneId]);

  return (
    <div
      ref={hostRef}
      className={cn(
        'terminal-host terminal-pane-host min-h-0 min-w-0 flex-1',
        active && 'terminal-host-active',
      )}
      onMouseDown={onActivate}
      onContextMenu={(e) => onContextMenu(e, paneId)}
    />
  );
}

export function TerminalPanel() {
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const toggleTerminal = useUi((s) => s.toggleTerminal);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const repoLogoAccent = useSettings((s) => s.repoLogoAccent);
  const repoLogoAccentPath = useSettings((s) => s.repoLogoAccentPath);
  const terminalFont = useSettings((s) => s.terminalFont);
  const terminalWallpaper = useSettings((s) => s.terminalWallpaperDataUrl);
  const terminalWallpaperOpacity = useSettings((s) => s.terminalWallpaperOpacity);
  const terminalWallpaperBlurPx = useSettings((s) => s.terminalWallpaperBlurPx);
  const storedPanes = useTerminalDock((s) => (repoPath ? s.panesByRepo[repoPath] : undefined));
  const storedActivePane = useTerminalDock((s) =>
    repoPath ? s.activePaneByRepo[repoPath] : undefined,
  );
  const panes = storedPanes ?? ['main'];
  const activePane =
    storedActivePane && panes.includes(storedActivePane) ? storedActivePane : (panes[0] ?? 'main');
  const [menu, setMenu] = useState<{ x: number; y: number; paneId: string; hasSelection: boolean } | null>(null);
  const effectiveAccent =
    repoLogoAccent && repoLogoAccentPath === repoPath ? repoLogoAccent : accent;

  useEffect(() => {
    if (!repoPath) return;
    useTerminalDock.getState().ensureRepo(repoPath);
  }, [repoPath]);

  useEffect(() => {
    const next = terminalThemeFromTokens('dock');
    for (const session of sessions.values()) session.terminal.options.theme = next;
  }, [theme, effectiveAccent, terminalWallpaper, terminalWallpaperOpacity, terminalWallpaperBlurPx]);

  useEffect(() => {
    const font = terminalFont || "'JetBrains Mono', monospace";
    for (const session of sessions.values()) {
      session.terminal.options.fontFamily = font;
      try {
        session.fit.fit();
      } catch {}
    }
  }, [terminalFont]);

  const addPaneForRepo = useCallback((targetRepoPath: string, spawn?: TerminalSpawnRequest) => {
    useTerminalDock.getState().addPane(targetRepoPath, spawn);
  }, []);

  const addPane = useCallback(
    (spawn?: TerminalSpawnRequest) => {
      if (!repoPath) return;
      addPaneForRepo(repoPath, spawn);
    },
    [repoPath, addPaneForRepo],
  );

  const split = useCallback(() => addPane(), [addPane]);

  const closePaneById = useCallback(
    (paneId: string): boolean => {
      if (!repoPath) return false;
      const current = useTerminalDock.getState().panesByRepo[repoPath] ?? [];
      if (current.length <= 1 || !current.includes(paneId)) return false;
      useTerminalDock.getState().closePane(repoPath, paneId);
      return true;
    },
    [repoPath],
  );

  const closeActivePane = useCallback((): boolean => {
    if (!focusInTerminalPane()) return false;
    if (closePaneById(activePane)) return true;
    useUi.getState().toggleTerminal();
    return true;
  }, [closePaneById, activePane]);

  const focusPane = useCallback(
    (direction: 1 | -1) => {
      if (!repoPath || !focusInTerminalPane()) return;
      const current = useTerminalDock.getState().panesByRepo[repoPath] ?? [];
      if (current.length <= 1) return;
      const next = current[(current.indexOf(activePane) + direction + current.length) % current.length];
      useTerminalDock.getState().setActivePane(repoPath, next);
    },
    [repoPath, activePane],
  );

  useEffect(() => {
    terminalPaneNavHijack.current = panes.length > 1;
  }, [panes.length]);

  useEffect(() => {
    terminalSplitAction.current = split;
    terminalOpenTabAction.current = (targetRepoPath, request) => addPaneForRepo(targetRepoPath, request);
    const queued = drainQueuedTerminalTab(repoPath ?? '');
    if (queued) addPane(queued);
    terminalClosePaneAction.current = closeActivePane;
    terminalFocusPaneAction.current = focusPane;
    return () => {
      terminalSplitAction.current = null;
      terminalOpenTabAction.current = null;
      terminalClosePaneAction.current = null;
      terminalFocusPaneAction.current = null;
      terminalPaneNavHijack.current = false;
    };
  }, [split, addPane, addPaneForRepo, closeActivePane, focusPane, repoPath]);

  function sessionForMenu() {
    return repoPath ? (sessions.get(paneKeyFor(repoPath, menu?.paneId ?? '')) ?? null) : null;
  }

  if (!repoPath) return null;

  return (
    <div className="glass-panel flex h-full flex-col">
      <div className="glass-bar flex h-7 shrink-0 items-center border-b border-border-subtle px-3">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Terminal</span>
        <span className="ml-2 min-w-0 flex-1 truncate font-mono text-[10px] text-faint">{repoPath}</span>
        {panes.length > 1 && (
          <span className="mr-1 shrink-0 font-mono text-[10px] text-faint">
            {panes.indexOf(activePane) + 1}/{panes.length}
          </span>
        )}
        <Hint
          label={
            <span className="flex items-center gap-1">
              Split terminal <Kbd>{modKey()}</Kbd>
              <Kbd>⇧</Kbd>
              <Kbd>D</Kbd>
            </span>
          }
        >
          <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Split terminal" onClick={split}>
            <Columns2 className="size-3" />
          </Button>
        </Hint>
        {panes.length > 1 && (
          <Hint
            label={
              <span className="flex items-center gap-1">
                Close active pane <Kbd>Ctrl</Kbd>
                <Kbd>W</Kbd>
              </span>
            }
          >
            <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Close active pane" onClick={() => closePaneById(activePane)}>
              <PanelRightClose className="size-3" />
            </Button>
          </Hint>
        )}
        <Hint label="Close terminal">
          <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Close terminal" onClick={toggleTerminal}>
            <X className="size-3" />
          </Button>
        </Hint>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-row divide-x divide-border-subtle">
        <TerminalWallpaperLayer variant="dock" />
        {panes.map((paneId) => (
          <div key={paneId} className="group relative z-10 flex min-h-0 min-w-0 flex-1">
            <TerminalPane
              repoPath={repoPath}
              paneId={paneId}
              active={paneId === activePane}
              onActivate={() => useTerminalDock.getState().setActivePane(repoPath, paneId)}
              onContextMenu={(e, id) => {
                e.preventDefault();
                const session = sessions.get(paneKeyFor(repoPath, id));
                if (!session) return;
                useTerminalDock.getState().setActivePane(repoPath, id);
                setMenu({ x: e.clientX, y: e.clientY, paneId: id, hasSelection: session.terminal.hasSelection() });
              }}
            />
            {panes.length > 1 && (
              <Hint
                label={
                  <span className="flex items-center gap-1">
                    Close pane <Kbd>Ctrl</Kbd>
                    <Kbd>W</Kbd>
                  </span>
                }
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Close terminal pane ${panes.indexOf(paneId) + 1}`}
                  onClick={() => closePaneById(paneId)}
                  className="absolute right-1 top-1 bg-surface-raised/80 opacity-0 shadow-sm group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
                >
                  <X className="size-3" />
                </Button>
              </Hint>
            )}
          </div>
        ))}
      </div>
      {menu && (
        <DropdownMenu open onOpenChange={(o) => !o && setMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: menu.x, top: menu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="bottom">
            <DropdownMenuItem
              disabled={!menu.hasSelection}
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                copyTerminalSelection(session);
                session.terminal.clearSelection();
              }}
            >
              <Copy /> Copy
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                pasteClipboardIntoTerminal(session);
              }}
            >
              <ClipboardPaste /> Paste
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                session.terminal.selectAll();
                session.terminal.focus();
              }}
            >
              <TextSelect /> Select all
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                session.terminal.clear();
                session.terminal.focus();
              }}
            >
              <Eraser /> Clear
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
