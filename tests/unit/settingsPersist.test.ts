import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace";
const SYSTEM = 'system-ui, -apple-system, sans-serif';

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

describe('settings persist', () => {
  beforeAll(async () => {
    stubBrowser(makeMemoryStorage(), new MockStyle());
    await import('@/features/settings/store');
    vi.unstubAllGlobals();
  }, 60_000);

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('restores a persisted Mono interface font and applies it to --font-sans', async () => {
    const storage = makeMemoryStorage({
      'gitmoire-settings': JSON.stringify({
        version: 0,
        state: { interfaceFont: MONO, theme: 'dark-magic' },
      }),
    });
    const mockStyle = new MockStyle();
    stubBrowser(storage, mockStyle);

    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();

    expect(useSettings.getState().interfaceFont).toBe(MONO);
    expect(mockStyle.getPropertyValue('--font-sans')).toBe(MONO);
  });

  it('writes the Mono selection to storage when set', async () => {
    const storage = makeMemoryStorage();
    stubBrowser(storage, new MockStyle());

    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();
    useSettings.getState().setInterfaceFont(MONO);

    const raw = storage.getItem('gitmoire-settings');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).state.interfaceFont).toBe(MONO);
  });

  it('heals a poisoned aiProfiles:null blob without losing the font', async () => {
    const storage = makeMemoryStorage({
      'gitmoire-settings': JSON.stringify({
        version: 0,
        state: { interfaceFont: MONO, theme: 'dark-magic-tokyo', aiProfiles: null },
      }),
    });
    const mockStyle = new MockStyle();
    stubBrowser(storage, mockStyle);

    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();

    expect(useSettings.getState().interfaceFont).toBe(MONO);
    const aiProfiles = useSettings.getState().aiProfiles;
    expect(aiProfiles).not.toBeNull();
    expect(typeof aiProfiles).toBe('object');
    expect(mockStyle.getPropertyValue('--font-sans')).toBe(MONO);

    useSettings.getState().setInterfaceFont(SYSTEM);
    const raw = storage.getItem('gitmoire-settings');
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.state.interfaceFont).toBe(SYSTEM);
    expect(parsed.state.aiProfiles).not.toBeNull();
    expect(typeof parsed.state.aiProfiles).toBe('object');
  });

  it('restores persisted terminal font, interface size and root font size', async () => {
    const storage = makeMemoryStorage({
      'gitmoire-settings': JSON.stringify({
        version: 0,
        state: {
          interfaceFont: SYSTEM,
          terminalFont: MONO,
          interfaceFontSize: 18,
          theme: 'dark-magic',
        },
      }),
    });
    const mockStyle = new MockStyle();
    (mockStyle as unknown as Record<string, unknown>).fontSize = '';
    const documentElement = {
      classList: { toggle() {}, remove() {}, add() {} },
      style: mockStyle,
    };
    vi.stubGlobal('window', {
      localStorage: storage,
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal('document', { documentElement });
    vi.stubGlobal('localStorage', storage);

    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();

    expect(useSettings.getState().terminalFont).toBe(MONO);
    expect(useSettings.getState().interfaceFontSize).toBe(18);
    expect(mockStyle.getPropertyValue('--font-mono')).toBe(MONO);
    expect((documentElement.style as unknown as Record<string, unknown>).fontSize).toBe('18px');
  });

  it('heals non-string fonts and a non-numeric size back to defaults', async () => {
    const storage = makeMemoryStorage({
      'gitmoire-settings': JSON.stringify({
        version: 0,
        state: {
          interfaceFont: 123,
          terminalFont: { family: 'Mono' },
          interfaceFontSize: 'huge',
          theme: 'dark-magic',
        },
      }),
    });
    const mockStyle = new MockStyle();
    stubBrowser(storage, mockStyle);

    const {
      useSettings,
      DEFAULT_INTERFACE_FONT,
      DEFAULT_TERMINAL_FONT,
      INTERFACE_FONT_SIZE_DEFAULT,
    } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();

    expect(useSettings.getState().interfaceFont).toBe(DEFAULT_INTERFACE_FONT);
    expect(useSettings.getState().terminalFont).toBe(DEFAULT_TERMINAL_FONT);
    expect(useSettings.getState().interfaceFontSize).toBe(INTERFACE_FONT_SIZE_DEFAULT);
    expect(mockStyle.getPropertyValue('--font-sans')).toBe(DEFAULT_INTERFACE_FONT);
    expect(mockStyle.getPropertyValue('--font-mono')).toBe(DEFAULT_TERMINAL_FONT);
  });

  it('keeps persisting when aiProfiles is null in memory', async () => {
    const storage = makeMemoryStorage();
    stubBrowser(storage, new MockStyle());

    const { useSettings } = await import('@/features/settings/store');
    await useSettings.persist.rehydrate();
    useSettings.setState({ aiProfiles: null as unknown as undefined });
    expect(() => useSettings.getState().setInterfaceFont(MONO)).not.toThrow();

    const raw = storage.getItem('gitmoire-settings');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).state.interfaceFont).toBe(MONO);
  });
});
