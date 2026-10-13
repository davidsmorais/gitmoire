import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Eraser, History, Plus, TextSelect, X } from 'lucide-react';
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
  const pendingPrompt = tab.initialPrompt?.trim() ? tab.initialPrompt : null;
  if (pendingPrompt) useAgents.getState().consumeInitialPrompt(tab.id);
  if (!isTauri()) {
    terminal.writeln(`gitmoire demo — ${tab.name} agent terminal.`);
    if (pendingPrompt) terminal.writeln(pendingPrompt);
    terminal.write('$ ');
    terminal.onData((data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    });
    return;
  }
  terminal.onBell(() => {
    useAgents.getState().markNeedsAttention(tab.id);
  });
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
      if (pendingPrompt) {
        let pasted = false;
        const pastePrompt = () => {
          if (pasted || session.killed || session.termId !== id) return;
          pasted = true;
          void ipc.termWrite(id, pendingPrompt);
        };
        const firstOutputUnlisten = await listen(`term-data-${id}`, () => {
          firstOutputUnlisten();
          window.setTimeout(pastePrompt, 1200);
        });
        if (session.killed) {
          firstOutputUnlisten();
          return;
        }
        if (!pasted) session.unlisteners.push(firstOutputUnlisten);
        window.setTimeout(pastePrompt, 5000);
      }
      const exitUnlisten = await listen(`term-exit-${id}`, () => {
        session.exited = true;
        terminal.writeln('\r\n[process exited]');
        useAgents.getState().markNeedsAttention(tab.id);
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
      useAgents.getState().markNeedsAttention(tab.id);
    }
  })();
}

export function AgentTerminal() {
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const setActive = useAgents((s) => s.setActive);
  const closeAgent = useAgents((s) => s.closeAgent);
  const recents = useAgents((s) => s.recents);
  const setPaneOpen = useAgents((s) => s.setPaneOpen);
  const resumeRecent = useAgents((s) => s.resumeRecent);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const repoLogoAccent = useSettings((s) => s.repoLogoAccent);
  const repoLogoAccentPath = useSettings((s) => s.repoLogoAccentPath);
  const terminalFont = useSettings((s) => s.terminalFont);
  const hostRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);

  const repoTabs = useMemo(() => tabs.filter((t) => t.repoPath === repoPath), [tabs, repoPath]);
  const repoRecents = useMemo(
    () => recents.filter((r) => r.repoPath === repoPath).slice(0, 5),
    [recents, repoPath],
  );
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
    <div className="glass-panel flex h-full flex-col" data-agent-pane="true">
      <div className="glass-bar flex h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {repoTabs.map((tab, index) => {
            const isActive = active?.id === tab.id;
            const color = tab.color || DEFAULT_AGENT_STYLE.color;
            const icon = tab.icon || tab.name.trim().charAt(0).toUpperCase() || '›';
            const needsAttention = tab.needsAttention && !isActive;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                title={`${tab.name} — ${tab.program} (Alt+${index + 1})${needsAttention ? ' — needs attention' : ''}`}
                className={cn(
                  'group relative flex min-w-0 max-w-48 items-center gap-1.5 rounded-md px-2 py-1 text-xs',
                  isActive
                    ? 'bg-surface-raised text-foreground'
                    : needsAttention
                      ? 'bg-warning/15 text-foreground'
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
                {needsAttention && (
                  <span
                    aria-label={`${tab.name} needs attention`}
                    title={`${tab.name} needs attention`}
                    className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning"
                  />
                )}
                {repoTabs.length > 1 && index < 9 && !needsAttention && (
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
          {repoTabs.length === 0 && (
            <span className="truncate px-2 text-xs text-muted">Agents</span>
          )}
        </div>
        <Hint label="New agent session">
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
        {repoTabs.length === 0 && repoPath && (
          <Hint label="Hide agents pane">
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label="Hide agents pane"
              onClick={() => setPaneOpen(repoPath, false)}
            >
              <X className="size-3.5" />
            </Button>
          </Hint>
        )}
      </div>
      {active ? (
        <div
          ref={hostRef}
          className="terminal-host min-h-0 flex-1"
          onContextMenu={(e) => {
            e.preventDefault();
            const session = sessionForMenu();
            setMenu({ x: e.clientX, y: e.clientY, hasSelection: session?.terminal.hasSelection() ?? false });
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          <p className="text-xs leading-relaxed text-muted">
            No active agent sessions. Resume a recent one, or start a new session with the + button
            above.
          </p>
          {repoRecents.length === 0 && (
            <div className="flex items-center gap-2 rounded-md border border-dashed border-border-subtle px-3 py-2 text-[11px] text-faint">
              <History className="size-3.5 shrink-0" />
              Recent agent sessions will appear here after you close a tab.
            </div>
          )}
          {repoRecents.map((recent, i) => (
            <button
              key={`${recent.commandId ?? recent.program}-${recent.closedAt}-${i}`}
              onClick={() => repoPath && resumeRecent(repoPath, recent)}
              className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-2.5 text-left transition-colors hover:border-border"
            >
              <span
                className="flex size-7 shrink-0 items-center justify-center rounded-md text-sm leading-none"
                style={{
                  backgroundColor: `${(recent.color || DEFAULT_AGENT_STYLE.color)}26`,
                  color: recent.color || DEFAULT_AGENT_STYLE.color,
                }}
              >
                {recent.icon || recent.name.trim().charAt(0).toUpperCase() || '›'}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-sm font-medium text-foreground">{recent.name}</span>
                <span className="block truncate font-mono text-[11px] text-faint">
                  {[recent.program, ...recent.args].join(' ')}
                </span>
              </span>
            </button>
          ))}
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-center"
            onClick={() => useUi.getState().openDialog('addAgent')}
          >
            <Plus className="size-3.5" /> New agent session
          </Button>
        </div>
      )}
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
