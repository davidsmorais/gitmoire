import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ClipboardPaste, Copy, Eraser, History, Plus, Swords, TextSelect, X } from 'lucide-react';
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
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { terminalThemeFromTokens } from '@/features/terminal/theme';
import { createXtermSession, copyTerminalSelection, pasteClipboardIntoTerminal } from '@/features/terminal/xterm';
import { agentSessions, killAgentSession, type AgentSession } from './sessions';
import { useAgents, type AgentTab } from './store';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { AgentIcon } from './AgentIcon';
import { notifyAgentAttention, notifyAgentFinished } from './notify';
import { statusKey, useOrchestra } from '@/features/orchestra/store';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';

function focusSession(session: AgentSession): void {
  requestAnimationFrame(() => {
    if (!session.killed) session.terminal.focus();
  });
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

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
      const id = await ipc.termCreate(
        repoPath,
        terminal.cols,
        terminal.rows,
        tab.program,
        tab.args,
        tab.env,
      );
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
        useAgents.getState().markExited(tab.id);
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
  const location = useLocation();
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const launchPath = useAgents((s) => s.launchPath);
  const setActive = useAgents((s) => s.setActive);
  const closeAgent = useAgents((s) => s.closeAgent);
  const recents = useAgents((s) => s.recents);
  const resumeRecent = useAgents((s) => s.resumeRecent);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const terminalFont = useSettings((s) => s.terminalFont);
  const hostRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);
  const prevStatusRef = useRef<Record<string, AgentTab['status']>>({});
  const runStatuses = useOrchestra((s) => s.statuses);

  const pathname = location.pathname;
  const onAgentsRoute = pathname === '/agents';

  const active = useMemo(
    () => tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null,
    [tabs, activeId],
  );

  const filteredRecents = useMemo(() => {
    const list = launchPath ? recents.filter((r) => r.repoPath === launchPath) : recents;
    return list.slice(0, 8);
  }, [recents, launchPath]);

  useEffect(() => {
    const prev = prevStatusRef.current;
    for (const t of tabs) {
      const was = prev[t.id];
      if (t.status === 'attention' && was !== 'attention') {
        notifyAgentAttention(t, {
          activeOnAgents: onAgentsRoute && activeId === t.id,
        });
      }
      if (t.status === 'exited' && was !== 'exited') {
        notifyAgentFinished(t, {
          activeOnAgents: onAgentsRoute && activeId === t.id,
        });
      }
    }
    const next: Record<string, AgentTab['status']> = {};
    for (const t of tabs) next[t.id] = t.status;
    prevStatusRef.current = next;
  }, [tabs, onAgentsRoute, activeId]);

  useEffect(() => {
    const next = terminalThemeFromTokens('agent');
    for (const session of agentSessions.values()) session.terminal.options.theme = next;
  }, [theme, accent]);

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
    if (!host || !active) return;

    let session = agentSessions.get(active.id);
    if (session?.exited) {
      killAgentSession(active.id);
      session = undefined;
    }
    const fresh = !session;
    if (!session) {
      session = createXtermSession('agent');
      agentSessions.set(active.id, session);
    }
    host.replaceChildren(session.container);
    if (fresh) {
      session.terminal.open(session.container);
      session.fit.fit();
      spawnAgent(session, active.repoPath, active);
      focusSession(session);
    } else {
      session.terminal.options.theme = terminalThemeFromTokens('agent');
      session.fit.fit();
      focusSession(session);
    }

    const attached = session;
    const observer = new ResizeObserver(() => attached.fit.fit());
    observer.observe(host);
    return () => observer.disconnect();
  }, [active]);

  function sessionForMenu() {
    return active ? (agentSessions.get(active.id) ?? null) : null;
  }

  return (
    <div className="glass-panel flex h-full min-h-0 flex-col" data-agent-pane="true">
      <div className="glass-bar flex h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {tabs.map((tab, index) => {
            const isActive = active?.id === tab.id;
            const color = tab.color || DEFAULT_AGENT_STYLE.color;
            const icon = tab.icon || tab.name.trim().charAt(0).toUpperCase() || '›';
            const needsAttention = tab.status === 'attention' && !isActive;
            const exited = tab.status === 'exited';
            const runStatus =
              tab.callsign && tab.runId ? runStatuses[statusKey(tab.runId, tab.callsign)] : undefined;
            const runBadge =
              runStatus && runStatus.state !== 'running'
                ? { done: 'done', waiting: 'waiting', blocked: 'blocked' }[runStatus.state]
                : null;
            const titleSuffix =
              exited ? ' — finished' : needsAttention ? ' — needs attention' : '';
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                title={`${tab.name} · ${basename(tab.repoPath)} (Alt+${index + 1})${titleSuffix}`}
                className={cn(
                  'group relative flex min-w-0 max-w-52 items-center gap-1.5 rounded-md px-2 py-1 text-xs',
                  isActive
                    ? 'bg-surface-raised text-foreground'
                    : needsAttention
                      ? 'bg-warning/15 text-foreground'
                      : exited
                        ? 'bg-muted/20 text-muted'
                        : 'text-muted hover:bg-surface-raised/60',
                )}
                style={isActive ? { boxShadow: `inset 2px 0 0 ${color}` } : undefined}
              >
                <AgentIcon
                  color={color}
                  icon={icon}
                  avatar={tab.avatar}
                  commandId={tab.commandId}
                  className="size-5 rounded text-[11px]"
                />
                <button
                  className="min-w-0 flex-1 truncate text-left"
                  onClick={() => setActive(tab.id)}
                  title={`${tab.name} — ${tab.program}`}
                >
                  <span className="block truncate">{tab.name}</span>
                  <span className="block truncate font-mono text-[9px] text-faint">{basename(tab.repoPath)}</span>
                </button>
                {runBadge && (
                  <span
                    title={runStatus?.text || runBadge}
                    className={cn(
                      'shrink-0 rounded px-1 font-mono text-[9px] uppercase',
                      runBadge === 'done' && 'bg-success/20 text-success',
                      runBadge === 'waiting' && 'bg-warning/20 text-warning',
                      runBadge === 'blocked' && 'bg-danger/20 text-danger',
                    )}
                  >
                    {runBadge}
                  </span>
                )}
                {needsAttention && (
                  <span
                    aria-label={`${tab.name} needs attention`}
                    title={`${tab.name} needs attention`}
                    className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning"
                  />
                )}
                {tabs.length > 1 && index < 9 && !needsAttention && (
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
          {tabs.length === 0 && (
            <span className="truncate px-2 text-xs text-muted">Agents</span>
          )}
        </div>
        <Hint label="Orchestrator: plan and deploy several agents">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            aria-label="Orchestrator"
            onClick={() => useUi.getState().openDialog('orchestrator')}
          >
            <Swords className="size-3.5" />
          </Button>
        </Hint>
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
      </div>
      {active ? (
        <div className="relative min-h-0 flex-1">
          <div
            ref={hostRef}
            data-agents-terminal-host
            className="terminal-host min-h-0 h-full"
            onContextMenu={(e) => {
              e.preventDefault();
              const session = sessionForMenu();
              setMenu({ x: e.clientX, y: e.clientY, hasSelection: session?.terminal.hasSelection() ?? false });
            }}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          <p className="text-xs leading-relaxed text-muted">
            No active agent sessions. Pick a repository or worktree in the sidebar, then start a session with the + button
            above. Recent sessions for the selected location appear below.
          </p>
          {filteredRecents.length === 0 && (
            <div className="flex items-center gap-2 rounded-md border border-dashed border-border-subtle px-3 py-2 text-[11px] text-faint">
              <History className="size-3.5 shrink-0" />
              Recent agent sessions will appear here after you close a tab.
            </div>
          )}
          {filteredRecents.map((recent, i) => (
            <button
              key={`${recent.commandId ?? recent.program}-${recent.closedAt}-${i}`}
              onClick={() => {
                const path = launchPath ?? recent.repoPath;
                if (path) void resumeRecent(path, recent);
              }}
              disabled={!launchPath && !recent.repoPath}
              className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-2.5 text-left transition-colors hover:border-border disabled:opacity-50"
            >
              <AgentIcon
                color={recent.color || DEFAULT_AGENT_STYLE.color}
                icon={recent.icon || recent.name.trim().charAt(0).toUpperCase() || '›'}
                avatar={recent.avatar}
                commandId={recent.commandId}
                className="size-7 rounded-md text-sm"
              />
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
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-center"
            onClick={() => useUi.getState().openDialog('orchestrator')}
          >
            <Swords className="size-3.5" /> Orchestrate a task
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
