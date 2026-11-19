import { ipc } from '@/core/ipc';

export interface OmarchyWallpaper {
  path: string | null;
  signature: string;
  bytes: number;
}

export interface OmarchyTheme {
  available: boolean;
  id: string | null;
  displayName: string | null;
  mode: 'dark' | 'light';
  schema: string;
  wallpaper: OmarchyWallpaper | null;
  wallpapers: OmarchyWallpaper[];
  background: string;
  foreground: string;
  accent: string;
  selection: string;
  muted: string;
  surface: string;
  surfaceRaised: string;
  surfaceOverlay: string;
  border: string;
  borderSubtle: string;
  mutedForeground: string;
  faintForeground: string;
  lightForeground: string;
  brightForeground: string;
  cursor: string;
  red: string;
  green: string;
  yellow: string;
  orange: string;
  blue: string;
  magenta: string;
  cyan: string;
  brown: string;
  hash: string;
}

export const OMARCHY_THEME_ID = 'omarchy' as const;
export const OMARCHY_ACCENT_ID = 'omarchy' as const;
export const OMARCHY_POLL_MS = 2500;

const OMARCHY_VARS = [
  '--background',
  '--surface',
  '--surface-raised',
  '--surface-overlay',
  '--border',
  '--border-subtle',
  '--foreground',
  '--muted-foreground',
  '--faint-foreground',
  '--primary',
  '--primary-foreground',
  '--danger',
  '--danger-foreground',
  '--success',
  '--info',
  '--warning',
  '--diff-add-bg',
  '--diff-del-bg',
  '--syntax-keyword',
  '--syntax-string',
  '--syntax-number',
  '--syntax-function',
  '--syntax-variable',
  '--syntax-type',
  '--glass',
  '--overlay',
] as const;

function hexChannels(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

export function omarchyHexToHsl(hex: string): string | null {
  const ch = hexChannels(hex);
  if (!ch) return null;
  const [r, g, b] = ch;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return `0 0% ${Math.round(l * 1000) / 10}%`;
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return `${Math.round(h * 10) / 10} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
}

function luminance(hex: string): number {
  const ch = hexChannels(hex);
  if (!ch) return 0;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(ch[0]) + 0.7152 * lin(ch[1]) + 0.0722 * lin(ch[2]);
}

function setVar(el: HTMLElement, name: string, hex: string, fallback: string): void {
  el.style.setProperty(name, omarchyHexToHsl(hex) ?? fallback);
}

export function applyOmarchyTheme(t: OmarchyTheme): void {
  const el = document.documentElement;
  const light = t.mode === 'light';
  const primaryFg = luminance(t.accent) > 0.45 ? '0 0% 10%' : '0 0% 100%';
  const dangerFg = '0 0% 100%';
  setVar(el, '--background', t.background, '221 39% 8%');
  setVar(el, '--surface', t.surface, '221 39% 11%');
  setVar(el, '--surface-raised', t.surfaceRaised, '220 28% 14%');
  setVar(el, '--surface-overlay', t.surfaceOverlay, '220 26% 16%');
  setVar(el, '--border', t.border, '218 20% 22%');
  setVar(el, '--border-subtle', t.borderSubtle, '219 24% 17%');
  setVar(el, '--foreground', t.foreground, '216 20% 92%');
  setVar(el, '--muted-foreground', t.mutedForeground, '218 12% 62%');
  setVar(el, '--faint-foreground', t.faintForeground, '219 10% 44%');
  setVar(el, '--primary', t.accent, '271 95% 53%');
  el.style.setProperty('--primary-foreground', primaryFg);
  setVar(el, '--danger', t.red, '0 84% 60%');
  el.style.setProperty('--danger-foreground', dangerFg);
  setVar(el, '--success', t.green, '142 71% 45%');
  setVar(el, '--info', t.blue, '199 89% 48%');
  setVar(el, '--warning', t.yellow, '43 96% 56%');
  setVar(el, '--diff-add-bg', t.green, '142 60% 45%');
  setVar(el, '--diff-del-bg', t.red, '0 70% 58%');
  setVar(el, '--syntax-keyword', t.magenta, '292 60% 68%');
  setVar(el, '--syntax-string', t.green, '95 40% 62%');
  setVar(el, '--syntax-number', t.orange, '30 90% 65%');
  setVar(el, '--syntax-function', t.blue, '210 90% 70%');
  setVar(el, '--syntax-variable', t.cyan, '200 70% 70%');
  setVar(el, '--syntax-type', t.yellow, '40 80% 65%');
  setVar(el, '--glass', t.surface, '221 39% 11%');
  setVar(el, '--overlay', t.background, '221 39% 4%');
  el.style.setProperty('color-scheme', light ? 'light' : 'dark');
}

export function clearOmarchyVars(): void {
  const el = document.documentElement;
  for (const v of OMARCHY_VARS) el.style.removeProperty(v);
  el.style.removeProperty('color-scheme');
}

let cached: OmarchyTheme | null = null;
let cachedAvailable: boolean | null = null;

export function getCachedOmarchy(): OmarchyTheme | null {
  return cached;
}

export async function omarchyAvailable(): Promise<boolean> {
  if (cachedAvailable !== null) return cachedAvailable;
  try {
    const v = await ipc.omarchyAvailable();
    cachedAvailable = v;
    return v;
  } catch {
    cachedAvailable = false;
    return false;
  }
}

export function resetOmarchyCache(): void {
  cached = null;
  cachedAvailable = null;
}

export async function fetchOmarchyTheme(): Promise<OmarchyTheme | null> {
  try {
    const t = (await ipc.omarchyTheme()) as OmarchyTheme | null;
    if (!t || !t.available) return null;
    cached = t;
    cachedAvailable = true;
    return t;
  } catch {
    return cached;
  }
}

export async function refreshOmarchyThemeIfChanged(): Promise<OmarchyTheme | null> {
  const next = await fetchOmarchyTheme();
  if (!next) return null;
  return next;
}

export function startOmarchyPolling(onTheme: (t: OmarchyTheme) => void): () => void {
  let stopped = false;
  let lastHash = cached?.hash ?? '';
  const tick = async () => {
    if (stopped || document.hidden) return;
    const next = await fetchOmarchyTheme();
    if (stopped || !next) return;
    if (next.hash !== lastHash) {
      lastHash = next.hash;
      onTheme(next);
    }
  };
  const timer = window.setInterval(tick, OMARCHY_POLL_MS);
  const onFocus = () => void tick();
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
  void tick();
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
  };
}
