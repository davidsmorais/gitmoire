export interface AgentStyle {
  color: string;
  icon: string;
}

export const KNOWN_AGENT_STYLES: Record<string, AgentStyle> = {
  claude: { color: '#D97757', icon: '✳️' },
  codex: { color: '#10A37F', icon: '🌀' },
  gemini: { color: '#4796E3', icon: '✨' },
  opencode: { color: '#8C15F9', icon: '▲' },
  antigravity: { color: '#EC4899', icon: '🛸' },
  cursor: { color: '#3B82F6', icon: '◎' },
};

export const KNOWN_AGENT_IDS: string[] = ['claude', 'codex', 'gemini', 'opencode', 'antigravity', 'cursor'];

export const DEFAULT_AGENT_STYLE: AgentStyle = { color: '#8C15F9', icon: '🤖' };

export function styleForAgent(id: string | null | undefined): AgentStyle {
  if (id && Object.prototype.hasOwnProperty.call(KNOWN_AGENT_STYLES, id)) {
    return KNOWN_AGENT_STYLES[id];
  }
  return DEFAULT_AGENT_STYLE;
}

export function resolveAgentStyle(
  id: string | null | undefined,
  override?: { color?: string; icon?: string } | null,
): AgentStyle {
  const base = styleForAgent(id);
  return {
    color: override?.color?.trim() || base.color,
    icon: override?.icon?.trim() || base.icon,
  };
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

export const AGENT_SHORTCUT_CHOICES: string[] = [
  AGENT_SHORTCUT_NONE,
  'ctrl+shift+1',
  'ctrl+shift+2',
  'ctrl+shift+3',
  'ctrl+shift+4',
  'ctrl+shift+5',
  'ctrl+shift+6',
  'ctrl+shift+7',
  'ctrl+shift+8',
  'ctrl+shift+9',
];

export function sanitizeAgentShortcut(value: unknown): string {
  if (typeof value !== 'string') return AGENT_SHORTCUT_NONE;
  const clean = value.trim().toLowerCase();
  return AGENT_SHORTCUT_CHOICES.includes(clean) ? clean : AGENT_SHORTCUT_NONE;
}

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
