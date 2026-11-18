import { beforeEach, describe, expect, it } from 'vitest';

class MockClassList {
  private classes = new Set<string>();

  add(...tokens: string[]) {
    for (const t of tokens) this.classes.add(t);
  }

  remove(...tokens: string[]) {
    for (const t of tokens) this.classes.delete(t);
  }

  toggle(token: string, force?: boolean) {
    if (force !== undefined) {
      if (force) this.classes.add(token);
      else this.classes.delete(token);
      return force;
    }
    if (this.classes.has(token)) {
      this.classes.delete(token);
      return false;
    }
    this.classes.add(token);
    return true;
  }

  contains(token: string) {
    return this.classes.has(token);
  }

  clear() {
    this.classes.clear();
  }

  [Symbol.iterator]() {
    return this.classes.values();
  }
}

class MockStyle {
  private props = new Map<string, string>();
  cssText = '';

  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }

  removeProperty(name: string) {
    this.props.delete(name);
  }

  getPropertyValue(name: string) {
    return this.props.get(name) ?? '';
  }

  clear() {
    this.props.clear();
    this.cssText = '';
  }
}

const mockClassList = new MockClassList();
const mockStyle = new MockStyle();

if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: {
      classList: mockClassList,
      style: mockStyle,
      className: '',
    },
  };
}

import {
  DEFAULT_TERMINAL_FONT,
  STARTUP_TARGETS,
  THEMES,
  accentContrastPair,
  applyAccent,
  applyTheme,
  contrastForegroundHsl,
  contrastRatio,
  effectiveLogoAccentLockFor,
  hexToHslTriplet,
  partializeSettings,
  resolveEffectiveAccent,
  sanitizeLogoAccentOverrides,
  setAccentContext,
  themeBase,
  useSettings,
} from '@/features/settings/store';
import { hslToHex } from '@/features/settings/logoAccent';
import { hexToGraphHsl } from '@/features/settings/graphColors';
import { syncRepoGraphPalette, syncRepoLogoAccent } from '@/app/App';
import { shiftHexHue, worktreeHueFor } from '@darkmagicstudios/core';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Dark Magic themes', () => {
  beforeEach(() => {
    mockClassList.clear();
    mockStyle.clear();
  });

  it('contains the 15 built-in themes', () => {
    const expectedIds = [
      'dark-magic',
      'dark-magic-light',
      'dark-magic-night',
      'dark-magic-nord',
      'dark-magic-dracula',
      'dark-magic-frankenstein',
      'dark-magic-tokyo',
      'dark-magic-midnight',
      'dark-magic-oled',
      'dark-magic-grimoire',
      'dark-magic-moonmilk',
      'dark-magic-kraken',
      'dark-magic-phosphor',
      'dark-magic-magenta',
      'dark-magic-synthwave',
    ];
    expect(THEMES.map((t) => t.id)).toEqual(expectedIds);
  });

  it('determines the correct theme base for dark and light variants', () => {
    expect(themeBase('dark-magic')).toBe('dark');
    expect(themeBase('dark-magic-light')).toBe('light');
    expect(themeBase('dark-magic-night')).toBe('dark');
    expect(themeBase('dark-magic-nord')).toBe('dark');
    expect(themeBase('dark-magic-dracula')).toBe('dark');
    expect(themeBase('dark-magic-frankenstein')).toBe('dark');
    expect(themeBase('dark-magic-tokyo')).toBe('dark');
    expect(themeBase('dark-magic-midnight')).toBe('dark');
    expect(themeBase('dark-magic-oled')).toBe('dark');
    expect(themeBase('dark-magic-grimoire')).toBe('light');
    expect(themeBase('dark-magic-moonmilk')).toBe('light');
    expect(themeBase('dark-magic-kraken')).toBe('dark');
    expect(themeBase('dark-magic-phosphor')).toBe('dark');
    expect(themeBase('dark-magic-magenta')).toBe('dark');
    expect(themeBase('dark-magic-synthwave')).toBe('dark');
  });

  it('applies theme classes to document element', () => {
    applyTheme('dark-magic');
    expect(mockClassList.contains('dark')).toBe(true);
    expect(mockClassList.contains('light')).toBe(false);
    expect(mockClassList.contains('theme-dark-magic')).toBe(true);

    applyTheme('dark-magic-light');
    expect(mockClassList.contains('dark')).toBe(false);
    expect(mockClassList.contains('light')).toBe(true);
    expect(mockClassList.contains('theme-dark-magic-light')).toBe(true);
    expect(mockClassList.contains('theme-dark-magic')).toBe(false);
  });
});

describe('custom accent color', () => {
  beforeEach(() => {
    mockClassList.clear();
    mockStyle.clear();
  });

  it('converts hex to hsl triplets correctly', () => {
    expect(hexToHslTriplet('#8C15F9')).toBe('271.3 95% 52.9%');
    expect(hexToHslTriplet('#000000')).toBe('0 0% 0%');
    expect(hexToHslTriplet('#ffffff')).toBe('0 0% 100%');
    expect(hexToHslTriplet('#f00')).toBe('0 100% 50%');
    expect(hexToHslTriplet('invalid')).toBeNull();
  });

  it('determines contrast foreground correctly', () => {
    expect(contrastForegroundHsl('#000000')).toBe('0 0% 100%');
    expect(contrastForegroundHsl('#ffffff')).toBe('0 0% 10%');
    expect(contrastForegroundHsl('#ffff00')).toBe('0 0% 10%');
    expect(contrastForegroundHsl('#1a1a24')).toBe('0 0% 100%');
  });

  it('applies preset accent and custom accent styles', () => {
    applyAccent('jade');
    expect(mockClassList.contains('accent-jade')).toBe(true);
    expect(mockStyle.getPropertyValue('--primary')).toBe('');

    applyAccent('#ff0055');
    expect(mockClassList.contains('accent-jade')).toBe(false);
    expect(mockStyle.getPropertyValue('--primary')).not.toBe('');
    expect(mockStyle.getPropertyValue('--primary-foreground')).toBe('0 0% 10%');

    applyAccent('purple');
    expect(mockStyle.getPropertyValue('--primary')).toBe('');
    expect(mockClassList.contains('accent-purple')).toBe(false);
  });

  it('manages custom accents list in settings store', () => {
    const s = useSettings.getState();
    s.addCustomAccent('#123456');
    expect(useSettings.getState().customAccents).toContain('#123456');
    expect(useSettings.getState().accent).toBe('#123456');

    s.removeCustomAccent('#123456');
    expect(useSettings.getState().customAccents).not.toContain('#123456');
    expect(useSettings.getState().accent).toBe('purple');
  });
});

describe('logo accent contrast', () => {
  const clampExtremes = [
    { base: 'dark', lightness: [0.45, 0.62] },
    { base: 'light', lightness: [0.34, 0.46] },
  ];

  it('keeps primary and foreground at or above 4.5:1 across the clamp extremes', () => {
    for (const extreme of clampExtremes) {
      for (let hue = 0; hue < 360; hue += 15) {
        for (const saturation of [0.55, 0.85]) {
          for (const lightness of extreme.lightness) {
            const hex = hslToHex(hue, saturation, lightness);
            const pair = accentContrastPair(hex);
            expect(pair).not.toBeNull();
            if (!pair) continue;
            expect(contrastRatio(pair.primary, pair.foregroundHex)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it('picks the foreground with the higher WCAG contrast ratio', () => {
    expect(contrastForegroundHsl('#000000')).toBe('0 0% 100%');
    expect(contrastForegroundHsl('#ffffff')).toBe('0 0% 10%');
  });
});

describe('terminal font setting', () => {
  it('has JetBrains Mono as default', () => {
    expect(DEFAULT_TERMINAL_FONT).toBe("'JetBrains Mono', monospace");
  });

  it('updates terminalFont in store', () => {
    useSettings.getState().setTerminalFont("'Fira Code', monospace");
    expect(useSettings.getState().terminalFont).toBe("'Fira Code', monospace");

    useSettings.getState().setTerminalFont(DEFAULT_TERMINAL_FONT);
    expect(useSettings.getState().terminalFont).toBe(DEFAULT_TERMINAL_FONT);
  });
});

describe('startup target setting', () => {
  it('offers home and last-opened-repository and stores the choice', () => {
    expect(STARTUP_TARGETS.map((target) => target.id)).toEqual(['last', 'home']);
    useSettings.getState().setStartupTarget('home');
    expect(useSettings.getState().startupTarget).toBe('home');
    useSettings.getState().setStartupTarget('last');
    expect(useSettings.getState().startupTarget).toBe('last');
  });
});

describe('terminal copy on select', () => {
  it('defaults off and toggles in the store', () => {
    useSettings.setState({ terminalCopyOnSelect: false });
    expect(useSettings.getState().terminalCopyOnSelect).toBe(false);
    useSettings.getState().setTerminalCopyOnSelect(true);
    expect(useSettings.getState().terminalCopyOnSelect).toBe(true);
    useSettings.getState().setTerminalCopyOnSelect(false);
    expect(useSettings.getState().terminalCopyOnSelect).toBe(false);
  });
});

describe('agent terminal appearance', () => {
  it('defaults copy-from-terminal off and toggles independently of the dock terminal', () => {
    useSettings.setState({ terminalCopyOnSelect: true, agentTerminalCopyOnSelect: false });
    expect(useSettings.getState().agentTerminalCopyOnSelect).toBe(false);
    useSettings.getState().setAgentTerminalCopyOnSelect(true);
    expect(useSettings.getState().agentTerminalCopyOnSelect).toBe(true);
    expect(useSettings.getState().terminalCopyOnSelect).toBe(true);
  });

  it('stores and clears agent terminal wallpaper data urls', () => {
    useSettings.getState().setAgentTerminalWallpaperDataUrl('not-an-image');
    expect(useSettings.getState().agentTerminalWallpaperDataUrl).toBe('');
    const sample = 'data:image/png;base64,abcd';
    useSettings.getState().setAgentTerminalWallpaperDataUrl(sample);
    expect(useSettings.getState().agentTerminalWallpaperDataUrl).toBe(sample);
    useSettings.getState().setAgentTerminalWallpaperOpacity(0.2);
    expect(useSettings.getState().agentTerminalWallpaperOpacity).toBe(0.2);
    useSettings.getState().setAgentTerminalWallpaperBlurPx(12);
    expect(useSettings.getState().agentTerminalWallpaperBlurPx).toBe(12);
  });
});

describe('omarchy wallpaper mirror flag', () => {
  it('toggles on and rejects non-boolean values', () => {
    useSettings.getState().setOmarchyWallpaperMirror(true);
    expect(useSettings.getState().omarchyWallpaperMirror).toBe(true);
    useSettings.getState().setOmarchyWallpaperMirror('yes' as unknown as boolean);
    expect(useSettings.getState().omarchyWallpaperMirror).toBe(false);
  });

  it('keeps mirrored omarchy wallpapers out of persisted settings', () => {
    useSettings.setState({
      theme: 'omarchy',
      omarchyWallpaperMirror: true,
      terminalWallpaperDataUrl: 'data:image/png;base64,abc',
      agentTerminalWallpaperDataUrl: 'data:image/png;base64,abc',
    });
    const mirrored = partializeSettings(useSettings.getState());
    expect(mirrored.terminalWallpaperDataUrl).toBe('');
    expect(mirrored.agentTerminalWallpaperDataUrl).toBe('');
    useSettings.setState({ omarchyWallpaperMirror: false });
    const manual = partializeSettings(useSettings.getState());
    expect(manual.terminalWallpaperDataUrl).toBe('data:image/png;base64,abc');
    expect(manual.agentTerminalWallpaperDataUrl).toBe('data:image/png;base64,abc');
  });
});

describe('logo accent precedence', () => {
  it('prefers the locked logo accent over a custom accent', () => {
    expect(
      resolveEffectiveAccent({
        accent: '#123456',
        repoLogoAccent: '#8C15F9',
        hasLogo: true,
        lockEnabled: true,
      }),
    ).toBe('#8C15F9');
  });

  it('prefers the locked logo accent over a preset accent', () => {
    expect(
      resolveEffectiveAccent({
        accent: 'jade',
        repoLogoAccent: '#8C15F9',
        hasLogo: true,
        lockEnabled: true,
      }),
    ).toBe('#8C15F9');
  });

  it('uses the custom accent when the effective lock is off', () => {
    expect(
      resolveEffectiveAccent({
        accent: '#123456',
        repoLogoAccent: '#8C15F9',
        hasLogo: true,
        lockEnabled: false,
      }),
    ).toBe('#123456');
  });

  it('uses the preset accent when the repository has no logo', () => {
    expect(
      resolveEffectiveAccent({
        accent: 'crimson',
        repoLogoAccent: '#8C15F9',
        hasLogo: false,
        lockEnabled: true,
      }),
    ).toBe('crimson');
  });

  it('uses the preset accent when extraction failed', () => {
    expect(
      resolveEffectiveAccent({
        accent: 'lotus',
        repoLogoAccent: null,
        hasLogo: true,
        lockEnabled: true,
      }),
    ).toBe('lotus');
  });

  it('falls back to the brand default when nothing else applies', () => {
    expect(
      resolveEffectiveAccent({
        accent: 'purple',
        repoLogoAccent: null,
        hasLogo: false,
        lockEnabled: false,
      }),
    ).toBe('purple');
  });
});

describe('effective logo accent lock', () => {
  it('lets a per-repository override beat the global default', () => {
    expect(effectiveLogoAccentLockFor({ '/repo/a': false }, true, '/repo/a')).toBe(false);
    expect(effectiveLogoAccentLockFor({ '/repo/a': true }, false, '/repo/a')).toBe(true);
  });

  it('inherits the global default when the repository has no override', () => {
    expect(effectiveLogoAccentLockFor({}, true, '/repo/a')).toBe(true);
    expect(effectiveLogoAccentLockFor({}, false, '/repo/b')).toBe(false);
  });

  it('uses the global default when no repository is open', () => {
    expect(effectiveLogoAccentLockFor({ '/repo/a': false }, true, null)).toBe(true);
  });
});

describe('logo accent store wiring', () => {
  beforeEach(() => {
    mockClassList.clear();
    mockStyle.clear();
    setAccentContext({ repoPath: null, hasLogo: false });
    useSettings.setState({
      accent: 'purple',
      customAccents: [],
      logoAccentLock: true,
      logoAccentLockOverrides: {},
      repoLogoAccent: null,
      repoLogoAccentPath: null,
    });
  });

  it('defaults the global lock on and keeps overrides empty', () => {
    expect(useSettings.getState().logoAccentLock).toBe(true);
    expect(useSettings.getState().logoAccentLockOverrides).toEqual({});
  });

  it('keeps only boolean values in the persisted override map', () => {
    expect(sanitizeLogoAccentOverrides({ '/repo/a': false, '/repo/b': true })).toEqual({
      '/repo/a': false,
      '/repo/b': true,
    });
    expect(
      sanitizeLogoAccentOverrides({ '/repo/a': 'yes', '/repo/b': true, '/repo/c': 1 }),
    ).toEqual({ '/repo/b': true });
    expect(sanitizeLogoAccentOverrides(null)).toEqual({});
    expect(sanitizeLogoAccentOverrides({})).toEqual({});
  });

  it('sets and clears per-repository overrides', () => {
    const s = useSettings.getState();
    s.setRepoLogoAccentLock('/repo/a', false);
    expect(useSettings.getState().effectiveLogoAccentLock('/repo/a')).toBe(false);
    expect(useSettings.getState().effectiveLogoAccentLock('/repo/b')).toBe(true);
    s.setRepoLogoAccentLock('/repo/a', null);
    expect(useSettings.getState().effectiveLogoAccentLock('/repo/a')).toBe(true);
  });

  it('applies the logo accent while locked and reverts immediately when overridden off', () => {
    setAccentContext({ repoPath: '/repo/a', hasLogo: true });
    const s = useSettings.getState();
    s.setAccent('jade');
    s.setRepoLogoAccent('#8C15F9', '/repo/a');
    s.applyEffectiveAccent();
    expect(mockStyle.getPropertyValue('--primary')).not.toBe('');
    expect(mockClassList.contains('accent-jade')).toBe(false);

    s.setRepoLogoAccentLock('/repo/a', false);
    expect(mockStyle.getPropertyValue('--primary')).toBe('');
    expect(mockClassList.contains('accent-jade')).toBe(true);
  });

  it('restores the preset accent when the logo is cleared', () => {
    setAccentContext({ repoPath: '/repo/a', hasLogo: true });
    const s = useSettings.getState();
    s.setAccent('sapphire');
    s.setRepoLogoAccent('#8C15F9', '/repo/a');
    s.applyEffectiveAccent();
    expect(mockClassList.contains('accent-sapphire')).toBe(false);

    s.setRepoLogoAccent(null, null);
    s.applyEffectiveAccent();
    expect(mockClassList.contains('accent-sapphire')).toBe(true);
  });

  it('does not bleed a previous repository logo accent into a new repository', () => {
    setAccentContext({ repoPath: '/repo/a', hasLogo: true });
    const s = useSettings.getState();
    s.setAccent('jade');
    s.setRepoLogoAccent('#8C15F9', '/repo/a');
    s.applyEffectiveAccent();
    expect(mockStyle.getPropertyValue('--primary')).not.toBe('');

    setAccentContext({ repoPath: '/repo/b', hasLogo: true });
    s.applyEffectiveAccent();
    expect(mockStyle.getPropertyValue('--primary')).toBe('');
    expect(mockClassList.contains('accent-jade')).toBe(true);
  });

  it('shows the user accent during a slow decode, then the new logo accent, never the old hex', async () => {
    const s = useSettings.getState();
    s.setAccent('jade');
    setAccentContext({ repoPath: '/repo/a', hasLogo: true });
    s.setRepoLogoAccent('#8C15F9', '/repo/a');
    s.applyEffectiveAccent();
    const previousPrimary = mockStyle.getPropertyValue('--primary');
    expect(previousPrimary).not.toBe('');
    expect(mockClassList.contains('accent-jade')).toBe(false);

    let resolveHex: ((hex: string | null) => void) | undefined;
    const slow = new Promise<string | null>((resolve) => {
      resolveHex = resolve;
    });
    const cleanup = syncRepoLogoAccent(
      '/repo/b',
      'data:image/png;base64,logo-b',
      true,
      'dark',
      () => slow,
    );

    expect(mockStyle.getPropertyValue('--primary')).toBe('');
    expect(mockStyle.getPropertyValue('--primary')).not.toBe(previousPrimary);
    expect(mockClassList.contains('accent-jade')).toBe(true);

    resolveHex?.('#10B981');
    await slow;
    expect(mockStyle.getPropertyValue('--primary')).not.toBe('');
    expect(mockStyle.getPropertyValue('--primary')).not.toBe(previousPrimary);
    expect(mockClassList.contains('accent-jade')).toBe(false);

    cleanup();
  });
});

describe('project graph palette worktree hue', () => {
  const palette = ['#FF0000', '#00FF00', '#0000FF'];

  beforeEach(() => {
    mockStyle.clear();
    mockClassList.clear();
    useSettings.setState({
      theme: 'dark-magic',
      graphPreset: 'project',
      projectGraphPalette: null,
      projectGraphPalettePath: null,
    });
  });

  it('applies the extracted palette unchanged outside worktrees', async () => {
    setAccentContext({ repoPath: '/repo/main', hasLogo: true });
    const cleanup = syncRepoGraphPalette(
      '/repo/main',
      'data:image/png;base64,logo',
      'project',
      'dark',
      async () => palette,
    );
    await flush();
    expect(useSettings.getState().projectGraphPalette).toEqual(palette);
    expect(mockStyle.getPropertyValue('--graph-0')).toBe(hexToGraphHsl('#FF0000'));
    cleanup();
  });

  it('rotates the logo palette by the worktree hue', async () => {
    setAccentContext({ repoPath: '/repo/wt', hasLogo: true });
    const hue = worktreeHueFor('/repo/wt');
    const cleanup = syncRepoGraphPalette(
      '/repo/wt',
      'data:image/png;base64,logo',
      'project',
      'dark',
      async () => palette,
      hue,
      shiftHexHue,
    );
    await flush();
    const shifted = palette.map((hex) => shiftHexHue(hex, hue) ?? hex);
    expect(useSettings.getState().projectGraphPalette).toEqual(shifted);
    expect(mockStyle.getPropertyValue('--graph-0')).toBe(hexToGraphHsl(shifted[0]));
    expect(mockStyle.getPropertyValue('--graph-1')).toBe(hexToGraphHsl(shifted[1]));
    cleanup();
  });

  it('gives two worktrees different lanes from the same logo', async () => {
    const laneFor = async (repoPath: string): Promise<string> => {
      setAccentContext({ repoPath, hasLogo: true });
      const cleanup = syncRepoGraphPalette(
        repoPath,
        'data:image/png;base64,logo',
        'project',
        'dark',
        async () => palette,
        worktreeHueFor(repoPath),
        shiftHexHue,
      );
      await flush();
      const lane = mockStyle.getPropertyValue('--graph-0');
      cleanup();
      return lane;
    };
    const first = await laneFor('/repo/app-feature');
    const second = await laneFor('/repo/app-hotfix');
    expect(first).not.toBe('');
    expect(second).not.toBe('');
    expect(first).not.toBe(second);
  });

  it('rotates built-in presets by the worktree hue', () => {
    useSettings.setState({ graphPreset: 'gitmoire', graphHueShift: 0 });
    setAccentContext({ repoPath: '/repo/wt', hasLogo: false, worktreeHue: 120 });
    useSettings.getState().applyEffectiveGraphColors();
    const expected = shiftHexHue('#8A26ED', 120) ?? '#8A26ED';
    expect(mockStyle.getPropertyValue('--graph-0')).toBe(hexToGraphHsl(expected));
    setAccentContext({ repoPath: '/repo/main', hasLogo: false });
    useSettings.getState().applyEffectiveGraphColors();
    expect(mockStyle.getPropertyValue('--graph-0')).toBe(hexToGraphHsl('#8A26ED'));
  });

  it('adds the user hue rotation on top of the worktree hue', () => {
    useSettings.setState({ graphPreset: 'gitmoire', graphHueShift: 0 });
    setAccentContext({ repoPath: '/repo/wt', hasLogo: false, worktreeHue: 100 });
    useSettings.getState().setGraphHueShift(-40);
    const expected = shiftHexHue('#8A26ED', 60) ?? '#8A26ED';
    expect(mockStyle.getPropertyValue('--graph-0')).toBe(hexToGraphHsl(expected));
    useSettings.getState().setGraphHueShift(999);
    expect(useSettings.getState().graphHueShift).toBe(180);
    useSettings.setState({ graphHueShift: 0 });
  });
});
