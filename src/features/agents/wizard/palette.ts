import { AGENT_COLOR_CHOICES, sanitizeAgentColor } from '../agentStyle';
import type { PartColors } from './types';

export const WIZARD_TONE_CHOICES: string[] = ['#F5D0A9', '#C68B59', '#E2E8F0', '#FDE68A', '#1E293B'];

export const WIZARD_COLOR_CHOICES: string[] = [...AGENT_COLOR_CHOICES, ...WIZARD_TONE_CHOICES];

export const WIZARD_FALLBACK_COLOR = '#8C15F9';

const SHADE_FACTOR = 0.62;

export function shadeColor(hex: string, factor = SHADE_FACTOR): string {
  const clean = sanitizeAgentColor(hex, WIZARD_FALLBACK_COLOR);
  const channel = (offset: number) => {
    const value = Math.round(parseInt(clean.slice(offset, offset + 2), 16) * factor);
    return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

export function partColors(color: string): PartColors {
  const main = sanitizeAgentColor(color, WIZARD_FALLBACK_COLOR);
  return { main, dark: shadeColor(main) };
}

export function normalizeHexDraft(draft: string): string | null {
  const trimmed = draft.trim();
  const clean = sanitizeAgentColor(trimmed.startsWith('#') ? trimmed : `#${trimmed}`);
  return clean ? clean.toUpperCase() : null;
}
