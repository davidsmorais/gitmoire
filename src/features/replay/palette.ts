import type { ReplayPalette } from './draw';

const LANE_COUNT = 10;

export function resolveReplayPalette(): ReplayPalette {
  const probe = document.createElement('div');
  probe.className = 'dark';
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const read = (name: string) => style.getPropertyValue(name).trim();
  const palette: ReplayPalette = {
    background: read('--background'),
    foreground: read('--foreground'),
    muted: read('--muted-foreground'),
    accent: read('--graph-0'),
    glow: read('--graph-7'),
    gold: read('--graph-6'),
    lanes: Array.from({ length: LANE_COUNT }, (_, i) => read(`--graph-${i}`)),
    fontSans: read('--font-sans'),
    fontMono: read('--font-mono'),
  };
  probe.remove();
  return palette;
}
