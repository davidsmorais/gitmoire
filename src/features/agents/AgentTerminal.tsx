import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Eraser, Plus, TextSelect, X } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  cn,
} from '@darkmagicstudios/design-system';
import '@xterm/xterm/css/xterm.css';
import { ipc, isTauri, listen } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { terminalThemeFromTokens } from '@/features/terminal/theme';
import { createXtermSession, copyTerminalSelection, pasteClipboardIntoTerminal } from '@/features/terminal/xterm';
import { agentSessions, killAgentSession, type AgentSession } from './sessions';
import { agentTabAction, useAgents, type AgentTab } from './store';
import { DEFAULT_AGENT_STYLE } from './agentStyle';

function focusSession(session: AgentSession): void {
  requestAnimationFrame(() => {
    if (!session.killed) session.terminal.focus();
  });
}
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';

function spawnAgent(session: AgentSession, repoPath: string, tab: AgentTab): void {
  const { terminal } = session;
  if (!isTauri()) {
    terminal.writeln(`gitmoire demo — ${tab.name} agent terminal.`);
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
      const id = await ipc.termCreate(repoPath, terminal.cols, terminal.rows, tab.program, tab.args);
      if (session.killed) {
        void ipc.termKill(id);
        return;
      }
      session.termId = id;
      session.send = (data) => void ipc.termWrite(id, data);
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
        `\r\n[could not start ${tab.name}: ${(error as { message?: string }).message ?? error}]`,
      );
    }
  })();
}

export function AgentTerminal() {
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const setActive = useAgents((s) => s.setActive);
  const closeAgent = useAgents((s) => s.closeAgent);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const repoLogoAccent = useSettings((s) => s.repoLogoAccent);
  const repoLogoAccentPath = useSettings((s) => s.repoLogoAccentPath);
  const terminalFont = useSettings((s) => s.terminalFont);
  const hostRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);

  const repoTabs = useMemo(() => tabs.filter((t) => t.repoPath === repoPath), [tabs, repoPath]);
  const active = useMemo(
    () => repoTabs.find((t) => t.id === activeId) ?? repoTabs[0] ?? null,
    [repoTabs, activeId],
  );

  useEffect(() => {
    agentTabAction.next = () => {
      if (repoPath) useAgents.getState().cycleAgent(repoPath, 1);
    };
    agentTabAction.prev = () => {
      if (repoPath) useAgents.getState().cycleAgent(repoPath, -1);
    };
    agentTabAction.jump = (index: number) => {
      if (repoPath) useAgents.getState().jumpToAgent(repoPath, index);
    };
  }, [repoPath]);
  const effectiveAccent =
    repoLogoAccent && repoLogoAccentPath === repoPath ? repoLogoAccent : accent;

  useEffect(() => {
    const next = terminalThemeFromTokens();
    for (const session of agentSessions.values()) session.terminal.options.theme = next;
  }, [theme, effectiveAccent]);

  useEffect(() => {
    const font = terminalFont || "'JetBrains Mono', monospace";
    for (const session of agentSessions.values()) {
      session.terminal.options.fontFamily = font;
      try {
        session.fit.fit();
      } catch {}
    }
  }, [terminalFont]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !repoPath || !active) return;

    let session = agentSessions.get(active.id);
    if (session?.exited) {
      killAgentSession(active.id);
      session = undefined;
    }
    const fresh = !session;
    if (!session) {
      session = createXtermSession();
      agentSessions.set(active.id, session);
    }
    host.replaceChildren(session.container);
    if (fresh) {
      session.terminal.open(session.container);
      session.fit.fit();
      spawnAgent(session, repoPath, active);
      focusSession(session);
    } else {
      session.terminal.options.theme = terminalThemeFromTokens();
      session.fit.fit();
      focusSession(session);
    }

    const attached = session;
    const observer = new ResizeObserver(() => attached.fit.fit());
    observer.observe(host);
    return () => observer.disconnect();
  }, [repoPath, active]);

  function sessionForMenu() {
    return active ? (agentSessions.get(active.id) ?? null) : null;
  }

  return (
    <div className="glass-panel flex h-full flex-col">
      <div className="glass-bar flex h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {repoTabs.map((tab, index) => {
            const isActive = active?.id === tab.id;
            const color = tab.color || DEFAULT_AGENT_STYLE.color;
            const icon = tab.icon || tab.name.trim().charAt(0).toUpperCase() || '›';
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                title={`${tab.name} — ${tab.program} (Alt+${index + 1})`}
                className={cn(
                  'group flex min-w-0 max-w-48 items-center gap-1.5 rounded-md px-2 py-1 text-xs',
                  isActive
                    ? 'bg-surface-raised text-foreground'
                    : 'text-muted hover:bg-surface-raised/60',
                )}
                style={isActive ? { boxShadow: `inset 2px 0 0 ${color}` } : undefined}
              >
                <span
                  aria-hidden="true"
                  className="flex size-5 shrink-0 items-center justify-center rounded text-[11px] leading-none"
                  style={{ backgroundColor: `${color}26`, color }}
                >
                  {icon}
                </span>
                <button
                  className="min-w-0 flex-1 truncate text-left"
                  onClick={() => setActive(tab.id)}
                  title={`${tab.name} — ${tab.program}`}
                >
                  {tab.name}
                </button>
                {repoTabs.length > 1 && index < 9 && (
                  <span className="hidden shrink-0 font-mono text-[9px] text-faint group-hover:inline">
                    ⌥{index + 1}
                  </span>
                )}
                <button
                  className="shrink-0 rounded p-0.5 text-faint opacity-0 hover:bg-surface hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Close ${tab.name}`}
                  onClick={() => closeAgent(tab.id)}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
        </div>
        <Hint label="Add agent">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            aria-label="Add agent"
            onClick={() => useUi.getState().openDialog('addAgent')}
          >
            <Plus className="size-3.5" />
          </Button>
        </Hint>
      </div>
      <div
        ref={hostRef}
        className="terminal-host min-h-0 flex-1"
        onContextMenu={(e) => {
          e.preventDefault();
          const session = sessionForMenu();
          setMenu({ x: e.clientX, y: e.clientY, hasSelection: session?.terminal.hasSelection() ?? false });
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
              <Copy /> <ShortcutLabel text="Copy" shortcutKey="c" />
              <MenuShortcut id="terminal.copy" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                pasteClipboardIntoTerminal(session);
              }}
            >
              <ClipboardPaste /> <ShortcutLabel text="Paste" shortcutKey="p" />
              <MenuShortcut id="terminal.paste" />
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
              <TextSelect /> <ShortcutLabel text="Select all" shortcutKey="a" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const session = sessionForMenu();
                if (!session) return;
                session.terminal.clear();
                session.terminal.focus();
              }}
            >
              <Eraser /> <ShortcutLabel text="Clear" shortcutKey="l" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
