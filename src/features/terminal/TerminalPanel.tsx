import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Eraser, TextSelect, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from '@darkmagicstudios/design-system';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { ipc, isTauri, listen } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession, sessions, type TerminalSession } from './sessions';
import { terminalThemeFromTokens } from './theme';

const ALT_ARROW_FINAL: Record<string, string> = {
  ArrowUp: 'A',
  ArrowDown: 'B',
  ArrowRight: 'C',
  ArrowLeft: 'D',
};

export function copyTerminalSelection(session: TerminalSession): void {
  const text = session.terminal.getSelection();
  if (!text) return;
  void navigator.clipboard
    .writeText(text)
    .then(() => session.terminal.focus())
    .catch(() => {
      toast.error('Could not copy to clipboard');
    });
}

export function pasteClipboardIntoTerminal(session: TerminalSession): void {
  void (async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) session.terminal.paste(text);
      session.terminal.focus();
    } catch {
      toast.error('Could not read clipboard');
    }
  })();
}

function newSession(): TerminalSession {
  const container = document.createElement('div');
  container.style.width = '100%';
  container.style.height = '100%';
  const terminal = new Terminal({
    fontFamily: useSettings.getState().terminalFont || "'JetBrains Mono', monospace",
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    theme: terminalThemeFromTokens(),
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.onSelectionChange(() => {
    if (!useSettings.getState().terminalCopyOnSelect) return;
    if (!terminal.hasSelection()) return;
    const text = terminal.getSelection();
    if (!text) return;
    void navigator.clipboard.writeText(text).catch(() => undefined);
  });
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    const altArrow = ALT_ARROW_FINAL[event.key];
    if (altArrow && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      terminal.input(`\x1b[1;3${altArrow}`);
      return false;
    }
    if (!event.ctrlKey || !event.shiftKey) return true;
    const key = event.key.toLowerCase();
    if (key === 'c') {
      if (!terminal.hasSelection()) return false;
      const text = terminal.getSelection();
      if (text) void navigator.clipboard.writeText(text).catch(() => undefined);
      return false;
    }
    if (key === 'v') {
      void (async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) terminal.paste(text);
        } catch {
          toast.error('Could not read clipboard');
        }
      })();
      return false;
    }
    return true;
  });
  return {
    terminal,
    fit,
    container,
    termId: null,
    unlisteners: [],
    killed: false,
    exited: false,
  };
}

function spawnShell(session: TerminalSession, repoPath: string): void {
  const { terminal } = session;
  if (!isTauri()) {
    terminal.writeln('gitmoire demo terminal — PTY available in the desktop app.');
    terminal.write('$ ');
    terminal.onData((data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    });
    return;
  }
  void (async () => {
    try {
      const id = await ipc.termCreate(repoPath, terminal.cols, terminal.rows);
      if (session.killed) {
        void ipc.termKill(id);
        return;
      }
      session.termId = id;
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
      terminal.onData((data) => void ipc.termWrite(id, data));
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

export function TerminalPanel() {
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const toggleTerminal = useUi((s) => s.toggleTerminal);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const repoLogoAccent = useSettings((s) => s.repoLogoAccent);
  const repoLogoAccentPath = useSettings((s) => s.repoLogoAccentPath);
  const terminalFont = useSettings((s) => s.terminalFont);
  const hostRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);
  const effectiveAccent =
    repoLogoAccent && repoLogoAccentPath === repoPath ? repoLogoAccent : accent;

  useEffect(() => {
    const next = terminalThemeFromTokens();
    for (const session of sessions.values()) session.terminal.options.theme = next;
  }, [theme, effectiveAccent]);

  useEffect(() => {
    const font = terminalFont || "'JetBrains Mono', monospace";
    for (const session of sessions.values()) {
      session.terminal.options.fontFamily = font;
      try {
        session.fit.fit();
      } catch {}
    }
  }, [terminalFont]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !repoPath) return;

    let session = sessions.get(repoPath);
    if (session?.exited) {
      killTerminalSession(repoPath);
      session = undefined;
    }
    const fresh = !session;
    if (!session) {
      session = newSession();
      sessions.set(repoPath, session);
    }
    host.appendChild(session.container);
    if (fresh) {
      session.terminal.open(session.container);
      session.fit.fit();
      spawnShell(session, repoPath);
    } else {
      session.terminal.options.theme = terminalThemeFromTokens();
      session.fit.fit();
      session.terminal.focus();
    }

    const attached = session;
    const observer = new ResizeObserver(() => attached.fit.fit());
    observer.observe(host);

    return () => {
      observer.disconnect();
      attached.container.remove();
    };
  }, [repoPath]);

  function sessionForMenu() {
    return repoPath ? (sessions.get(repoPath) ?? null) : null;
  }

  return (
    <div className="glass-panel flex h-full flex-col">
      <div className="glass-bar flex h-7 shrink-0 items-center border-b border-border-subtle px-3">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Terminal</span>
        <span className="ml-2 min-w-0 flex-1 truncate font-mono text-[10px] text-faint">{repoPath}</span>
        <Hint label="Close terminal">
          <Button variant="ghost" size="icon-sm" className="ml-auto shrink-0" aria-label="Close terminal" onClick={toggleTerminal}>
            <X className="size-3" />
          </Button>
        </Hint>
      </div>
      <div
        ref={hostRef}
        className="terminal-host min-h-0 flex-1"
        onContextMenu={(e) => {
          e.preventDefault();
          const session = sessionForMenu();
          if (!session) return;
          setMenu({ x: e.clientX, y: e.clientY, hasSelection: session.terminal.hasSelection() });
        }}
      />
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
