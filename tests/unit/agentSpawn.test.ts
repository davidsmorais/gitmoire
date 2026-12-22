import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ALT_EXIT = '\x1b[?1049l';
const EPILOGUE = `${ALT_EXIT}Run opencode to use 2.0.21\n`;

type Listener = (payload: unknown) => void;

const eventListeners = new Map<string, Set<Listener>>();

const ipcMock = {
  termCreate: vi.fn(),
  termWrite: vi.fn(),
  termKill: vi.fn(),
  termResize: vi.fn(),
  orchestraInstallOpenCodePlugin: vi.fn(),
  orchestraInstallCursorHooks: vi.fn(),
  orchestraCliEnv: vi.fn(),
};

const markExited = vi.fn();
const markPaneExited = vi.fn();
const consumeInitialPrompt = vi.fn();

let nextTermId = 1;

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
import {
  startAgentProcessForTest,
  type AgentSpawnSpec,
} from '@/features/agents/agentSpawn';
import {
  resetAgentSpawnBridgeForTests,
  setAgentSpawnBridgeForTests,
} from '@/features/agents/agentSpawnBridge';
import {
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
  setAgentSpawnBridgeForTests({
    ipc: ipcMock as unknown as typeof import('@/core/ipc').ipc,
    isTauri: () => true,
    listen: async (event: string, cb: Listener) => {
      if (!eventListeners.has(event)) eventListeners.set(event, new Set());
      eventListeners.get(event)!.add(cb);
      return () => eventListeners.get(event)?.delete(cb);
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAgentSpawnBridgeForTests();
});

describe('agentSpawn OpenCode lifecycle', () => {
  it('restarts on self-update exit with same spawn spec and without the prompt', async () => {
    const { terminal, writes } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tab, { deliverInitialPrompt: true });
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

  it('still restarts when exit arrives before the epilogue chunk', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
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
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    emit('term-data-1', { data: `${ALT_EXIT}goodbye\n` });
    emit('term-exit-1', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
  });

  it('does not restart when TUI chat mentioned the epilogue then quits normally', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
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
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(2);
  });

  it('does not mark exited on first-launch spawn failure', async () => {
    ipcMock.termCreate.mockRejectedValueOnce(new Error('spawn denied'));
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    await vi.waitFor(() => expect(session.exited).toBe(true));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(1);
    expect(markExited).not.toHaveBeenCalled();
  });

  it('cancels grace and leaves a single process when the tab is killed during wait', async () => {
    vi.useFakeTimers();
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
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
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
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
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(session.termId).toBe(2));
    ipcMock.termResize.mockClear();
    terminal.resize(100, 40);
    expect(ipcMock.termResize).toHaveBeenCalledTimes(1);
    expect(ipcMock.termResize).toHaveBeenCalledWith(2, 100, 40);
  });

  it('restarts again on a later self-update but not on a quick re-exit', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    vi.setSystemTime(now);
    const { terminal } = mockTerminal();
    const session = makeSession(terminal);
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    emit('term-data-1', { data: EPILOGUE });
    emit('term-exit-1', {});
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));

    emit('term-exit-2', {});
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS + 10);
    await vi.waitFor(() => expect(markExited).toHaveBeenCalledTimes(1));
    expect(ipcMock.termCreate).toHaveBeenCalledTimes(2);

    markExited.mockClear();
    ipcMock.termCreate.mockClear();
    nextTermId = 3;
    await startAgentProcessForTest(session, '/repo', tabNoPrompt, { deliverInitialPrompt: true });
    emit('term-data-3', { data: EPILOGUE });
    emit('term-exit-3', {});
    vi.setSystemTime(now + OPENCODE_QUICK_EXIT_AFTER_RESTART_MS + 100);
    await vi.advanceTimersByTimeAsync(OPENCODE_EXIT_EPILOGUE_GRACE_MS);
    await vi.waitFor(() => expect(ipcMock.termCreate).toHaveBeenCalledTimes(2));
    expect(markExited).not.toHaveBeenCalled();
  });
});