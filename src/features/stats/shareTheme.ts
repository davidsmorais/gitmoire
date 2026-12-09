import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { THEMES, themeBase, type Theme } from '@/features/settings/store';

const hexToHslRaw = (hex: string): [number, number, number] => {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, light * 100];
  const sat = delta / (1 - Math.abs(2 * light - 1));
  const hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return [(hue * 60 + 360) % 360, sat * 100, light * 100];
};

const rawHsl = ([h, s, l]: [number, number, number]) => `${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%`;

export const APP_THEME = 'app';
export type ShareTheme = Theme | typeof APP_THEME;

export const SHARE_THEMES = THEMES;

export const isShareTheme = (value: unknown): value is ShareTheme =>
  value === APP_THEME || SHARE_THEMES.some((theme) => theme.id === value);

interface ShareThemeState {
  theme: ShareTheme;
  setTheme: (theme: ShareTheme) => void;
}

export const useShareTheme = create<ShareThemeState>()(
  persist(
    (set) => ({
      theme: APP_THEME,
      setTheme: (theme) => set({ theme: isShareTheme(theme) ? theme : APP_THEME }),
    }),
    { name: 'gitmoire.shareTheme' },
  ),
);

export const readThemeTokens = <T>(theme: ShareTheme | null | undefined, read: (style: CSSStyleDeclaration) => T): T => {
  if (!theme || theme === APP_THEME || !SHARE_THEMES.some((entry) => entry.id === theme)) {
    return read(getComputedStyle(document.documentElement));
  }
  const probe = document.createElement('div');
  probe.className = `${themeBase(theme)} theme-${theme}`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    return read(getComputedStyle(probe));
  } finally {
    probe.remove();
  }
};

export interface ThemeAccents {
  accent: string;
  glow: string;
  gold: string;
  lanes: string[];
}

export const themeAccents = (theme: ShareTheme | null | undefined, laneCount = 10): ThemeAccents | null => {
  const meta = theme && theme !== APP_THEME ? SHARE_THEMES.find((entry) => entry.id === theme) : null;
  if (!meta) return null;
  const dots = meta.swatch.dots.map(hexToHslRaw);
  const lanes = Array.from({ length: laneCount }, (_, i) => {
    const [h, s, l] = dots[i % dots.length];
    return rawHsl([(h + Math.floor(i / dots.length) * 38) % 360, s, l]);
  });
  return { accent: rawHsl(dots[0]), glow: rawHsl(dots[1]), gold: rawHsl(dots[2]), lanes };
};
