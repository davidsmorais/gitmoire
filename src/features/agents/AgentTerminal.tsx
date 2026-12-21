import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Archive,
  Bot,
  ClipboardPaste,
  Columns2,
  Copy,
  Eraser,
  History,
  PanelRightClose,
  Pencil,
  Plus,
  Settings,
  SquareTerminal,
  Swords,
  TextSelect,
  X,
} from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  cn,
} from '@darkmagicstudios/design-system';
import '@xterm/xterm/css/xterm.css';
import { ipc, isTauri, listen } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { terminalThemeFromTokens } from '@/features/terminal/theme';
import { TerminalWallpaperLayer } from '@/features/terminal/TerminalWallpaperLayer';
import { attachSessionToHost, createXtermSession, copyTerminalSelection, pasteClipboardIntoTerminal } from '@/features/terminal/xterm';
import {
  dockPaneSelectAction,
  killTerminalPane,
  paneKeyFor as dockPaneKeyFor,
  sessions as dockSessions,
} from '@/features/terminal/sessions';
import { spawnDockShell } from '@/features/terminal/spawn';
import { useTerminalDock } from '@/features/terminal/store';
import { DockTerminalsGroup } from './DockTerminalsGroup';
import { flushTerminalInput, sendTerminalInput } from '@/features/terminal/inputBuffer';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { formatCombo } from '@/shared/keymap';
import { agentPaneKey, agentSessions, killAgentSession, type AgentSession } from './sessions';
import { displayTitle, useAgents, isNewTabPage, type AgentTab } from './store';
import { activateAgentTab } from './agentRepoNav';
import { paneGrid, type AgentPane } from './panes';
import { AgentPaneHeader } from './AgentPaneHeader';
import { AgentRunBadge } from './AgentRunBadge';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { AgentIcon } from './AgentIcon';
import { AgentSessionMenu, type AgentMenuEntry } from './AgentSessionMenu';
import { InlineRename } from './InlineRename';
import { RepoBadge } from './RepoBadge';
import { notifyAgentFinished, raiseAgentAttention } from './notify';
import { hookFamily, notifyArgsFor } from './notifyHooks';
import { statusKey, useOrchestra } from '@/features/orchestra/store';
import { handlePaneProcessExit } from '@/features/orchestra/engine';
import { isTerminalKeyClaim } from './terminalKeyClaim';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { openAgentsShell } from './openAgentsShell';
import { NewTabPage } from './NewTabPage';

type MenuState =
  | { x: number; y: number; kind: 'terminal'; paneKey: string; paneId: string | null; hasSelection: boolean }
  | { x: number; y: number; kind: 'tab'; tabId: string };

const MAIN_PANE = 'main';

function focusSession(session: AgentSession): void {
  requestAnimationFrame(() => {
    if (!session.killed) session.terminal.focus();
  });
}

function paneKeyFor(tabId: string, paneId: string | null): string {
  return paneId ? agentPaneKey(tabId, paneId) : tabId;
}

function isOpenCodeProgram(program: string): boolean {
  const base = program.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  return base === 'opencode' || base.startsWith('opencode.');
}

async function agentEnvForSpawn(
  env?: Record<string, string>,
): Promise<Record<string, string> | undefined> {
  if (!env?.GITMOIRE_AGENT || env.GITMOIRE_CLI || !isTauri()) return env;
  const cli = await ipc.orchestraCliEnv().catch(() => null);
  if (!cli) return env;
  return { ...env, GITMOIRE_CLI: cli.exe, GITMOIRE_PATH_PREPEND: cli.dir };
}

function cleanTitle(raw: string, program: string): string | null {
  const stripped = raw.replace(/^[^\p{L}\p{N}]+/u, '').trim();
  if (stripped.length < 2) return null;
  const programName = program.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  const lower = stripped.toLowerCase();
  if (lower === 'claude code' || lower === programName) return null;
  return stripped.slice(0, 80);
}

interface SpawnSpec {
  tabId: string;
  paneId: string | null;
  name: string;
  program: string;
  args: string[];
  env?: Record<string, string>;
  initialPrompt?: string;
}

function specForTab(tab: AgentTab): SpawnSpec {
  return {
    tabId: tab.id,
    paneId: null,
    name: tab.name,
    program: tab.program,
    args: tab.args,
    env: tab.env,
    initialPrompt: tab.initialPrompt,
  };
}

function specForPane(tab: AgentTab, pane: AgentPane): SpawnSpec | null {
  if (!pane.spec) return null;
  return {
    tabId: tab.id,
    paneId: pane.id,
    name: pane.spec.name,
    program: pane.spec.program,
    args: pane.spec.args,
    env: pane.spec.env,
    initialPrompt: pane.spec.initialPrompt,
  };
}

function spawnAgent(session: AgentSession, repoPath: string, tab: SpawnSpec): void {
  const { terminal } = session;
  const pendingPrompt = tab.initialPrompt ? tab.initialPrompt : null;
  if (pendingPrompt) useAgents.getState().consumeInitialPrompt(tab.tabId, tab.paneId);
  if (!isTauri()) {
    terminal.writeln(`gitmoire demo — ${tab.name} agent terminal.`);
    if (pendingPrompt) terminal.writeln(pendingPrompt);
    terminal.write('$ ');
    session.send = (data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    };
    flushTerminalInput(session);
    return;
  }
  terminal.onBell(() => {
    raiseAgentAttention(tab.tabId, { activeOnAgents: useAgents.getState().activeId === tab.tabId });
  });
  terminal.onTitleChange((raw) => {
    if (tab.paneId) return;
    const title = cleanTitle(raw, tab.program);
    if (title) useAgents.getState().setAutoTitle(tab.tabId, title);
  });
  void (async () => {
    try {
      if (isOpenCodeProgram(tab.program)) {
        await ipc.orchestraInstallOpenCodePlugin().catch(() => null);
      }
      const env = await agentEnvForSpawn(tab.env);
      if (hookFamily(tab.program) === 'cursor') {
        await ipc.orchestraInstallCursorHooks().catch(() => null);
      }
      const args = [...(tab.args ?? []), ...notifyArgsFor(tab.program, tab.args ?? [], env)];
      const id = await ipc.termCreate(
        repoPath,
        terminal.cols,
        terminal.rows,
        tab.program,
        args,
        env,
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
        if (tab.paneId) {
          useAgents.getState().markPaneExited(tab.tabId, tab.paneId);
          handlePaneProcessExit(tab.tabId, tab.paneId);
        } else useAgents.getState().markExited(tab.tabId);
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
        `\r\n[could not start ${tab.name}: ${(error as { message?: string }).message ?? error}]`,
      );
      raiseAgentAttention(tab.tabId, { activeOnAgents: false });
    }
  })();
}

function spawnShellPane(session: AgentSession, repoPath: string): void {
  const { terminal } = session;
  if (!isTauri()) {
    terminal.writeln('gitmoire demo — shell pane.');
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
      const id = await ipc.termCreate(repoPath, terminal.cols, terminal.rows, undefined, undefined);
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
      terminal.writeln(`\r\n[could not start shell: ${(error as { message?: string }).message ?? error}]`);
    }
  })();
}

function DockTerminalPane({ repoPath, paneId }: { repoPath: string; paneId: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalFont = useSettings((s) => s.terminalFont);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const key = dockPaneKeyFor(repoPath, paneId);
    let session = dockSessions.get(key);
    if (session?.exited) {
      killTerminalPane(repoPath, paneId);
      session = undefined;
    }
    const fresh = !session;
    if (!session) {
      session = createXtermSession('dock');
      session.repoPath = repoPath;
      dockSessions.set(key, session);
    }
    session.terminal.options.fontFamily = terminalFont || "'JetBrains Mono', monospace";
    const detach = attachSessionToHost(session, host);
    if (fresh) spawnDockShell(session, repoPath, paneId);
    const attached = session;
    requestAnimationFrame(() => {
      if (!attached.killed) attached.terminal.focus();
    });
    return () => detach();
  }, [repoPath, paneId, terminalFont]);

  return (
    <div
      ref={hostRef}
      data-dock-terminal-host
      className="terminal-host terminal-pane-host relative z-10 h-full min-h-0 min-w-0 flex-1"
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

export function AgentTerminal() {
  const location = useLocation();
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const setActive = useAgents((s) => s.setActive);
  const closeAgent = useAgents((s) => s.closeAgent);
  const archiveAgent = useAgents((s) => s.archiveAgent);
  const renameAgent = useAgents((s) => s.renameAgent);
  const splitAgent = useAgents((s) => s.splitAgent);
  const closeAgentPane = useAgents((s) => s.closeAgentPane);
  const launchPath = useAgents((s) => s.launchPath);
  const openNewTabPage = useAgents((s) => s.openNewTabPage);
  const recents = useAgents((s) => s.recents);
  const resumeRecent = useAgents((s) => s.resumeRecent);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const terminalFont = useSettings((s) => s.terminalFont);
  const agentWallpaper = useSettings((s) => s.agentTerminalWallpaperDataUrl);
  const agentWallpaperOpacity = useSettings((s) => s.agentTerminalWallpaperOpacity);
  const agentWallpaperBlurPx = useSettings((s) => s.agentTerminalWallpaperBlurPx);
  const hostRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const dockPanes = useTerminalDock((s) => (launchPath ? s.panesByRepo[launchPath] : undefined));
  const [dockSelection, setDockSelection] = useState<{ repoPath: string; paneId: string } | null>(
    null,
  );
  const showDockPaneId =
    dockSelection &&
    launchPath &&
    dockSelection.repoPath === launchPath &&
    dockPanes?.includes(dockSelection.paneId)
      ? dockSelection.paneId
      : null;
  const prevActiveIdRef = useRef(activeId);
  useEffect(() => {
    if (prevActiveIdRef.current !== activeId) {
      prevActiveIdRef.current = activeId;
      setDockSelection(null);
    }
  }, [activeId]);
  useEffect(() => {
    if (!showDockPaneId || !launchPath) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'w' || !event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('[data-dock-terminal-host]')) return;
      event.preventDefault();
      event.stopPropagation();
      useTerminalDock.getState().closePane(launchPath, showDockPaneId);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [launchPath, showDockPaneId]);
  const prevStatusRef = useRef<Record<string, AgentTab['status']>>({});
  const runStatuses = useOrchestra((s) => s.statuses);
  const focusedPaneRef = useRef<string | null>(null);
  const pendingFocusRef = useRef<string | null | undefined>(undefined);
  const lastTabRef = useRef<string | null>(null);

  const pathname = location.pathname;
  const onAgentsRoute = pathname === '/agents';

  const active = useMemo(
    () => tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null,
    [tabs, activeId],
  );
  const activeTabId = active?.id ?? null;
  const activeRef = useRef(active);
  activeRef.current = active;
  const activePanes = active?.panes;
  const panesKey = (activePanes ?? []).map((p) => p.id).join('|');
  const grid = paneGrid(1 + (activePanes?.length ?? 0));
  const showPaneHeaders = (activePanes ?? []).some((p) => p.spec);

  const filteredRecents = useMemo(() => {
    const list = recents.filter((r) => !r.archived && (!launchPath || r.repoPath === launchPath));
    return list.slice(0, 8);
  }, [recents, launchPath]);

  useEffect(() => {
    const prev = prevStatusRef.current;
    for (const t of tabs) {
      const was = prev[t.id];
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
  }, [theme, accent, agentWallpaper, agentWallpaperOpacity, agentWallpaperBlurPx]);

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
    if (lastTabRef.current !== active.id) {
      lastTabRef.current = active.id;
      focusedPaneRef.current = null;
      pendingFocusRef.current = undefined;
    }
    const pending = pendingFocusRef.current;
    pendingFocusRef.current = undefined;
    if (pending !== undefined) focusedPaneRef.current = pending;

    const paneList = active.panes ?? [];
    const entries: Array<{ paneId: string | null; pane?: AgentPane }> = [
      { paneId: null },
      ...paneList.map((pane) => ({ paneId: pane.id, pane })),
    ];
    const cleanups: Array<() => void> = [];
    for (const { paneId, pane } of entries) {
      const key = paneKeyFor(active.id, paneId);
      const cell = host.querySelector<HTMLElement>(
        `[data-agent-pane-id="${paneId ?? MAIN_PANE}"] [data-pane-body]`,
      );
      if (!cell) continue;
      let session = agentSessions.get(key);
      if (session?.exited) {
        killAgentSession(key);
        session = undefined;
      }
      const fresh = !session;
      const cwd = pane?.spec?.cwd ?? active.repoPath;
      if (!session) {
        session = createXtermSession('agent');
        session.repoPath = cwd;
        agentSessions.set(key, session);
      }
      const attached = session;
      cell.appendChild(attached.container);
      if (fresh) {
        attached.terminal.open(attached.container);
        attached.fit.fit();
        const spec = pane ? specForPane(active, pane) : specForTab(active);
        if (spec) spawnAgent(attached, cwd, spec);
        else spawnShellPane(attached, cwd);
      } else {
        attached.terminal.options.theme = terminalThemeFromTokens('agent');
      }
      try {
        attached.fit.fit();
      } catch {}
      const observer = new ResizeObserver(() => {
        try {
          attached.fit.fit();
        } catch {}
      });
      observer.observe(cell);
      cleanups.push(() => observer.disconnect());
    }

    const focusedPane = focusedPaneRef.current;
    if (focusedPane && !paneList.some((p) => p.id === focusedPane)) focusedPaneRef.current = null;
    const focusKey = paneKeyFor(active.id, focusedPaneRef.current);
    const target = agentSessions.get(focusKey) ?? agentSessions.get(active.id);
    if (target) focusSession(target);

    return () => cleanups.forEach((fn) => fn());
  }, [activeTabId, panesKey, showDockPaneId]);

  const splitActive = () => {
    if (showDockPaneId && launchPath) {
      const paneId = useTerminalDock.getState().addPane(launchPath);
      setDockSelection({ repoPath: launchPath, paneId });
      return;
    }
    if (!active) return;
    const paneId = splitAgent(active.id);
    if (paneId) pendingFocusRef.current = paneId;
  };

  const closeFocusedPane = () => {
    if (showDockPaneId && launchPath) {
      useTerminalDock.getState().closePane(launchPath, showDockPaneId);
      return;
    }
    if (!active) return;
    const paneId = focusedPaneRef.current;
    if (!paneId) return;
    focusedPaneRef.current = null;
    pendingFocusRef.current = null;
    closeAgentPane(active.id, paneId);
  };

  const cycleDockPane = (direction: 1 | -1) => {
    if (!showDockPaneId || !launchPath) return;
    const panes = useTerminalDock.getState().panesByRepo[launchPath] ?? [];
    if (panes.length <= 1) return;
    const next = panes[(panes.indexOf(showDockPaneId) + direction + panes.length) % panes.length];
    useTerminalDock.getState().setActivePane(launchPath, next);
    setDockSelection({ repoPath: launchPath, paneId: next });
  };

  const actionsRef = useRef({ splitActive, closeFocusedPane, cycleDockPane });
  actionsRef.current = { splitActive, closeFocusedPane, cycleDockPane };
  dockPaneSelectAction.current = (repoPath, paneId) => {
    if (repoPath === launchPath) setDockSelection({ repoPath, paneId });
  };
  useEffect(
    () => () => {
      dockPaneSelectAction.current = null;
    },
    [],
  );

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      {
        id: 'terminal.split',
        allowInInput: true,
        handler: () => actionsRef.current.splitActive(),
      },
      {
        id: 'terminal.closePane',
        allowInInput: true,
        handler: () => actionsRef.current.closeFocusedPane(),
      },
      {
        id: 'terminal.prevPane',
        allowInInput: true,
        handler: () => actionsRef.current.cycleDockPane(-1),
      },
      {
        id: 'terminal.nextPane',
        allowInInput: true,
        handler: () => actionsRef.current.cycleDockPane(1),
      },
    ],
    [],
  );
  useShortcuts(shortcuts);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTerminalKeyClaim(event, event.target)) return;
      const ui = useUi.getState();
      if (ui.dialog || ui.paletteOpen || ui.conflictFile) return;
      const tab = activeRef.current;
      if (!tab) return;
      const session =
        agentSessions.get(paneKeyFor(tab.id, focusedPaneRef.current)) ?? agentSessions.get(tab.id);
      if (!session || session.killed) return;
      event.preventDefault();
      sendTerminalInput(session, event.key);
      focusSession(session);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openTerminalMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (!active) return;
    const cell = (e.target as HTMLElement).closest('[data-agent-pane-id]') as HTMLElement | null;
    const raw = cell?.dataset.agentPaneId ?? MAIN_PANE;
    const paneId = raw === MAIN_PANE ? null : raw;
    const paneKey = paneKeyFor(active.id, paneId);
    const session = agentSessions.get(paneKey);
    setMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'terminal',
      paneKey,
      paneId,
      hasSelection: session?.terminal.hasSelection() ?? false,
    });
  };

  const terminalMenuEntries = (state: Extract<MenuState, { kind: 'terminal' }>): AgentMenuEntry[] => {
    const session = agentSessions.get(state.paneKey) ?? null;
    return [
      {
        label: <ShortcutLabel text="Copy" shortcutKey="c" />,
        icon: <Copy />,
        shortcut: <MenuShortcut id="terminal.copy" />,
        disabled: !state.hasSelection,
        onSelect: () => {
          if (!session) return;
          copyTerminalSelection(session);
          session.terminal.clearSelection();
        },
      },
      {
        label: <ShortcutLabel text="Paste" shortcutKey="p" />,
        icon: <ClipboardPaste />,
        shortcut: <MenuShortcut id="terminal.paste" />,
        onSelect: () => {
          if (session) pasteClipboardIntoTerminal(session);
        },
      },
      'separator',
      {
        label: <ShortcutLabel text="Select all" shortcutKey="a" />,
        icon: <TextSelect />,
        onSelect: () => {
          if (!session) return;
          session.terminal.selectAll();
          session.terminal.focus();
        },
      },
      {
        label: <ShortcutLabel text="Clear" shortcutKey="l" />,
        icon: <Eraser />,
        onSelect: () => {
          if (!session) return;
          session.terminal.clear();
          session.terminal.focus();
        },
      },
      'separator',
      {
        label: 'Split pane',
        icon: <Columns2 />,
        shortcut: <MenuShortcut id="terminal.split" />,
        onSelect: () => actionsRef.current.splitActive(),
      },
      ...(state.paneId
        ? [
            {
              label: 'Close pane',
              icon: <PanelRightClose />,
              shortcut: <MenuShortcut id="terminal.closePane" />,
              onSelect: () => {
                pendingFocusRef.current = null;
                focusedPaneRef.current = null;
                if (active) closeAgentPane(active.id, state.paneId as string);
              },
            } satisfies AgentMenuEntry,
          ]
        : []),
    ];
  };

  const tabMenuEntries = (tabId: string): AgentMenuEntry[] => {
    const tab = tabs.find((t) => t.id === tabId);
    if (tab && isNewTabPage(tab)) {
      return [
        {
          label: 'Close tab',
          icon: <X />,
          danger: true,
          onSelect: () => closeAgent(tabId),
        },
      ];
    }
    return [
    {
      label: 'Rename',
      icon: <Pencil />,
      onSelect: () => setRenamingTabId(tabId),
    },
    {
      label: 'Split pane',
      icon: <Columns2 />,
      onSelect: () => {
        setActive(tabId);
        const paneId = splitAgent(tabId);
        if (paneId) pendingFocusRef.current = paneId;
      },
    },
    'separator',
    {
      label: 'Archive session',
      icon: <Archive />,
      onSelect: () => archiveAgent(tabId),
    },
    {
      label: 'Close session',
      icon: <X />,
      danger: true,
      onSelect: () => closeAgent(tabId),
    },
    ];
  };

  return (
    <div className="glass-panel flex h-full min-h-0 flex-col" data-agent-pane="true">
      <div className="glass-bar flex h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {tabs.map((tab, index) => {
            const isActive = active?.id === tab.id;
            const color = tab.color || DEFAULT_AGENT_STYLE.color;
            const title = displayTitle(tab);
            const icon = tab.icon || title.trim().charAt(0).toUpperCase() || '›';
            const needsAttention = tab.status === 'attention' && !isActive;
            const exited = tab.status === 'exited';
            const runStatus =
              tab.callsign && tab.runId ? runStatuses[statusKey(tab.runId, tab.callsign)] : undefined;
            const titleSuffix =
              exited ? ' — finished' : needsAttention ? ' — needs attention' : '';
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                title={`${title} · ${tab.repoPath || 'no folder selected'} (Alt+${index + 1})${titleSuffix}`}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, kind: 'tab', tabId: tab.id });
                }}
                className={cn(
                  'group relative flex min-w-0 max-w-56 items-center gap-1.5 rounded-md px-2 py-1 text-xs',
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
                {renamingTabId === tab.id ? (
                  <InlineRename
                    initial={tab.customName ?? ''}
                    className="min-w-24"
                    onCommit={(value) => {
                      renameAgent(tab.id, value);
                      setRenamingTabId(null);
                    }}
                    onCancel={() => setRenamingTabId(null)}
                  />
                ) : (
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      setDockSelection(null);
                      activateAgentTab(tab.id);
                    }}
                    title={`${title} — ${tab.program}`}
                  >
                    <span className="block truncate">{title}</span>
                    <RepoBadge repoPath={tab.repoPath} />
                  </button>
                )}
                <AgentRunBadge state={runStatus?.state} text={runStatus?.text} />
                {needsAttention && (
                  <span
                    aria-label={`${title} needs attention`}
                    title={`${title} needs attention`}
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
                  aria-label={`New tab to the right of ${title}`}
                  title="New tab (Ctrl+T)"
                  onClick={() => openNewTabPage({ repoPath: tab.repoPath, afterId: tab.id })}
                >
                  <Plus className="size-3" />
                </button>
                <button
                  className="shrink-0 rounded p-0.5 text-faint opacity-0 hover:bg-surface hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Close ${title}`}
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
        <DockTerminalsGroup
          repoPath={launchPath}
          selectedPaneId={showDockPaneId}
          onSelect={(paneId) => {
            if (!launchPath) return;
            useTerminalDock.getState().setActivePane(launchPath, paneId);
            setDockSelection({ repoPath: launchPath, paneId });
          }}
          onClose={(paneId) => {
            if (!launchPath) return;
            useTerminalDock.getState().closePane(launchPath, paneId);
          }}
        />
        <Hint
          label={
            <span className="flex items-center gap-1">
              Orchestrator: plan and deploy several agents
              {formatCombo('alt+o').map((cap) => (
                <Kbd key={cap}>{cap}</Kbd>
              ))}
            </span>
          }
        >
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
        <Hint label="Settings (⌘,)">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            aria-label="Settings"
            onClick={() => useUi.getState().openDialog('settings')}
          >
            <Settings className="size-3.5" />
          </Button>
        </Hint>
        <Hint
          label={
            <span className="flex items-center gap-1">
              New terminal <Kbd>Ctrl</Kbd>
              <Kbd>`</Kbd>
            </span>
          }
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            aria-label="Add terminal"
            disabled={!launchPath}
            onClick={() => openAgentsShell(launchPath)}
          >
            <SquareTerminal className="size-3.5" />
          </Button>
        </Hint>
        <DropdownMenu>
          <Hint label="New session">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                aria-label="New session"
              >
                <Plus className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openNewTabPage()}>
              <Plus className="size-3.5" />
              New tab
              <MenuShortcut id="agents.newTab" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => useUi.getState().openDialog('addAgent')}>
              <Bot className="size-3.5" />
              Agent session
              <MenuShortcut id="agents.newAgent" />
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!launchPath} onClick={() => openAgentsShell(launchPath)}>
              <SquareTerminal className="size-3.5" />
              Terminal
              <MenuShortcut id="agents.newTerminal" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {showDockPaneId && launchPath ? (
        <div className="relative min-h-0 flex-1">
          <TerminalWallpaperLayer variant="dock" />
          <DockTerminalPane repoPath={launchPath} paneId={showDockPaneId} />
        </div>
      ) : active ? (
        isNewTabPage(active) ? (
          <NewTabPage tab={active} />
        ) : (
        <div className="relative min-h-0 flex-1">
          <TerminalWallpaperLayer variant="agent" />
          <div
            ref={hostRef}
            data-agents-terminal-host
            className="terminal-host relative z-10 grid min-h-0 h-full"
            style={{
              gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
            }}
            onContextMenu={openTerminalMenu}
          >
            {[null, ...(activePanes ?? [])].map((pane, index) => {
              const paneId = pane ? pane.id : null;
              const slot = grid.slots[index];
              const runId = pane ? pane.spec?.runId : active.runId;
              const callsign = pane ? pane.spec?.callsign : active.callsign;
              const runState = runId && callsign ? runStatuses[statusKey(runId, callsign)]?.state : undefined;
              const state = pane?.exited ? 'exited' : (runState ?? 'running');
              return (
                <div
                  key={`${active.id}:${paneId ?? MAIN_PANE}`}
                  data-agent-pane-id={paneId ?? MAIN_PANE}
                  className={cn(
                    'relative flex min-h-0 min-w-0 flex-col border-border-subtle',
                    slot.col > 1 && 'border-l',
                    slot.row > 1 && 'border-t',
                    state === 'waiting' && 'ring-1 ring-inset ring-warning/60',
                  )}
                  style={{ gridColumn: slot.col, gridRow: `${slot.row} / span ${slot.rowSpan}` }}
                  onMouseDown={() => {
                    focusedPaneRef.current = paneId;
                  }}
                >
                  {showPaneHeaders && (
                    <AgentPaneHeader
                      title={pane?.spec ? (pane.spec.callsign ?? pane.spec.name) : displayTitle(active)}
                      state={state}
                      color={pane ? pane.spec?.color : active.color}
                      icon={pane ? pane.spec?.icon : active.icon}
                      avatar={pane ? pane.spec?.avatar : active.avatar}
                      commandId={pane ? pane.spec?.commandId : active.commandId}
                      onClose={pane ? () => closeAgentPane(active.id, pane.id) : undefined}
                    />
                  )}
                  <div data-pane-body className="relative min-h-0 min-w-0 flex-1" />
                </div>
              );
            })}
          </div>
        </div>
        )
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
                <span className="block truncate text-sm font-medium text-foreground">
                  {recent.customName || recent.name}
                </span>
                <RepoBadge repoPath={recent.repoPath} />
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
            disabled={!launchPath}
            onClick={() => openAgentsShell(launchPath)}
          >
            <SquareTerminal className="size-3.5" /> New terminal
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
        <AgentSessionMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={menu.kind === 'terminal' ? terminalMenuEntries(menu) : tabMenuEntries(menu.tabId)}
        />
      )}
    </div>
  );
}
