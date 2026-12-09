import type { ReplayPalette } from './draw';
import { readThemeTokens, themeAccents, type ShareTheme } from '@/features/stats/shareTheme';

const LANE_COUNT = 10;

export const resolveReplayPalette = (theme: ShareTheme): ReplayPalette => {
  const themed = themeAccents(theme, LANE_COUNT);
  return readThemeTokens(theme, (style) => {
    const read = (name: string) => style.getPropertyValue(name).trim();
    return {
      background: read('--background'),
      foreground: read('--foreground'),
      muted: read('--muted-foreground'),
      accent: themed?.accent ?? read('--graph-0'),
      glow: themed?.glow ?? read('--graph-7'),
      gold: themed?.gold ?? read('--graph-6'),
      lanes: themed?.lanes ?? Array.from({ length: LANE_COUNT }, (_, i) => read(`--graph-${i}`)),
      fontSans: read('--font-sans'),
      fontMono: read('--font-mono'),
    };
  });
};
