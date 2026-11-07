import { shiftHexHue } from '@darkmagicstudios/core';

export function hexToGraphHsl(hex: string): string | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return `${Math.round(h * 10) / 10} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
}

export const GRAPH_COLOR_COUNT = 6;
export const GRAPH_VAR_COUNT = 10;

export type GraphPresetId = 'gitmoire' | 'dark-magic' | 'neon' | 'pastel' | 'mono' | 'project';

export interface GraphPreset {
  id: GraphPresetId;
  label: string;
  description: string;
  dark: string[];
  light: string[];
}

export const GRAPH_PRESETS: GraphPreset[] = [
  {
    id: 'gitmoire',
    label: 'Gitmoire',
    description: 'Default wheel',
    dark: ['#8A26ED', '#0DA2E7', '#21C45D', '#9560F0', '#EF4343', '#2EC2B3'],
    light: ['#6B10C6', '#0A7AAE', '#189044', '#7028EB', '#E11414', '#229186'],
  },
  {
    id: 'dark-magic',
    label: 'Dark Magic',
    description: 'Drawn from the Dark Magic theme',
    dark: ['#CFA3F5', '#6BC7F5', '#DB6797', '#88C0D0', '#B48EAD', '#EBCB8B'],
    light: ['#7C3AED', '#1B27DB', '#C026D3', '#0E7490', '#9A3412', '#B45309'],
  },
  {
    id: 'neon',
    label: 'Neon',
    description: 'Vibrant high-energy lanes',
    dark: ['#FF00FB', '#00E5FF', '#39FF14', '#FFE600', '#FF3D00', '#7C4DFF'],
    light: ['#C400C4', '#0090B3', '#16A34A', '#CA8A04', '#EA580C', '#6D28D9'],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    description: 'Soft pastelized lanes',
    dark: ['#D8B4FE', '#93C5FD', '#86EFAC', '#F9A8D4', '#FCA5A5', '#FDE68A'],
    light: ['#A78BFA', '#60A5FA', '#4ADE80', '#F472B6', '#F87171', '#FBBF24'],
  },
  {
    id: 'mono',
    label: 'Mono',
    description: 'Single-hue grayscale lanes',
    dark: ['#F8FAFC', '#CBD5E1', '#94A3B8', '#E2E8F0', '#64748B', '#FFFFFF'],
    light: ['#0F172A', '#334155', '#64748B', '#1E293B', '#475569', '#020617'],
  },
  {
    id: 'project',
    label: 'Project',
    description: 'Extracted from the project logo',
    dark: ['#8A26ED', '#0DA2E7', '#21C45D', '#9560F0', '#EF4343', '#2EC2B3'],
    light: ['#6B10C6', '#0A7AAE', '#189044', '#7028EB', '#E11414', '#229186'],
  },
];

export function graphPresetById(id: string): GraphPreset {
  return GRAPH_PRESETS.find((p) => p.id === id) ?? GRAPH_PRESETS[0];
}

export function resolveGraphColors(
  presetId: string,
  base: 'dark' | 'light',
  projectPalette: string[] | null,
): string[] {
  if (presetId === 'project' && projectPalette && projectPalette.length > 0) {
    const colors = projectPalette.slice(0, GRAPH_COLOR_COUNT);
    while (colors.length < GRAPH_COLOR_COUNT) colors.push(colors[colors.length % projectPalette.length]);
    return colors;
  }
  const preset = graphPresetById(presetId);
  return base === 'light' ? preset.light : preset.dark;
}

export const GRAPH_HUE_SHIFT_MIN = -180;
export const GRAPH_HUE_SHIFT_MAX = 180;

export function sanitizeGraphHueShift(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return Math.max(GRAPH_HUE_SHIFT_MIN, Math.min(GRAPH_HUE_SHIFT_MAX, n));
}

export function shiftGraphColors(hexes: string[], degrees: number): string[] {
  const deg = ((degrees % 360) + 360) % 360;
  if (deg === 0) return hexes;
  return hexes.map((hex) => shiftHexHue(hex, deg) ?? hex);
}

export function applyGraphColors(hexes: string[]): void {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  const colors = hexes.slice(0, GRAPH_COLOR_COUNT);
  if (colors.length === 0) return;
  for (let i = 0; i < GRAPH_VAR_COUNT; i += 1) {
    const hex = colors[i % colors.length];
    const triplet = hexToGraphHsl(hex);
    if (triplet) el.style.setProperty(`--graph-${i}`, triplet);
  }
}

export function clearGraphColorOverrides(): void {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  for (let i = 0; i < GRAPH_VAR_COUNT; i += 1) el.style.removeProperty(`--graph-${i}`);
}
