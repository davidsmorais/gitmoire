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
  THEMES,
  applyAccent,
  applyTheme,
  contrastForegroundHsl,
  hexToHslTriplet,
  themeBase,
  useSettings,
} from '@/features/settings/store';

describe('Dark Magic themes', () => {
  beforeEach(() => {
    mockClassList.clear();
    mockStyle.clear();
  });

  it('contains the 9 themes from dark-magic-themes', () => {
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
    expect(mockStyle.getPropertyValue('--primary-foreground')).toBe('0 0% 100%');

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
