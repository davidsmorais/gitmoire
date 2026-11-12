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
import { ipc, isTauri, listen } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { modKey } from '@/shared/utils';
import {
  killTerminalPane,
  paneKeyFor,
  panesForRepo,
  sessions,
  setPanesForRepo,
  drainQueuedTerminalTab,
  stageTerminalSpawn,
  takeTerminalSpawn,
  terminalClosePaneAction,
  terminalFocusPaneAction,
  terminalOpenTabAction,
  terminalSplitAction,
  type TerminalSpawnRequest,
  type TerminalSession,
} from './sessions';
import { terminalThemeFromTokens } from './theme';
import { TerminalWallpaperLayer } from './TerminalWallpaperLayer';
import {
  attachSessionToHost,
  copyTerminalSelection,
  createXtermSession,
  pasteClipboardIntoTerminal,
  terminalPaneNavHijack,
} from './xterm';
import { flushTerminalInput } from './inputBuffer';

function spawnShell(session: TerminalSession, repoPath: string, paneId: string): void {
  const { terminal } = session;
  const spawn = takeTerminalSpawn(repoPath, paneId);
  const cwd = spawn?.cwd ?? repoPath;
  if (!isTauri()) {
    if (spawn) {
      terminal.writeln(`gitmoire demo terminal — would run: ${[spawn.program, ...spawn.args].join(' ')}`);
      terminal.writeln(`cwd: ${cwd}`);
    } else {
      terminal.writeln('gitmoire demo terminal — PTY available in the desktop app.');
    }
    terminal.write('$ ');
    session.send = (data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    };
    flushTerminalInput(session);
    return;
  }
  void (async () => {
    try {
      const id = await ipc.termCreate(
        cwd,
        terminal.cols,
        terminal.rows,
        spawn?.program,
        spawn?.args,
      );
      if (session.killed) {
        void ipc.termKill(id);
        return;
      }
      session.termId = id;
      session.send = (data) => void ipc.termWrite(id, data);
      flushTerminalInput(session);
      const dataUnlisten = await listen(`term-data-${id}`, (payload) => {
        terminal.write((payload as { data: string }).data);
      });
      if (session.killed) {
        dataUnlisten();
        return;
      }
      session.unlisteners.push(dataUnlisten);
      const exitUnlisten = await listen(`term-exit-${id}`, () => {
        session.exited = true;
        terminal.writeln('\r\n[process exited]');
      });
      if (session.killed) {
        exitUnlisten();
        return;
      }
      session.unlisteners.push(exitUnlisten);
      terminal.onResize(({ cols, rows }) => void ipc.termResize(id, cols, rows));
    } catch (error) {
      if (session.killed) return;
      session.exited = true;
      terminal.writeln(
        `\r\n[could not start shell: ${(error as { message?: string }).message ?? error}]`,
      );
    }
  })();
}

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
    if (fresh) spawnShell(session, repoPath, paneId);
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
  const [panes, setPanes] = useState<string[]>(() =>
    repoPath ? [...panesForRepo(repoPath)] : ['main'],
  );
  const [activePane, setActivePane] = useState<string>(panes[0] ?? 'main');
  const [menu, setMenu] = useState<{ x: number; y: number; paneId: string; hasSelection: boolean } | null>(null);
  const effectiveAccent =
    repoLogoAccent && repoLogoAccentPath === repoPath ? repoLogoAccent : accent;

  useEffect(() => {
    if (!repoPath) return;
    const restored = [...panesForRepo(repoPath)];
    setPanes(restored);
    setActivePane(restored[0]);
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
    const id = `pane-${crypto.randomUUID().slice(0, 8)}`;
    if (spawn) stageTerminalSpawn(targetRepoPath, id, spawn);
    const next = [...panesForRepo(targetRepoPath), id];
    setPanesForRepo(targetRepoPath, next);
    if (targetRepoPath === useRepo.getState().repo?.path) {
      setPanes(next);
      setActivePane(id);
    }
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
      const current = panesForRepo(repoPath);
      if (current.length <= 1 || !current.includes(paneId)) return false;
      killTerminalPane(repoPath, paneId);
      const next = current.filter((p) => p !== paneId);
      setPanesForRepo(repoPath, next);
      setPanes(next);
      setActivePane((active) => (active === paneId ? next[next.length - 1] : active));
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
      const current = panesForRepo(repoPath);
      if (current.length <= 1) return;
      const next = current[(current.indexOf(activePane) + direction + current.length) % current.length];
      setActivePane(next);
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
              onActivate={() => setActivePane(paneId)}
              onContextMenu={(e, id) => {
                e.preventDefault();
                const session = sessions.get(paneKeyFor(repoPath, id));
                if (!session) return;
                setActivePane(id);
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
