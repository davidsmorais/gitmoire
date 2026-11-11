import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

function makeMemoryStorage(seed: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

class MockStyle {
  private props = new Map<string, string>();
  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }
  removeProperty(name: string) {
    this.props.delete(name);
  }
  getPropertyValue(name: string) {
    return this.props.get(name) ?? '';
  }
}

function stubBrowser(storage: unknown, mockStyle: unknown) {
  vi.stubGlobal('window', {
    localStorage: storage,
    matchMedia: () => ({ matches: false }),
  });
  vi.stubGlobal('document', {
    documentElement: { classList: { toggle() {}, remove() {}, add() {} }, style: mockStyle },
  });
  vi.stubGlobal('localStorage', storage);
}

describe('agent commands', () => {
  beforeAll(async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    await import('@/features/settings/store');
    vi.unstubAllGlobals();
  }, 60_000);

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('sanitizes entries, dropping blanks and non-string args', async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    const { sanitizeAgentCommands } = await import('@/features/settings/store');
    const result = sanitizeAgentCommands([
      { id: 'a', name: 'Claude', program: 'claude', args: ['--x', 5, 'y'], color: '#D97757', icon: '✳️', shortcut: 'alt+shift+1' },
      { name: 'no program', program: '   ', args: [] },
      'nope',
      { program: '/bin/htop' },
      { id: 'b', name: 'Bad style', program: 'x', args: [], color: 'red', icon: '', shortcut: 'ctrl+q' },
    ]);
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ id: 'a', name: 'Claude', program: 'claude', args: ['--x', 'y'], color: '#D97757', icon: '✳️', shortcut: 'alt+shift+1' });
    expect(result[1].program).toBe('/bin/htop');
    expect(result[1].name).toBe('');
    expect(result[1].color).toBe('');
    expect(result[1].icon).toBe('');
    expect(result[1].shortcut).toBe('');
    expect(typeof result[1].id).toBe('string');
    expect(result[2]).toMatchObject({ color: '', icon: '', shortcut: '' });
  });

  it('splits a command line into program and args', async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    const { splitCommandLine } = await import('@/features/settings/store');
    expect(splitCommandLine('  my-agent   --flag  value ')).toEqual(['my-agent', '--flag', 'value']);
    expect(splitCommandLine('   ')).toEqual([]);
  });

  it('restores and persists agent commands', async () => {
    const storage = makeMemoryStorage({
      'gitmoire-settings': JSON.stringify({
        version: 0,
        state: { agentCommands: [{ id: 'x', name: 'Htop', program: 'htop', args: [] }] },
      }),
    });
    stubBrowser(storage, new MockStyle());
    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();
    expect(useSettings.getState().agentCommands).toEqual([
      { id: 'x', name: 'Htop', program: 'htop', args: [], color: '', icon: '', shortcut: '' },
    ]);

    useSettings.getState().addAgentCommand({ name: 'Vim', program: 'vim', args: [] });
    const raw = storage.getItem('gitmoire-settings');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).state.agentCommands).toHaveLength(2);
  });

  it('sanitizes built-in agent overrides, dropping blanks and bad shortcuts', async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    const { sanitizeBuiltinAgentOverrides } = await import('@/features/settings/store');
    const result = sanitizeBuiltinAgentOverrides({
      claude: { color: '#D97757', icon: '✳️', shortcut: 'ctrl+shift+1' },
      cursor: { color: 'red', icon: '', shortcut: 'ctrl+q' },
      empty: { color: '', icon: '', shortcut: '' },
    });
    expect(result).toEqual({
      claude: { color: '#D97757', icon: '✳️', shortcut: 'alt+shift+1' },
    });
  });

  it('resolves built-in agent style with overrides', async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    const { resolveAgentStyle, styleForAgent } = await import('@/features/agents/agentStyle');
    expect(styleForAgent('cursor').color).toBe('#3B82F6');
    expect(resolveAgentStyle('cursor', { color: '#FFFFFF', icon: '' }).color).toBe('#FFFFFF');
    expect(resolveAgentStyle('cursor', { color: '', icon: '' }).icon).toBe(
      styleForAgent('cursor').icon,
    );
  });
});
