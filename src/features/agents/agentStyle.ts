import { seededWizardAvatar } from 'dark-magic-avatars';
import type { WizardAvatar } from './wizard/types';

export interface AgentStyle {
  color: string;
  icon: string;
  avatar?: WizardAvatar;
}

export const KNOWN_AGENT_STYLES: Record<string, AgentStyle> = {
  claude: { color: '#D97757', icon: 'devicon:claude' },
  codex: { color: '#10A37F', icon: 'devicon:codex' },
  gemini: { color: '#4796E3', icon: 'devicon:gemini' },
  opencode: { color: '#8C15F9', icon: 'devicon:opencode' },
  antigravity: { color: '#EC4899', icon: 'devicon:antigravity' },
  cursor: { color: '#3B82F6', icon: 'devicon:cursor' },
  vibe: { color: '#FA500F', icon: 'devicon:vibe' },
};

export const KNOWN_AGENT_IDS: string[] = Object.keys(KNOWN_AGENT_STYLES);

export const DEVICON_AGENT_IDS: readonly string[] = KNOWN_AGENT_IDS;

export const DEFAULT_AGENT_STYLE: AgentStyle = { color: '#8C15F9', icon: '🤖' };

export function styleForAgent(id: string | null | undefined): AgentStyle {
  if (id && Object.prototype.hasOwnProperty.call(KNOWN_AGENT_STYLES, id)) {
    return KNOWN_AGENT_STYLES[id];
  }
  return DEFAULT_AGENT_STYLE;
}

export function resolveAgentStyle(
  id: string | null | undefined,
  override?: { color?: string; icon?: string; avatar?: WizardAvatar } | null,
): AgentStyle {
  const base = styleForAgent(id);
  const style: AgentStyle = {
    color: override?.color?.trim() || base.color,
    icon: override?.icon?.trim() || base.icon,
  };
  if (override?.avatar) style.avatar = override.avatar;
  else if (id && !override?.icon?.trim() && !DEVICON_AGENT_IDS.includes(id)) {
    style.avatar = seededWizardAvatar(id, style.color);
  }
  return style;
}

export function isBrandIcon(icon: string | null | undefined): boolean {
  if (!icon?.startsWith('devicon:')) return false;
  return DEVICON_AGENT_IDS.includes(icon.slice('devicon:'.length));
}

export const AGENT_ICON_CHOICES: string[] = [
  '🤖',
  '✳️',
  '✨',
  '🌀',
  '🧠',
  '⚡',
  '🔮',
  '👾',
  '🐙',
  '🚀',
  '🛸',
  '🛠️',
  '💻',
  '🐚',
  '⌨️',
  '🖥️',
  '📟',
  '🧪',
  '🔥',
  '💜',
  '▲',
  '●',
  '◆',
  '■',
];

export const AGENT_COLOR_CHOICES: string[] = [
  '#D97757',
  '#10A37F',
  '#4796E3',
  '#8C15F9',
  '#EC4899',
  '#EF4444',
  '#F59E0B',
  '#06B6D4',
  '#84CC16',
  '#64748B',
];

export const AGENT_SHORTCUT_NONE = '';

export { SUMMON_SHORTCUT_CHOICES as AGENT_SHORTCUT_CHOICES, sanitizeSummonShortcut as sanitizeAgentShortcut } from '@/shared/summonShortcut';

export function sanitizeAgentColor(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const clean = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

export function sanitizeAgentIcon(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const clean = Array.from(value.trim()).slice(0, 4).join('');
  return clean.length > 0 ? clean : fallback;
}
