import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ALT_EXIT = '\x1b[?1049l';

const EPILOGUE = `${ALT_EXIT}Run opencode to use 2.0.21\n`;

const EPILOGUE_NO_SEQ = 'Run opencode to use 2.0.21\n';

type Listener = (payload: unknown) => void;

const eventListeners = vi.hoisted(() => new Map<string, Set<Listener>>());

const ipcMock = vi.hoisted(() => ({
  termCreate: vi.fn(),
  termWrite: vi.fn(),
  termKill: vi.fn(),
  termResize: vi.fn(),
  orchestraInstallOpenCodePlugin: vi.fn(),
  orchestraInstallCursorHooks: vi.fn(),
  orchestraCliEnv: vi.fn(),
}));

const markExited = vi.hoisted(() => vi.fn());
const markPaneExited = vi.hoisted(() => vi.fn());
const consumeInitialPrompt = vi.hoisted(() => vi.fn());

let nextTermId = 1;

vi.mock('@/core/ipc', () => ({
  isTauri: () => true,
  listen: vi.fn(async (event: string, cb: Listener) => {
    if (!eventListeners.has(event)) eventListeners.set(event, new Set());
    eventListeners.get(event)!.add(cb);
    return () => eventListeners.get(event)?.delete(cb);
  }),
  ipc: ipcMock,
}));

vi.mock('@/features/agents/store', () => ({
  useAgents: {
    getState: () => ({
      activeId: 'tab-1',
      markExited,
      markPaneExited,
      consumeInitialPrompt,
      setAutoTitle: vi.fn(),
    }),
  },
}));

vi.mock('@/features/orchestra/engine', () => ({
  handlePaneProcessExit: vi.fn(),
}));

vi.mock('@/features/agents/notify', () => ({
  raiseAgentAttention: vi.fn(),
}));

vi.mock('@/features/agents/notifyHooks', () => ({
  hookFamily: () => null,
  notifyArgsFor: () => [],
}));

import type { AgentSession } from '@/features/agents/sessions';
import { spawnAgent, type AgentSpawnSpec } from '@/features/agents/agentSpawn';
import {
  blockOpenCodeRestartLoop,
  OPENCODE_EXIT_EPILOGUE_GRACE_MS,
  OPENCODE_QUICK_EXIT_AFTER_RESTART_MS,
} from '@/features/agents/opencodeSelfUpdate';
import { raiseAgentAttention } from '@/features/agents/notify';

function emit(event: string, payload: unknown): void {
  eventListeners.get(event)?.forEach((cb) => cb(payload));
}

function mockTerminal() {
  const writes: string[] = [];
  const bellHandlers: Array<() => void> = [];
  const resizeHandlers: Array<(size: { cols: number; rows: number }) => void> = [];
  const terminal = {
    cols: 80,
    rows: 24,
    writeln: (line: string) => writes.push(line),
    write: (chunk: string) => writes.push(chunk),
    onBell: (cb: () => void) => {
      bellHandlers.push(cb);
    },
    onTitleChange: (_cb: (title: string) => void) => {},
    onResize: (cb: (size: { cols: number; rows: number }) => void) => {
      resizeHandlers.push(cb);
    },
    ringBell: () => bellHandlers.forEach((fn) => fn()),
    resize: (cols: number, rows: number) =>
      resizeHandlers.forEach((fn) => fn({ cols, rows })),
  };
  return { terminal, writes, bellHandlers, resizeHandlers };
}

function makeSession(terminal: ReturnType<typeof mockTerminal>['terminal']): AgentSession {
  return {
    terminal: terminal as unknown as AgentSession['terminal'],
    fit: {} as AgentSession['fit'],
    container: { remove: vi.fn() } as unknown as HTMLDivElement,
    variant: 'agent',
    termId: null,
    unlisteners: [],
    killed: false,
    exited: false,
    opened: true,
    send: null,
    pendingInput: [],
    repoPath: '/repo',
  };
}

const tab: AgentSpawnSpec = {
  tabId: 'tab-1',
  paneId: null,
  name: 'OpenCode',
  program: 'opencode',
  args: ['--model', 'test'],
  env: { GITMOIRE_AGENT: '1', GITMOIRE_RUN: 'run-1' },
  initialPrompt: 'hello agent',
};

const tabNoPrompt: AgentSpawnSpec = { ...tab, initialPrompt: undefined };

const claudeTab: AgentSpawnSpec = {
  tabId: 'tab-1',
  paneId: null,
  name: 'Claude',
  program: 'claude',
  args: [],
  env: undefined,
  initialPrompt: undefined,
};

async function spawnReady(
  session: AgentSession,
  repoPath: string,
  spec: AgentSpawnSpec,
): Promise<void> {
  spawnAgent(session, repoPath, spec);
  await vi.waitFor(() => expect(session.termId).not.toBeNull());
}

beforeEach(() => {
  vi.clearAllMocks();
  eventListeners.clear();
  nextTermId = 1;
  vi.stubGlobal('window', {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms ?? 0),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  });
  ipcMock.termCreate.mockImplementation(async () => nextTermId++);
  ipcMock.termKill.mockResolvedValue(undefined);
  ipcMock.termResize.mockResolvedValue(undefined);
  ipcMock.termWrite.mockResolvedValue(undefined);
  ipcMock.orchestraInstallOpenCodePlugin.mockResolvedValue(undefined);
  ipcMock.orchestraInstallCursorHooks.mockResolvedValue(undefined);
  ipcMock.orchestraCliEnv.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('agentSpawn OpenCode lifecycle', () => {
  it('restarts on self-update exit with same spawn spec and without the prompt', async () => {
    const { terminal, writes } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tab);
    expect(session.termId).toBe(1);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    const secondCall = ipcMock.termCreate.mock.calls[1];
    expect(secondCall[0]).toBe('/repo');
    expect(secondCall[3]).toBe('opencode');
    expect(secondCall[4]).toEqual(['--model', 'test']);
    expect(secondCall[5]).toEqual(tab.env);
    expect(ipcMock.termWrite).not.toHaveBeenCalledWith(expect.anything(), 'hello agent');
    expect(writes.some((w) => w.includes('[OpenCode updated, restarting]'))).toBe(true);
    expect(markExited).not.toHaveBeenCalled();
  });

  it('restarts when no alternate-screen sequences appear but the epilogue is in the tail', async () => {
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE_NO_SEQ });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    expect(markExited).not.toHaveBeenCalled();
  });

  it('still restarts when exit arrives before the epilogue chunk', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-exit-1', {});
    emit('term-data-1', { data: EPILOGUE });
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS);
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    expect(markExited).not.toHaveBeenCalled();
  });

  it('marks exited once on a normal quit without restart', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: `${ALT_EXIT}goodbye\n` });
    emit('term-exit-1', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
    expect(ipcMock.termKill).not.toHaveBeenCalled();
  });

  it('does not restart when TUI chat mentioned the epilogue then quits normally', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: 'Run opencode to use 2.0\n' });
    emit('term-data-1', { data: `${ALT_EXIT}Session over\n` });
    emit('term-exit-1', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
  });

  it('marks exited when a restart spawn fails', async () => {
    ipcMock.termCreate.mockResolvedValueOnce(1).mockRejectedValueOnce(new Error('spawn denied'));
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(2);
  });

  it('does not mark exited on first-launch spawn failure', async () => {
    ipcMock.termCreate.mockRejectedValueOnce(new Error('spawn denied'));
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    spawnAgent(session, '/repo', tabNoPrompt);
    await vi.waitFor(() => expect(session.exited).toBe(true));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
    expect(markExited).not.toHaveBeenCalled();
  });

  it('cancels grace and leaves a single process when the tab is killed during wait', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-exit-1', {});
    session.killed = true;
    for (const fn of session.unlisteners) fn();
    session.unlisteners = [];
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
    expect(markExited).not.toHaveBeenCalled();
  });

  it('fires one bell handler after a restart', async () => {
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    vi.mocked(raiseAgentAttention).mockClear();
    terminal.ringBell();
    expect(raiseAgentAttention).toHaveBeenCalledTimes(1);
  });

  it('resizes only the active PTY after a restart', async () => {
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(session.termId).toBe(2));
    ipcMock.termResize.mockClear();
    terminal.resize(100, 40);
    expect(ipcMock.termResize).toHaveBeenCalledTimes(1);
    expect(ipcMock.termResize).toHaveBeenCalledWith(2, 100, 40);
  });

  it('blocks a quick second self-update exit in the same session', async () => {
    vi.useFakeTimers();
    const now = 5_000;
    vi.setSystemTime(now);
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    expect(blockOpenCodeRestartLoop({ restartedAt: now }, now + 500)).toBe(true);

    emit('term-data-2', { data: EPILOGUE });
    emit('term-exit-2', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(2);
  });

  it('restarts again when a second self-update exit follows after the quick-exit window', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    const startedAt = Date.now();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', tabNoPrompt);
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));

    vi.advanceTimersByTime(OPENCODE_QUICK_EXIT_AFTER_RESTART_MS + 100);
    expect(blockOpenCodeRestartLoop({ restartedAt: startedAt }, Date.now())).toBe(false);

    emit('term-data-2', { data: EPILOGUE });
    emit('term-exit-2', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS);
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(3));
    expect(markExited).not.toHaveBeenCalled();
  });
});

describe('agentSpawn other agents', () => {
  it('keeps the PTY listener through exit so late term-data still reaches the terminal', async () => {
    const { terminal, writes } = mockTerminal();
    const session = makeSession(terminal);
    await spawnReady(session, '/repo', claudeTab);
    emit('term-exit-1', {});
    emit('term-data-1', { data: 'goodbye\n' });
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(writes.join('')).toContain('goodbye\n');
    expect(ipcMock.termKill).not.toHaveBeenCalled();
    expect(session.termId).toBe(1);
    expect(session.unlisteners.length).toBeGreaterThan(0);
  });
});
