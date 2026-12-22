import {
  DEFAULT_ROLES,
  sanitizeRoles,
  type OrchestraRoles,
  type RoleChoice,
  type RoleId,
} from '@/features/orchestra/roles';
import { seededWizardAvatar } from 'dark-magic-avatars';
import { DEFAULT_AGENT_STYLE } from '@/features/agents/agentStyle';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  AI_PROVIDER_PRESETS,
  COMMIT_PREFIX_MAX,
  DEFAULT_AI_STYLE,
  type AiConfig,
  type AiConnectionStatus,
  type AiProviderKind,
  type AiStyleConfig,
  type AtomicStyle,
  type CommitPrefixList,
  type CommitPrefixRule,
  type CommitStyle,
  type ReviewPreset,
  type ReviewStyle,
} from '@darkmagicstudios/core';
import { ipc, isTauri } from '@/core/ipc';
import { hslToHex, rgbToHsl } from './logoAccent';
import { OMARCHY_ACCENT_ID, applyOmarchyTheme, clearOmarchyVars, fetchOmarchyTheme, getCachedOmarchy } from './omarchy';
import {
  applyGraphColors,
  resolveGraphColors,
  sanitizeGraphHueShift,
  shiftGraphColors,
  type GraphPresetId,
} from './graphColors';
import {
  REPOSITORY_GROUP_MAX,
  type RepoGroupColorId,
  type RepositoryGroupDef,
  sanitizeRepoGroupAssignments,
  sanitizeRepoJumpShortcuts,
  sanitizeRepositoryGroups,
} from '@/features/repository/repoGroups';
import { sanitizeSummonShortcut } from '@/shared/summonShortcut';
import { failToast } from '@/shared/copy';
import { sanitizeWizardAvatar } from '@/features/agents/wizard/sanitize';
import type { WizardAvatar } from '@/features/agents/wizard/types';
import { demoBuiltinAgentAvatars } from '@/features/agents/wizard/demoAvatars';

export type Theme =
  | 'dark-magic'
  | 'dark-magic-light'
  | 'dark-magic-night'
  | 'dark-magic-nord'
  | 'dark-magic-dracula'
  | 'dark-magic-frankenstein'
  | 'dark-magic-tokyo'
  | 'dark-magic-midnight'
  | 'dark-magic-oled'
  | 'dark-magic-grimoire'
  | 'dark-magic-moonmilk'
  | 'dark-magic-kraken'
  | 'dark-magic-phosphor'
  | 'dark-magic-magenta'
  | 'dark-magic-synthwave'
  | 'omarchy';

export interface ThemeMeta {
  id: Theme;
  label: string;
  base: 'dark' | 'light';
  swatch: { bg: string; fg: string; dots: [string, string, string] };
}

export const THEMES: ThemeMeta[] = [
  { id: 'dark-magic', label: 'Dark Magic', base: 'dark', swatch: { bg: '#0f0f17', fg: '#bbccee', dots: ['#cfa3f5', '#6bc7f5', '#db6797'] } },
  { id: 'dark-magic-light', label: 'Light', base: 'light', swatch: { bg: '#eaeaff', fg: '#3e3f54', dots: ['#1b27db', '#9900ff', '#ff00fb'] } },
  { id: 'dark-magic-night', label: 'Night', base: 'dark', swatch: { bg: '#111111', fg: '#cccccc', dots: ['#66eeaa', '#6bc7f5', '#cfa3f5'] } },
  { id: 'dark-magic-nord', label: 'Nord', base: 'dark', swatch: { bg: '#2e3440', fg: '#d8dee9', dots: ['#88c0d0', '#b48ead', '#ebcb8b'] } },
  { id: 'dark-magic-dracula', label: 'Dracula', base: 'dark', swatch: { bg: '#282a36', fg: '#cce3f5', dots: ['#ff80b8', '#81fff4', '#ffff81'] } },
  { id: 'dark-magic-frankenstein', label: 'Frankenstein', base: 'dark', swatch: { bg: '#0f1715', fg: '#b6e8cf', dots: ['#cfa3f5', '#6bc7f5', '#db6797'] } },
  { id: 'dark-magic-tokyo', label: 'Tokyo', base: 'dark', swatch: { bg: '#16161e', fg: '#c0caf5', dots: ['#00bad9', '#bb9af7', '#f7768e'] } },
  { id: 'dark-magic-midnight', label: 'Midnight', base: 'dark', swatch: { bg: '#08080e', fg: '#a8b8d8', dots: ['#b08ad8', '#58aacf', '#bb5882'] } },
  { id: 'dark-magic-oled', label: 'OLED', base: 'dark', swatch: { bg: '#000000', fg: '#bbccee', dots: ['#cfa3f5', '#6bc7f5', '#db6797'] } },
  { id: 'dark-magic-grimoire', label: 'Grimoire', base: 'light', swatch: { bg: '#f3ead7', fg: '#2c2416', dots: ['#c4a35a', '#8c3a4a', '#3d4a86'] } },
  { id: 'dark-magic-moonmilk', label: 'Moonmilk', base: 'light', swatch: { bg: '#e7e8f1', fg: '#262833', dots: ['#8b7ec8', '#3d9a90', '#c48bb0'] } },
  { id: 'dark-magic-kraken', label: 'Kraken', base: 'dark', swatch: { bg: '#0d1018', fg: '#d7dee6', dots: ['#8eae6a', '#7ec3e0', '#e0a070'] } },
  { id: 'dark-magic-phosphor', label: 'Phosphor', base: 'dark', swatch: { bg: '#0c0a06', fg: '#f0c85a', dots: ['#ffcc33', '#e89830', '#d6e090'] } },
  { id: 'dark-magic-magenta', label: 'Magenta', base: 'dark', swatch: { bg: '#07040a', fg: '#f8d6ee', dots: ['#ff3d9a', '#d070ff', '#ff8ad4'] } },
  { id: 'dark-magic-synthwave', label: 'Synthwave', base: 'dark', swatch: { bg: '#140824', fg: '#f6e8ff', dots: ['#ff2bd6', '#2ef2f0', '#ffe66d'] } },
];

export const OMARCHY_THEME_META: ThemeMeta = {
  id: 'omarchy',
  label: 'Omarchy',
  base: 'dark',
  swatch: { bg: '#0d0d1a', fg: '#00f7f7', dots: ['#ff0099', '#00ff73', '#0073ff'] },
};

export const themeBase = (id: Theme): 'dark' | 'light' => {
  if (id === 'omarchy') return getCachedOmarchy()?.mode ?? 'dark';
  return THEMES.find((t) => t.id === id)?.base ?? 'dark';
};

function applyThemeClasses(theme: Theme): void {
  const el = document.documentElement;
  if (theme === 'omarchy') {
    const cached = getCachedOmarchy();
    const base = cached?.mode ?? 'dark';
    el.classList.toggle('dark', base === 'dark');
    el.classList.toggle('light', base === 'light');
    for (const cls of Array.from(el.classList)) {
      if (cls.startsWith('theme-')) el.classList.remove(cls);
    }
    el.classList.add('theme-omarchy');
    if (cached) {
      applyOmarchyTheme(cached);
    } else {
      void fetchOmarchyTheme().then((t) => {
        if (!t) return;
        if (useSettings.getState().theme !== 'omarchy') return;
        const baseNow = t.mode;
        el.classList.toggle('dark', baseNow === 'dark');
        el.classList.toggle('light', baseNow === 'light');
        applyOmarchyTheme(t);
        useSettings.getState().applyEffectiveAccent();
        useSettings.getState().applyEffectiveGraphColors();
      });
    }
    return;
  }
  clearOmarchyVars();
  const known = THEMES.some((t) => t.id === theme);
  const effective = known ? theme : 'dark-magic';
  const base = themeBase(effective);
  el.classList.toggle('dark', base === 'dark');
  el.classList.toggle('light', base === 'light');
  for (const cls of Array.from(el.classList)) {
    if (cls.startsWith('theme-')) el.classList.remove(cls);
  }
  el.classList.add(`theme-${effective}`);
}

const THEME_SWITCH_CLASS = 'theme-switching';

export function applyTheme(theme: Theme): void {
  const el = document.documentElement;
  const canDefer = typeof requestAnimationFrame === 'function';
  if (canDefer) el.classList.add(THEME_SWITCH_CLASS);
  try {
    applyThemeClasses(theme);
  } finally {
    if (canDefer) {
      void el.offsetHeight;
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove(THEME_SWITCH_CLASS)));
    }
  }
}

export type AccentId = 'purple' | 'jade' | 'sapphire' | 'lotus' | 'crimson';

export const ACCENTS: Array<{ id: AccentId; label: string; color: string }> = [
  { id: 'purple', label: 'Hex', color: '#8C15F9' },
  { id: 'jade', label: 'Absinthe', color: '#10B981' },
  { id: 'sapphire', label: 'Moonstone', color: '#3B82F6' },
  { id: 'lotus', label: 'Nightshade', color: '#EC4899' },
  { id: 'crimson', label: 'Bloodmoon', color: '#EF4444' },
];

const ACCENT_CLASSES = ACCENTS.filter((a) => a.id !== 'purple').map((a) => `accent-${a.id}`);

export function hexToHslTriplet(hex: string): string | null {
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
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return `${Math.round(h * 10) / 10} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
}

const FOREGROUND_ON_LIGHT_HSL = '0 0% 10%';
const FOREGROUND_ON_DARK_HSL = '0 0% 100%';
const FOREGROUND_ON_LIGHT_HEX = '#1A1A1A';
const FOREGROUND_ON_DARK_HEX = '#FFFFFF';
const MIN_PRIMARY_CONTRAST = 4.5;
const LIGHTNESS_NUDGE_STEP = 0.01;
const LIGHTNESS_NUDGE_STEPS = 50;

function parseHexChannels(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function channelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const channels = parseHexChannels(hex);
  if (!channels) return 0;
  const [r, g, b] = channels.map(channelToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function foregroundFor(hex: string): { hsl: string; hex: string; ratio: number } {
  const onLight = contrastRatio(hex, FOREGROUND_ON_LIGHT_HEX);
  const onDark = contrastRatio(hex, FOREGROUND_ON_DARK_HEX);
  return onLight >= onDark
    ? { hsl: FOREGROUND_ON_LIGHT_HSL, hex: FOREGROUND_ON_LIGHT_HEX, ratio: onLight }
    : { hsl: FOREGROUND_ON_DARK_HSL, hex: FOREGROUND_ON_DARK_HEX, ratio: onDark };
}

export function contrastForegroundHsl(hex: string): string {
  return foregroundFor(hex).hsl;
}

export interface AccentPair {
  primary: string;
  foregroundHsl: string;
  foregroundHex: string;
}

export function accentContrastPair(hex: string): AccentPair | null {
  const channels = parseHexChannels(hex);
  if (!channels) return null;
  const initial = foregroundFor(hex);
  if (initial.ratio >= MIN_PRIMARY_CONTRAST) {
    return { primary: hex, foregroundHsl: initial.hsl, foregroundHex: initial.hex };
  }
  const { h, s, l } = rgbToHsl(channels[0], channels[1], channels[2]);
  let bestHex = hex;
  let best = initial;
  for (let step = 1; step <= LIGHTNESS_NUDGE_STEPS; step += 1) {
    const delta = step * LIGHTNESS_NUDGE_STEP;
    for (const lightness of [l + delta, l - delta]) {
      if (lightness < 0 || lightness > 1) continue;
      const candidate = hslToHex(h, s, lightness);
      const foreground = foregroundFor(candidate);
      if (foreground.ratio > best.ratio) {
        bestHex = candidate;
        best = foreground;
      }
      if (foreground.ratio >= MIN_PRIMARY_CONTRAST) {
        return {
          primary: candidate,
          foregroundHsl: foreground.hsl,
          foregroundHex: foreground.hex,
        };
      }
    }
  }
  return { primary: bestHex, foregroundHsl: best.hsl, foregroundHex: best.hex };
}

export function applyReduceMotion(reduceMotion: boolean): void {
  const el = document.documentElement;
  el.classList.toggle('reduce-motion', reduceMotion);
}

export function applyAccent(accent: string): void {
  const el = document.documentElement;
  el.classList.remove(...ACCENT_CLASSES);
  if (accent.startsWith('#')) {
    const pair = accentContrastPair(accent);
    const hsl = pair ? hexToHslTriplet(pair.primary) : null;
    if (pair && hsl) {
      el.style.setProperty('--primary', hsl);
      el.style.setProperty('--primary-foreground', pair.foregroundHsl);
      return;
    }
  }
  el.style.removeProperty('--primary');
  el.style.removeProperty('--primary-foreground');
  if (accent !== 'purple') el.classList.add(`accent-${accent}`);
}

export interface AccentContext {
  repoPath: string | null;
  hasLogo: boolean;
  /** Per-worktree hue rotation (degrees) applied to graph lane colors. */
  worktreeHue?: number;
}

let accentContext: AccentContext = { repoPath: null, hasLogo: false };

export function setAccentContext(context: AccentContext): void {
  accentContext = context;
}

export function effectiveLogoAccentLockFor(
  overrides: Record<string, boolean>,
  globalLock: boolean,
  repoPath: string | null,
): boolean {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    return overrides[repoPath];
  }
  return globalLock;
}

export function sanitizeLogoAccentOverrides(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object') return {};
  const overrides: Record<string, boolean> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'boolean') overrides[repoPath] = entry;
  }
  return overrides;
}

export function sanitizeCommitPrefixesOverrides(value: unknown): Record<string, CommitPrefixList[]> {
  if (!value || typeof value !== 'object') return {};
  const overrides: Record<string, CommitPrefixList[]> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(entry)) continue;
    const lists = (entry as unknown[])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : crypto.randomUUID(),
        name: typeof item.name === 'string' ? item.name : '',
        values: Array.isArray(item.values)
          ? (item.values as unknown[]).filter((v): v is string => typeof v === 'string')
          : [],
      }))
      .slice(0, COMMIT_PREFIX_MAX);
    overrides[repoPath] = lists;
  }
  return overrides;
}

export function sanitizeCommitPrefixTemplateOverrides(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const overrides: Record<string, string> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') overrides[repoPath] = entry;
  }
  return overrides;
}

export function sanitizePrefixRulesOverrides(value: unknown): Record<string, CommitPrefixRule[]> {
  if (!value || typeof value !== 'object') return {};
  const overrides: Record<string, CommitPrefixRule[]> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(entry)) continue;
    overrides[repoPath] = (entry as unknown[])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        pattern: typeof item.pattern === 'string' ? item.pattern : '',
        prefix: typeof item.prefix === 'string' ? item.prefix : '',
      }));
  }
  return overrides;
}

export function effectiveCommitPrefixesFor(
  overrides: Record<string, CommitPrefixList[]>,
  globalLists: CommitPrefixList[],
  repoPath: string | null,
): CommitPrefixList[] {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    return overrides[repoPath];
  }
  return globalLists;
}

export function effectiveCommitPrefixTemplateFor(
  overrides: Record<string, string>,
  globalTemplate: string,
  repoPath: string | null,
): string {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    return overrides[repoPath];
  }
  return globalTemplate;
}

export function effectivePrefixRulesFor(
  overrides: Record<string, CommitPrefixRule[]>,
  globalRules: CommitPrefixRule[],
  repoPath: string | null,
): CommitPrefixRule[] {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    return overrides[repoPath];
  }
  return globalRules;
}

export function sanitizeWorktreeSetupScripts(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const overrides: Record<string, string> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string' && entry.trim()) overrides[repoPath] = entry;
  }
  return overrides;
}

export interface LinearProjectRef {
  id: string;
  name: string;
}

export interface TaskBranchRef {
  provider: string;
  taskId: string;
  key: string | null;
  linkedAt: number;
}

export type LinearBranchIssueRef = TaskBranchRef & {
  issueId: string;
  identifier: string;
};

export const TASK_BRANCH_MAPPING_MAX = 200;
export const LINEAR_BRANCH_MAPPING_MAX = TASK_BRANCH_MAPPING_MAX;
export const DEFAULT_TASK_BRANCH_TEMPLATE = '{id}-{slug}';

export function pruneTaskBranchMappings(map: Record<string, TaskBranchRef>): Record<string, TaskBranchRef> {
  const keys = Object.keys(map);
  if (keys.length <= TASK_BRANCH_MAPPING_MAX) return map;
  const drop = keys.length - TASK_BRANCH_MAPPING_MAX;
  const sorted = keys.sort((a, b) => (map[a]?.linkedAt ?? 0) - (map[b]?.linkedAt ?? 0));
  const next = { ...map };
  for (let i = 0; i < drop; i++) {
    delete next[sorted[i]];
  }
  return next;
}

export function pruneLinearBranchMappings(
  map: Record<string, LinearBranchIssueRef>,
): Record<string, LinearBranchIssueRef> {
  return pruneTaskBranchMappings(map) as Record<string, LinearBranchIssueRef>;
}

function sanitizeTaskBranchEntry(entry: unknown): TaskBranchRef | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const rec = entry as Record<string, unknown>;
  const linkedAt = typeof rec.linkedAt === 'number' && Number.isFinite(rec.linkedAt) ? rec.linkedAt : 0;
  const provider = typeof rec.provider === 'string' && rec.provider.trim() ? rec.provider.trim() : 'linear';
  const taskId =
    (typeof rec.taskId === 'string' && rec.taskId.trim()) ||
    (typeof rec.issueId === 'string' && rec.issueId.trim()) ||
    '';
  if (!taskId) return null;
  const key =
    (typeof rec.key === 'string' && rec.key.trim()) ||
    (typeof rec.identifier === 'string' && rec.identifier.trim()) ||
    null;
  return { provider, taskId: taskId.trim(), key, linkedAt };
}

export function sanitizeTaskBranchMappings(value: unknown): Record<string, TaskBranchRef> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const refs: Record<string, TaskBranchRef> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const sanitized = sanitizeTaskBranchEntry(entry);
    if (sanitized) refs[key] = sanitized;
  }
  return pruneTaskBranchMappings(refs);
}

export function sanitizeLinearBranchIssues(value: unknown): Record<string, LinearBranchIssueRef> {
  const mapped = sanitizeTaskBranchMappings(value);
  const refs: Record<string, LinearBranchIssueRef> = {};
  for (const [key, entry] of Object.entries(mapped)) {
    refs[key] = {
      ...entry,
      issueId: entry.taskId,
      identifier: entry.key ?? entry.taskId,
    };
  }
  return refs;
}

export function sanitizeTaskProviderDisabled(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const next: Record<string, boolean> = {};
  for (const [id, enabled] of Object.entries(value as Record<string, unknown>)) {
    if (typeof enabled === 'boolean' && id.trim()) next[id.trim()] = enabled;
  }
  return next;
}

export function sanitizeLinearProjects(value: unknown): Record<string, LinearProjectRef> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const refs: Record<string, LinearProjectRef> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id === 'string' && rec.id.trim() && typeof rec.name === 'string' && rec.name.trim()) {
      refs[repoPath] = { id: rec.id.trim(), name: rec.name.trim() };
    }
  }
  return refs;
}

export function effectiveWorktreeSetupScriptFor(
  overrides: Record<string, string>,
  globalScript: string,
  repoPath: string | null,
): string {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    const scoped = overrides[repoPath];
    if (scoped.trim()) return scoped;
  }
  return globalScript;
}

export interface AccentResolutionInput {
  accent: string;
  repoLogoAccent: string | null;
  hasLogo: boolean;
  lockEnabled: boolean;
}

export function resolveEffectiveAccent(input: AccentResolutionInput): string {
  if (input.hasLogo && input.lockEnabled && input.repoLogoAccent) return input.repoLogoAccent;
  return input.accent;
}

export interface IdentityProfile {
  id: string;
  label: string;
  name: string;
  email: string;
  accounts?: Record<string, string>;
}

export const STATS_ALIAS_MAX = 20;

export const normalizeStatsAliases = (aliases: unknown): string[] => {
  if (!Array.isArray(aliases)) return [];
  const seen = new Set<string>();
  for (const value of aliases) {
    if (typeof value !== 'string') continue;
    const email = value.trim().toLowerCase();
    if (email.includes('@') && email.length <= 254) seen.add(email);
  }
  return [...seen].slice(0, STATS_ALIAS_MAX);
};

export const AGENT_COMMAND_MAX = 32;

export interface AgentCommand {
  id: string;
  name: string;
  program: string;
  args: string[];
  color: string;
  icon: string;
  shortcut: string;
  avatar?: WizardAvatar;
}

export function splitCommandLine(input: string): string[] {
  return input.trim().split(/\s+/).filter(Boolean);
}

export function sanitizeAgentCommands(value: unknown): AgentCommand[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      const command: AgentCommand = {
        id: typeof item.id === 'string' ? item.id : crypto.randomUUID(),
        name: typeof item.name === 'string' ? item.name : '',
        program: typeof item.program === 'string' ? item.program : '',
        args: Array.isArray(item.args)
          ? (item.args as unknown[]).filter((arg): arg is string => typeof arg === 'string')
          : [],
        color:
          typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color.trim())
            ? item.color.trim()
            : '',
        icon: typeof item.icon === 'string' ? Array.from(item.icon.trim()).slice(0, 4).join('') : '',
        shortcut: sanitizeSummonShortcut(item.shortcut),
      };
      const avatar = sanitizeWizardAvatar(item.avatar);
      if (avatar) command.avatar = avatar;
      return command;
    })
    .filter((command) => command.program.trim().length > 0)
    .slice(0, AGENT_COMMAND_MAX);
}

export interface BuiltinAgentOverride {
  color: string;
  icon: string;
  shortcut: string;
  avatar?: WizardAvatar;
}

export function sanitizeBuiltinAgentOverrides(value: unknown): Record<string, BuiltinAgentOverride> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, BuiltinAgentOverride> = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const color =
      typeof rec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.color.trim())
        ? rec.color.trim()
        : '';
    const icon =
      typeof rec.icon === 'string' ? Array.from(rec.icon.trim()).slice(0, 4).join('') : '';
    const shortcut = sanitizeSummonShortcut(rec.shortcut);
    const avatar = sanitizeWizardAvatar(rec.avatar);
    if (avatar) result[id] = { color, icon, shortcut, avatar };
    else if (color || icon || shortcut) result[id] = { color, icon, shortcut };
  }
  return result;
}

export const CUSTOM_ACTION_MAX = 32;

export type ActionRunIn = 'terminal' | 'background';
export type ActionCwdMode = 'repo' | 'worktree';

export interface CustomAction {
  id: string;
  label: string;
  command: string;
  args: string[];
  cwdMode: ActionCwdMode;
  runIn: ActionRunIn;
  confirm: boolean;
  icon: string;
  shortcut: string;
}

function sanitizeShortcut(value: unknown): string {
  return sanitizeSummonShortcut(value);
}

export function sanitizeCustomActions(value: unknown): CustomAction[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item): CustomAction => ({
      id: typeof item.id === 'string' ? item.id : crypto.randomUUID(),
      label: typeof item.label === 'string' ? item.label : '',
      command: typeof item.command === 'string' ? item.command : '',
      args: Array.isArray(item.args)
        ? (item.args as unknown[]).filter((arg): arg is string => typeof arg === 'string')
        : [],
      cwdMode: item.cwdMode === 'worktree' ? 'worktree' : 'repo',
      runIn: item.runIn === 'background' ? 'background' : 'terminal',
      confirm: item.confirm === true,
      icon: typeof item.icon === 'string' ? Array.from(item.icon.trim()).slice(0, 4).join('') : '',
      shortcut: sanitizeShortcut(item.shortcut),
    }))
    .filter((action) => action.command.trim().length > 0 && action.label.trim().length > 0)
    .slice(0, CUSTOM_ACTION_MAX);
}

export function sanitizeRepoCustomActions(value: unknown): Record<string, CustomAction[]> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, CustomAction[]> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    const actions = sanitizeCustomActions(entry);
    if (actions.length > 0) result[repoPath] = actions;
  }
  return result;
}

export function effectiveActionsFor(
  global: CustomAction[],
  perRepo: Record<string, CustomAction[]>,
  repoPath: string | null,
): CustomAction[] {
  const overrides = repoPath ? perRepo[repoPath] ?? [] : [];
  if (overrides.length === 0) return global;
  const overrideIds = new Set(overrides.map((action) => action.id));
  return [...global.filter((action) => !overrideIds.has(action.id)), ...overrides];
}

export function repoActionsKey(
  repo: { path: string; mainPath?: string | null } | null | undefined,
): string | null {
  if (!repo) return null;
  return repo.mainPath ?? repo.path ?? null;
}

export function effectiveRunHooksFor(
  overrides: Record<string, boolean>,
  repoPath: string | null,
): boolean {
  if (repoPath && Object.prototype.hasOwnProperty.call(overrides, repoPath)) {
    return overrides[repoPath];
  }
  return false;
}

export const QUICK_COMMIT_MAX = 50;

export const QUICK_COMMIT_FIELD_HISTORY_MAX = 5;

export const QUICK_COMMIT_FIELD_MAX = 30;

export interface QuickCommit {
  id: string;
  summary: string;
  body: string;
  createdAt: number;
  usageCount: number;
}

export type QuickCommitScope = 'global' | 'repo';

export type ScopedQuickCommit = QuickCommit & { scope: QuickCommitScope };

export function sanitizeQuickCommits(value: unknown): QuickCommit[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item): QuickCommit => ({
      id: typeof item.id === 'string' && item.id.length > 0 ? item.id : crypto.randomUUID(),
      summary: typeof item.summary === 'string' ? item.summary.trim() : '',
      body: typeof item.body === 'string' ? item.body.trim() : '',
      createdAt:
        typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
          ? item.createdAt
          : Date.now(),
      usageCount:
        typeof item.usageCount === 'number' &&
        Number.isFinite(item.usageCount) &&
        item.usageCount > 0
          ? Math.floor(item.usageCount)
          : 0,
    }))
    .filter((commit) => commit.summary.length > 0)
    .slice(-QUICK_COMMIT_MAX);
}

export function sanitizeRepoQuickCommits(value: unknown): Record<string, QuickCommit[]> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, QuickCommit[]> = {};
  for (const [repoPath, entry] of Object.entries(value as Record<string, unknown>)) {
    const commits = sanitizeQuickCommits(entry);
    if (commits.length > 0) result[repoPath] = commits;
  }
  return result;
}

export function sanitizeQuickCommitFieldHistory(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string[]> = {};
  for (const [rawKey, entry] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.trim().toLowerCase();
    if (!key || !Array.isArray(entry)) continue;
    const values = entry
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, QUICK_COMMIT_FIELD_HISTORY_MAX);
    if (values.length > 0) result[key] = values;
    if (Object.keys(result).length >= QUICK_COMMIT_FIELD_MAX) break;
  }
  return result;
}

export function effectiveQuickCommitsFor(
  global: QuickCommit[],
  perRepo: Record<string, QuickCommit[]>,
  repoPath: string | null,
): ScopedQuickCommit[] {
  const scopedGlobal = global.map((commit): ScopedQuickCommit => ({ ...commit, scope: 'global' }));
  const repo = repoPath ? (perRepo[repoPath] ?? []) : [];
  const scopedRepo = repo.map((commit): ScopedQuickCommit => ({ ...commit, scope: 'repo' }));
  return [...scopedGlobal, ...scopedRepo];
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

function applyZoom(zoom: number): void {
  if (isTauri()) {
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .setZoom(zoom)
        .catch(() => {
          (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(zoom);
        }),
    );
  } else {
    (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(zoom);
  }
}

export type AiProfile = Omit<AiConfig, 'provider'>;

function splitProvider(config: AiConfig): { provider: AiProviderKind; profile: AiProfile } {
  const { provider, ...profile } = config;
  return { provider, profile };
}

function defaultProfile(provider: AiProviderKind): AiProfile {
  return { apiKey: '', model: AI_PROVIDER_PRESETS[provider].defaultModel, baseUrl: '' };
}

export const DEFAULT_TERMINAL_FONT = "'JetBrains Mono', monospace";

export const TERMINAL_WALLPAPER_OPACITY_DEFAULT = 0.45;
export const TERMINAL_WALLPAPER_BLUR_DEFAULT = 0;
export const TERMINAL_WALLPAPER_MAX_BLUR_PX = 24;

export function sanitizeTerminalWallpaperDataUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed.startsWith('data:image/')) return '';
  if (trimmed.length > 3_000_000) return '';
  return trimmed;
}

export function sanitizeTerminalWallpaperOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return TERMINAL_WALLPAPER_OPACITY_DEFAULT;
  }
  return Math.min(1, Math.max(0.05, Math.round(value * 100) / 100));
}

export function sanitizeTerminalWallpaperBlurPx(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return TERMINAL_WALLPAPER_BLUR_DEFAULT;
  return Math.min(TERMINAL_WALLPAPER_MAX_BLUR_PX, Math.max(0, Math.round(value)));
}

export const DEFAULT_INTERFACE_FONT =
  "'Iosevka', 'Inter Variable', 'Inter', system-ui, -apple-system, sans-serif";
export const INTERFACE_FONT_SIZE_DEFAULT = 16;
export const INTERFACE_FONT_SIZE_MIN = 12;
export const INTERFACE_FONT_SIZE_MAX = 20;

export function applyInterfaceFont(font: unknown): void {
  const el = document.documentElement;
  if (typeof font === 'string' && font.trim()) el.style.setProperty('--font-sans', font);
  else el.style.removeProperty('--font-sans');
}

/** Everything monospace (diffs, hashes, paths, editor) follows the terminal font. */
export function applyTerminalFont(font: unknown): void {
  const el = document.documentElement;
  if (typeof font === 'string' && font.trim()) el.style.setProperty('--font-mono', font);
  else el.style.removeProperty('--font-mono');
}

export function sanitizeInterfaceFont(value: unknown): string {
  return typeof value === 'string' ? value : DEFAULT_INTERFACE_FONT;
}

export function sanitizeTerminalFont(value: unknown): string {
  return typeof value === 'string' ? value : DEFAULT_TERMINAL_FONT;
}

export function sanitizeInterfaceFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return INTERFACE_FONT_SIZE_DEFAULT;
  return Math.min(
    INTERFACE_FONT_SIZE_MAX,
    Math.max(INTERFACE_FONT_SIZE_MIN, Math.round(value)),
  );
}

export function applyInterfaceFontSize(size: number): void {
  const clamped = Math.min(
    INTERFACE_FONT_SIZE_MAX,
    Math.max(INTERFACE_FONT_SIZE_MIN, Math.round(size)),
  );
  document.documentElement.style.fontSize = `${clamped}px`;
}

export type StartupTarget = 'home' | 'last';

export const STARTUP_TARGETS: Array<{ id: StartupTarget; label: string }> = [
  { id: 'last', label: 'Last opened repository' },
  { id: 'home', label: 'Home screen' },
];

interface SettingsState {
  theme: Theme;
  accent: string;
  customAccents: string[];
  logoAccentLock: boolean;
  logoAccentLockOverrides: Record<string, boolean>;
  repoLogoAccent: string | null;
  repoLogoAccentPath: string | null;
  graphPreset: GraphPresetId;
  graphHueShift: number;
  projectGraphPalette: string[] | null;
  projectGraphPalettePath: string | null;
  terminalFont: string;
  omarchyWallpaperMirror: boolean;
  terminalWallpaperDataUrl: string;
  terminalWallpaperOpacity: number;
  terminalWallpaperBlurPx: number;
  terminalCopyOnSelect: boolean;
  agentTerminalWallpaperDataUrl: string;
  agentTerminalWallpaperOpacity: number;
  agentTerminalWallpaperBlurPx: number;
  agentTerminalCopyOnSelect: boolean;
  interfaceFont: string;
  interfaceFontSize: number;
  zoom: number;
  sshKeyPath: string;
  sshUseAgent: boolean;
  useCredentialHelper: boolean;
  reduceMotion: boolean;
  startupTarget: StartupTarget;
  autoFetchMinutes: number;
  showPullRequests: boolean;
  showIssues: boolean;
  cherryPickRecordOrigin: boolean;
  confirmDeleteFile: boolean;
  confirmDeleteBranch: boolean;
  confirmHardReset: boolean;
  confirmForcePush: boolean;
  confirmRemoveWorktree: boolean;
  confirmDropStash: boolean;
  confirmDiscardUnstaged: boolean;
  worktreeRoot: string | null;
  worktreeSetupScript: string;
  worktreeSetupScripts: Record<string, string>;
  linearProjectByRepo: Record<string, LinearProjectRef>;
  linearWritebackEnabled: boolean;
  linearIssueByBranchKey: Record<string, LinearBranchIssueRef>;
  taskBranchTemplate: string;
  taskProviderDisabled: Record<string, boolean>;
  taskProviderToggleEpoch: number;
  editorId: string | null;
  profiles: IdentityProfile[];
  statsAliases: string[];
  agentCommands: AgentCommand[];
  builtinAgents: Record<string, BuiltinAgentOverride>;
  orchestraRoles: OrchestraRoles;
  customActions: CustomAction[];
  repoCustomActions: Record<string, CustomAction[]>;
  quickCommits: QuickCommit[];
  repoQuickCommits: Record<string, QuickCommit[]>;
  quickCommitFieldHistory: Record<string, string[]>;
  repositoryGroups: RepositoryGroupDef[];
  repoGroupAssignments: Record<string, string>;
  directoryDefaultGroups: Record<string, string>;
  directoryGroupApplied: Record<string, string>;
  repoJumpShortcuts: Record<string, number>;
  runHooksOverrides: Record<string, boolean>;
  ai: AiConfig;
  aiProfiles: Partial<Record<AiProviderKind, AiProfile>>;
  aiStatus: AiConnectionStatus;
  aiKeysMigrated: boolean;
  aiStyle: AiStyleConfig;
  aiResultAutoOpen: boolean;
  reviewAgent: string | null;
  reviewPresetId: string;
  reviewPresets: ReviewPreset[];
  commitPrefixes: CommitPrefixList[];
  commitPrefixTemplate: string;
  commitPrefixesOverrides: Record<string, CommitPrefixList[]>;
  commitPrefixTemplateOverrides: Record<string, string>;
  prefixRulesOverrides: Record<string, CommitPrefixRule[]>;
  setTheme: (theme: Theme) => void;
  setAccent: (accent: string) => void;
  addCustomAccent: (color: string) => void;
  removeCustomAccent: (color: string) => void;
  setLogoAccentLock: (value: boolean) => void;
  setRepoLogoAccentLock: (repoPath: string, value: boolean | null) => void;
  setRepoLogoAccent: (repoLogoAccent: string | null, repoPath: string | null) => void;
  effectiveLogoAccentLock: (repoPath: string | null) => boolean;
  applyEffectiveAccent: () => void;
  setGraphPreset: (preset: GraphPresetId) => void;
  setGraphHueShift: (degrees: number) => void;
  setProjectGraphPalette: (palette: string[] | null, repoPath: string | null) => void;
  applyEffectiveGraphColors: () => void;
  setTerminalFont: (font: string) => void;
  setTerminalWallpaperDataUrl: (value: string) => void;
  setTerminalWallpaperOpacity: (value: number) => void;
  setTerminalWallpaperBlurPx: (value: number) => void;
  setOmarchyWallpaperMirror: (value: boolean) => void;
  setTerminalCopyOnSelect: (value: boolean) => void;
  setAgentTerminalWallpaperDataUrl: (value: string) => void;
  setAgentTerminalWallpaperOpacity: (value: number) => void;
  setAgentTerminalWallpaperBlurPx: (value: number) => void;
  setAgentTerminalCopyOnSelect: (value: boolean) => void;
  setInterfaceFont: (font: string) => void;
  setInterfaceFontSize: (size: number) => void;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  setSshKeyPath: (path: string) => void;
  setSshUseAgent: (value: boolean) => void;
  setUseCredentialHelper: (value: boolean) => void;
  setReduceMotion: (value: boolean) => void;
  setStartupTarget: (target: StartupTarget) => void;
  setAutoFetchMinutes: (minutes: number) => void;
  setShowPullRequests: (value: boolean) => void;
  setShowIssues: (value: boolean) => void;
  setCherryPickRecordOrigin: (value: boolean) => void;
  setConfirmDeleteFile: (value: boolean) => void;
  setConfirmDeleteBranch: (value: boolean) => void;
  setConfirmHardReset: (value: boolean) => void;
  setConfirmForcePush: (value: boolean) => void;
  setConfirmRemoveWorktree: (value: boolean) => void;
  setConfirmDropStash: (value: boolean) => void;
  setConfirmDiscardUnstaged: (value: boolean) => void;
  setWorktreeRoot: (value: string | null) => void;
  setWorktreeSetupScript: (value: string) => void;
  setWorktreeSetupScriptForRepo: (repoPath: string, value: string | null) => void;
  effectiveWorktreeSetupScript: (repoPath: string | null) => string;
  setLinearProject: (repoPath: string, project: LinearProjectRef | null) => void;
  linearProjectFor: (repoPath: string | null) => LinearProjectRef | null;
  setLinearWritebackEnabled: (value: boolean) => void;
  setLinearIssueForBranch: (key: string, ref: LinearBranchIssueRef | null) => void;
  linearIssueForBranch: (key: string) => LinearBranchIssueRef | null;
  setTaskBranchFor: (key: string, ref: TaskBranchRef | null) => void;
  taskBranchFor: (key: string) => TaskBranchRef | null;
  setTaskBranchTemplate: (value: string) => void;
  setTaskProviderDisabled: (providerId: string, disabled: boolean) => void;
  isTaskProviderDisabled: (providerId: string) => boolean;
  setEditorId: (value: string | null) => void;
  setStatsAliases: (aliases: string[]) => void;
  addAgentCommand: (
    command: Omit<AgentCommand, 'id' | 'color' | 'icon' | 'shortcut'> &
      Partial<Pick<AgentCommand, 'color' | 'icon' | 'shortcut'>>,
  ) => void;
  updateAgentCommand: (id: string, patch: Partial<Omit<AgentCommand, 'id'>>) => void;
  removeAgentCommand: (id: string) => void;
  setAgentCommands: (commands: AgentCommand[]) => void;
  setBuiltinAgent: (id: string, patch: Partial<BuiltinAgentOverride>) => void;
  resetBuiltinAgent: (id: string) => void;
  setOrchestraRole: (role: RoleId, patch: Partial<RoleChoice>) => void;
  addCustomAction: (action: Omit<CustomAction, 'id'> & Partial<Pick<CustomAction, 'id'>>) => void;
  updateCustomAction: (id: string, patch: Partial<Omit<CustomAction, 'id'>>) => void;
  removeCustomAction: (id: string) => void;
  setRepoCustomActions: (repoPath: string, actions: CustomAction[] | null) => void;
  effectiveActions: (repoPath: string | null) => CustomAction[];
  addQuickCommit: (summary: string, body: string, repoPath: string | null) => string;
  updateQuickCommit: (
    id: string,
    patch: Partial<Omit<QuickCommit, 'id' | 'createdAt'>>,
    repoPath: string | null,
  ) => void;
  removeQuickCommit: (id: string, repoPath: string | null) => void;
  bumpQuickCommitUsage: (id: string, repoPath: string | null) => void;
  setQuickCommits: (commits: QuickCommit[]) => void;
  setRepoQuickCommits: (repoPath: string, commits: QuickCommit[] | null) => void;
  effectiveQuickCommits: (repoPath: string | null) => ScopedQuickCommit[];
  recordQuickCommitFieldValues: (values: Record<string, string>) => void;
  addRepositoryGroup: (name: string, colorId?: RepoGroupColorId) => string;
  updateRepositoryGroup: (id: string, patch: Partial<Omit<RepositoryGroupDef, 'id'>>) => void;
  removeRepositoryGroup: (id: string) => void;
  setRepoGroupAssignment: (repoPath: string, groupId: string | null) => void;
  setDirectoryDefaultGroup: (directoryId: string, groupId: string | null) => void;
  assignReposToGroups: (assignments: Record<string, string>) => void;
  setRepoJumpShortcut: (repoPath: string, slot: number | null) => void;
  setRepoRunHooks: (repoPath: string, value: boolean | null) => void;
  effectiveRunHooks: (repoPath: string | null) => boolean;
  addProfile: (profile: Omit<IdentityProfile, 'id'>) => void;
  updateProfile: (id: string, patch: Partial<Omit<IdentityProfile, 'id'>>) => void;
  removeProfile: (id: string) => void;
  setAi: (config: Partial<AiConfig>) => void;
  setAiProvider: (provider: AiProviderKind) => void;
  setAiStatus: (status: AiConnectionStatus) => void;
  setAiResultAutoOpen: (value: boolean) => void;
  setCommitStyle: (style: Partial<CommitStyle>) => void;
  setReviewStyle: (style: Partial<ReviewStyle>) => void;
  setReviewAgent: (agent: string | null) => void;
  setReviewPresetId: (id: string) => void;
  setReviewPresets: (presets: ReviewPreset[]) => void;
  setAtomicStyle: (style: Partial<AtomicStyle>) => void;
  setCommitPrefixes: (lists: CommitPrefixList[]) => void;
  setCommitPrefixTemplate: (template: string) => void;
  setRepoCommitPrefixes: (repoPath: string, lists: CommitPrefixList[] | null) => void;
  setRepoCommitPrefixTemplate: (repoPath: string, template: string | null) => void;
  setRepoPrefixRules: (repoPath: string, rules: CommitPrefixRule[] | null) => void;
  effectiveCommitPrefixes: (repoPath: string | null) => CommitPrefixList[];
  effectiveCommitPrefixTemplate: (repoPath: string | null) => string;
  effectiveCommitStyle: (repoPath: string | null) => CommitStyle;
  effectivePrefixRules: (repoPath: string | null) => CommitPrefixRule[];
}

const clampZoom = (zoom: number): number =>
  Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoom * 100) / 100));

async function loadAiKey(provider: AiProviderKind): Promise<void> {
  const key = await ipc.aiKeyGet(provider);
  if (!key) return;
  const s = useSettings.getState();
  const profiles = s.aiProfiles && typeof s.aiProfiles === 'object' ? s.aiProfiles : {};
  const profile = profiles[provider];
  if (profile?.apiKey) return;
  const aiProfiles = {
    ...profiles,
    [provider]: { ...(profile ?? defaultProfile(provider)), apiKey: key },
  };
  if (s.ai.provider === provider && !s.ai.apiKey) {
    useSettings.setState({ ai: { ...s.ai, apiKey: key }, aiProfiles });
  } else {
    useSettings.setState({ aiProfiles });
  }
}

function stripApiKeys(
  profiles: Partial<Record<AiProviderKind, AiProfile>>,
): Partial<Record<AiProviderKind, AiProfile>> {
  if (!profiles || typeof profiles !== 'object') return {};
  return Object.fromEntries(
    Object.entries(profiles).map(([provider, profile]) => [
      provider,
      { ...profile, apiKey: '' },
    ]),
  ) as Partial<Record<AiProviderKind, AiProfile>>;
}

function sanitizeAiProfiles(value: unknown): Partial<Record<AiProviderKind, AiProfile>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const profiles: Partial<Record<AiProviderKind, AiProfile>> = {};
  for (const [provider, profile] of Object.entries(value as Record<string, unknown>)) {
    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      profiles[provider as AiProviderKind] = profile as AiProfile;
    }
  }
  return profiles;
}

export function sanitizeReviewPresets(value: unknown): ReviewPreset[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const presets: ReviewPreset[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 48) : '';
    const label = typeof record.label === 'string' ? record.label.trim().slice(0, 80) : '';
    const instructions =
      typeof record.instructions === 'string' ? record.instructions.trim().slice(0, 6000) : '';
    if (!id || !label || !instructions || seen.has(id)) continue;
    seen.add(id);
    presets.push({ id, label, instructions, builtIn: false });
    if (presets.length >= 20) break;
  }
  return presets;
}

const AI_CONNECTION_KEYS = ['provider', 'apiKey', 'baseUrl', 'model', 'cliAgent', 'cliPath'] as const;

const staleStatus = (status: AiConnectionStatus): AiConnectionStatus =>
  status === 'untested' ? 'untested' : 'stale';

export function partializeSettings(state: SettingsState): Partial<SettingsState> {
  const { taskProviderToggleEpoch: _taskProviderToggleEpoch, ...rest } = state;
  return {
    ...rest,
    ai: { ...state.ai, apiKey: '' },
    aiProfiles: stripApiKeys(state.aiProfiles),
    repoLogoAccent: null,
    repoLogoAccentPath: null,
    projectGraphPalette: null,
    projectGraphPalettePath: null,
    terminalWallpaperDataUrl: state.omarchyWallpaperMirror ? '' : state.terminalWallpaperDataUrl,
    agentTerminalWallpaperDataUrl: state.omarchyWallpaperMirror
      ? ''
      : state.agentTerminalWallpaperDataUrl,
  };
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'dark-magic',
      accent: 'purple',
      customAccents: [],
      logoAccentLock: true,
      logoAccentLockOverrides: {},
      repoLogoAccent: null,
      repoLogoAccentPath: null,
      graphPreset: 'gitmoire',
      graphHueShift: 0,
      projectGraphPalette: null,
      projectGraphPalettePath: null,
      terminalFont: DEFAULT_TERMINAL_FONT,
      omarchyWallpaperMirror: false,
      terminalWallpaperDataUrl: '',
      terminalWallpaperOpacity: TERMINAL_WALLPAPER_OPACITY_DEFAULT,
      terminalWallpaperBlurPx: TERMINAL_WALLPAPER_BLUR_DEFAULT,
      terminalCopyOnSelect: false,
      agentTerminalWallpaperDataUrl: '',
      agentTerminalWallpaperOpacity: TERMINAL_WALLPAPER_OPACITY_DEFAULT,
      agentTerminalWallpaperBlurPx: TERMINAL_WALLPAPER_BLUR_DEFAULT,
      agentTerminalCopyOnSelect: false,
      interfaceFont: DEFAULT_INTERFACE_FONT,
      interfaceFontSize: INTERFACE_FONT_SIZE_DEFAULT,
      zoom: 1,
      sshKeyPath: '',
      sshUseAgent: true,
      useCredentialHelper: true,
      autoFetchMinutes: 1,
      showPullRequests: true,
      showIssues: true,
      cherryPickRecordOrigin: true,
      confirmDeleteFile: true,
      confirmDeleteBranch: true,
      confirmHardReset: true,
      confirmForcePush: true,
      confirmRemoveWorktree: true,
      confirmDropStash: true,
      confirmDiscardUnstaged: true,
      worktreeRoot: null,
      worktreeSetupScript: '',
      worktreeSetupScripts: {},
      linearProjectByRepo: {},
      linearWritebackEnabled: false,
      linearIssueByBranchKey: {},
      taskBranchTemplate: DEFAULT_TASK_BRANCH_TEMPLATE,
      taskProviderDisabled: {},
      taskProviderToggleEpoch: 0,
      editorId: null,
      reduceMotion:
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      startupTarget: 'last',
      profiles: [],
      statsAliases: [],
      agentCommands: [],
      builtinAgents: {},
      orchestraRoles: DEFAULT_ROLES,
      customActions: [],
      repoCustomActions: {},
      quickCommits: [],
      repoQuickCommits: {},
      quickCommitFieldHistory: {},
      repositoryGroups: [],
      repoGroupAssignments: {},
      directoryDefaultGroups: {},
      directoryGroupApplied: {},
      repoJumpShortcuts: {},
      runHooksOverrides: {},
      ai: { provider: 'ollama', apiKey: '', model: 'llama3.1', baseUrl: '' },
      aiProfiles: {},
      aiStatus: 'untested',
      aiKeysMigrated: false,
      aiStyle: DEFAULT_AI_STYLE,
      aiResultAutoOpen: true,
      reviewAgent: null,
      reviewPresetId: 'general',
      reviewPresets: [],
      commitPrefixes: [],
      commitPrefixTemplate: '',
      commitPrefixesOverrides: {},
      commitPrefixTemplateOverrides: {},
      prefixRulesOverrides: {},
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
        get().applyEffectiveAccent();
        get().applyEffectiveGraphColors();
      },
      setAccent: (accent) => {
        set({ accent });
        get().applyEffectiveAccent();
      },
      addCustomAccent: (color) => {
        const clean = color.trim().startsWith('#') ? color.trim() : `#${color.trim()}`;
        if (!hexToHslTriplet(clean)) return;
        const normalized = clean.toLowerCase();
        const s = get();
        const next = s.customAccents.includes(normalized)
          ? s.customAccents
          : [...s.customAccents, normalized];
        set({ customAccents: next, accent: normalized });
        get().applyEffectiveAccent();
      },
      removeCustomAccent: (color) => {
        const s = get();
        const next = s.customAccents.filter((c) => c !== color);
        const nextAccent = s.accent === color ? 'purple' : s.accent;
        set({ customAccents: next, accent: nextAccent });
        get().applyEffectiveAccent();
      },
      setLogoAccentLock: (value) => {
        set({ logoAccentLock: value });
        get().applyEffectiveAccent();
      },
      setRepoLogoAccentLock: (repoPath, value) => {
        const overrides = { ...get().logoAccentLockOverrides };
        if (value === null) delete overrides[repoPath];
        else overrides[repoPath] = value;
        set({ logoAccentLockOverrides: overrides });
        get().applyEffectiveAccent();
      },
      setRepoLogoAccent: (repoLogoAccent, repoPath) =>
        set({ repoLogoAccent, repoLogoAccentPath: repoLogoAccent ? repoPath : null }),
      effectiveLogoAccentLock: (repoPath) => {
        const s = get();
        return effectiveLogoAccentLockFor(s.logoAccentLockOverrides, s.logoAccentLock, repoPath);
      },
      applyEffectiveAccent: () => {
        const s = get();
        const repoLogoAccent =
          s.repoLogoAccent && s.repoLogoAccentPath === accentContext.repoPath
            ? s.repoLogoAccent
            : null;
        const dynamic = getCachedOmarchy()?.accent;
        const base = s.accent === OMARCHY_ACCENT_ID ? (dynamic ?? 'purple') : s.accent;
        applyAccent(
          resolveEffectiveAccent({
            accent: base,
            repoLogoAccent,
            hasLogo: accentContext.hasLogo,
            lockEnabled: s.effectiveLogoAccentLock(accentContext.repoPath),
          }),
        );
      },
      setGraphPreset: (graphPreset) => {
        set({ graphPreset });
        get().applyEffectiveGraphColors();
      },
      setProjectGraphPalette: (projectGraphPalette, repoPath) =>
        set({
          projectGraphPalette,
          projectGraphPalettePath: projectGraphPalette ? repoPath : null,
        }),
      applyEffectiveGraphColors: () => {
        const s = get();
        const palette =
          s.projectGraphPalette && s.projectGraphPalettePath === accentContext.repoPath
            ? s.projectGraphPalette
            : null;
        // The project palette is already rotated by the worktree hue at extraction time.
        const usesProjectPalette = s.graphPreset === 'project' && palette !== null;
        const worktreeShift = usesProjectPalette ? 0 : (accentContext.worktreeHue ?? 0);
        applyGraphColors(
          shiftGraphColors(
            resolveGraphColors(s.graphPreset, themeBase(s.theme), palette),
            worktreeShift + s.graphHueShift,
          ),
        );
      },
      setGraphHueShift: (graphHueShift) => {
        set({ graphHueShift: sanitizeGraphHueShift(graphHueShift) });
        get().applyEffectiveGraphColors();
      },
      setTerminalFont: (terminalFont) => {
        applyTerminalFont(terminalFont);
        set({ terminalFont });
      },
      setTerminalWallpaperDataUrl: (terminalWallpaperDataUrl) =>
        set({ terminalWallpaperDataUrl: sanitizeTerminalWallpaperDataUrl(terminalWallpaperDataUrl) }),
      setTerminalWallpaperOpacity: (terminalWallpaperOpacity) =>
        set({ terminalWallpaperOpacity: sanitizeTerminalWallpaperOpacity(terminalWallpaperOpacity) }),
      setTerminalWallpaperBlurPx: (terminalWallpaperBlurPx) =>
        set({ terminalWallpaperBlurPx: sanitizeTerminalWallpaperBlurPx(terminalWallpaperBlurPx) }),
      setOmarchyWallpaperMirror: (omarchyWallpaperMirror) =>
        set({ omarchyWallpaperMirror: omarchyWallpaperMirror === true }),
      setTerminalCopyOnSelect: (terminalCopyOnSelect) => set({ terminalCopyOnSelect }),
      setAgentTerminalWallpaperDataUrl: (agentTerminalWallpaperDataUrl) =>
        set({
          agentTerminalWallpaperDataUrl: sanitizeTerminalWallpaperDataUrl(agentTerminalWallpaperDataUrl),
        }),
      setAgentTerminalWallpaperOpacity: (agentTerminalWallpaperOpacity) =>
        set({ agentTerminalWallpaperOpacity: sanitizeTerminalWallpaperOpacity(agentTerminalWallpaperOpacity) }),
      setAgentTerminalWallpaperBlurPx: (agentTerminalWallpaperBlurPx) =>
        set({ agentTerminalWallpaperBlurPx: sanitizeTerminalWallpaperBlurPx(agentTerminalWallpaperBlurPx) }),
      setAgentTerminalCopyOnSelect: (agentTerminalCopyOnSelect) => set({ agentTerminalCopyOnSelect }),
      setInterfaceFont: (interfaceFont) => {
        applyInterfaceFont(interfaceFont);
        set({ interfaceFont });
      },
      setInterfaceFontSize: (interfaceFontSize) => {
        const clamped = Math.min(
          INTERFACE_FONT_SIZE_MAX,
          Math.max(INTERFACE_FONT_SIZE_MIN, Math.round(interfaceFontSize)),
        );
        applyInterfaceFontSize(clamped);
        set({ interfaceFontSize: clamped });
      },
      setZoom: (zoom) => {
        const clamped = clampZoom(zoom);
        applyZoom(clamped);
        set({ zoom: clamped });
      },
      zoomIn: () => get().setZoom(get().zoom + ZOOM_STEP),
      zoomOut: () => get().setZoom(get().zoom - ZOOM_STEP),
      zoomReset: () => get().setZoom(1),
      setSshKeyPath: (sshKeyPath) => set({ sshKeyPath }),
      setSshUseAgent: (sshUseAgent) => set({ sshUseAgent }),
      setUseCredentialHelper: (useCredentialHelper) => set({ useCredentialHelper }),
      setAutoFetchMinutes: (autoFetchMinutes) => set({ autoFetchMinutes }),
      setShowPullRequests: (showPullRequests) => set({ showPullRequests }),
      setShowIssues: (showIssues) => set({ showIssues }),
      setCherryPickRecordOrigin: (cherryPickRecordOrigin) => set({ cherryPickRecordOrigin }),
      setConfirmDeleteFile: (confirmDeleteFile) => set({ confirmDeleteFile }),
      setConfirmDeleteBranch: (confirmDeleteBranch) => set({ confirmDeleteBranch }),
      setConfirmHardReset: (confirmHardReset) => set({ confirmHardReset }),
      setConfirmForcePush: (confirmForcePush) => set({ confirmForcePush }),
      setConfirmRemoveWorktree: (confirmRemoveWorktree) => set({ confirmRemoveWorktree }),
      setConfirmDropStash: (confirmDropStash) => set({ confirmDropStash }),
      setConfirmDiscardUnstaged: (confirmDiscardUnstaged) => set({ confirmDiscardUnstaged }),
      setWorktreeRoot: (worktreeRoot) => set({ worktreeRoot }),
      setWorktreeSetupScript: (worktreeSetupScript) => set({ worktreeSetupScript }),
      setWorktreeSetupScriptForRepo: (repoPath, value) => {
        const worktreeSetupScripts = { ...get().worktreeSetupScripts };
        if (value === null) delete worktreeSetupScripts[repoPath];
        else worktreeSetupScripts[repoPath] = value;
        set({ worktreeSetupScripts });
      },
      effectiveWorktreeSetupScript: (repoPath) => {
        const s = get();
        return effectiveWorktreeSetupScriptFor(
          s.worktreeSetupScripts,
          s.worktreeSetupScript,
          repoPath,
        );
      },
      setLinearProject: (repoPath, project) => {
        const linearProjectByRepo = { ...get().linearProjectByRepo };
        if (project === null) delete linearProjectByRepo[repoPath];
        else linearProjectByRepo[repoPath] = project;
        set({ linearProjectByRepo });
      },
      linearProjectFor: (repoPath) => {
        if (!repoPath) return null;
        return get().linearProjectByRepo[repoPath] ?? null;
      },
      setLinearWritebackEnabled: (value) => set({ linearWritebackEnabled: value }),
      setLinearIssueForBranch: (key, ref) => {
        get().setTaskBranchFor(key, ref);
      },
      linearIssueForBranch: (key) => {
        const entry = get().taskBranchFor(key);
        if (!entry || entry.provider !== 'linear') return null;
        return {
          ...entry,
          issueId: entry.taskId,
          identifier: entry.key ?? entry.taskId,
        };
      },
      setTaskBranchFor: (key, ref) => {
        let linearIssueByBranchKey = { ...get().linearIssueByBranchKey };
        if (ref === null) delete linearIssueByBranchKey[key];
        else {
          const linkedAt = ref.linkedAt > 0 ? ref.linkedAt : Date.now();
          linearIssueByBranchKey[key] = {
            provider: ref.provider,
            taskId: ref.taskId,
            key: ref.key,
            linkedAt,
            issueId: ref.taskId,
            identifier: ref.key ?? ref.taskId,
          };
        }
        linearIssueByBranchKey = pruneLinearBranchMappings(linearIssueByBranchKey);
        set({ linearIssueByBranchKey });
      },
      taskBranchFor: (key) => get().linearIssueByBranchKey[key] ?? null,
      setTaskBranchTemplate: (value) => {
        const trimmed = value.trim() || DEFAULT_TASK_BRANCH_TEMPLATE;
        set({ taskBranchTemplate: trimmed.slice(0, 120) });
      },
      setTaskProviderDisabled: (providerId, disabled) => {
        const id = providerId.trim();
        if (!id) return;
        const taskProviderDisabled = { ...get().taskProviderDisabled };
        if (disabled) taskProviderDisabled[id] = true;
        else delete taskProviderDisabled[id];
        set({ taskProviderDisabled, taskProviderToggleEpoch: get().taskProviderToggleEpoch + 1 });
        void import('@/features/tasks/store').then(({ useTasks }) => useTasks.getState().onProviderToggle());
      },
      isTaskProviderDisabled: (providerId) => Boolean(get().taskProviderDisabled[providerId]),
      setEditorId: (editorId) => set({ editorId }),
      setStatsAliases: (aliases) => set({ statsAliases: normalizeStatsAliases(aliases) }),
      addAgentCommand: (command) =>
        set((s) => {
          const id = crypto.randomUUID();
          const entry = { color: '', icon: '', shortcut: '', ...command, id };
          // New agents start as wizards unless the caller picked an emoji.
          if (!entry.avatar && !entry.icon) {
            entry.avatar = seededWizardAvatar(id, entry.color || DEFAULT_AGENT_STYLE.color);
          }
          return { agentCommands: [...s.agentCommands, entry].slice(0, AGENT_COMMAND_MAX) };
        }),
      removeAgentCommand: (id) =>
        set((s) => ({ agentCommands: s.agentCommands.filter((c) => c.id !== id) })),
      updateAgentCommand: (id, patch) =>
        set((s) => ({
          agentCommands: s.agentCommands.map((c) => {
            if (c.id !== id) return c;
            const next = { ...c, ...patch };
            if (!next.avatar) delete next.avatar;
            return next;
          }),
        })),
      setAgentCommands: (commands) =>
        set({ agentCommands: commands.slice(0, AGENT_COMMAND_MAX) }),
      setBuiltinAgent: (id, patch) =>
        set((s) => {
          const prev = s.builtinAgents[id] ?? { color: '', icon: '', shortcut: '' };
          const next = { ...prev, ...patch };
          if (!next.avatar) delete next.avatar;
          if (!next.color && !next.icon && !next.shortcut && !next.avatar) {
            const builtinAgents = { ...s.builtinAgents };
            delete builtinAgents[id];
            return { builtinAgents };
          }
          return { builtinAgents: { ...s.builtinAgents, [id]: next } };
        }),
      setOrchestraRole: (role, patch) =>
        set((s) => ({
          orchestraRoles: sanitizeRoles({
            ...s.orchestraRoles,
            [role]: { ...s.orchestraRoles[role], ...patch },
          }),
        })),
      resetBuiltinAgent: (id) =>
        set((s) => {
          if (!s.builtinAgents[id]) return s;
          const builtinAgents = { ...s.builtinAgents };
          delete builtinAgents[id];
          return { builtinAgents };
        }),
      addCustomAction: (action) =>
        set((s) => ({
          customActions: [
            ...s.customActions,
            {
              ...action,
              id: action.id ?? crypto.randomUUID(),
              icon: action.icon ?? '',
              shortcut: action.shortcut ?? '',
            },
          ].slice(0, CUSTOM_ACTION_MAX),
        })),
      updateCustomAction: (id, patch) =>
        set((s) => ({
          customActions: s.customActions.map((action) =>
            action.id === id ? { ...action, ...patch } : action,
          ),
        })),
      removeCustomAction: (id) =>
        set((s) => ({ customActions: s.customActions.filter((action) => action.id !== id) })),
      setRepoCustomActions: (repoPath, actions) => {
        const repoCustomActions = { ...get().repoCustomActions };
        if (actions === null || actions.length === 0) delete repoCustomActions[repoPath];
        else repoCustomActions[repoPath] = actions.slice(0, CUSTOM_ACTION_MAX);
        set({ repoCustomActions });
      },
      effectiveActions: (repoPath) => {
        const s = get();
        return effectiveActionsFor(s.customActions, s.repoCustomActions, repoPath);
      },
      addQuickCommit: (summary, body, repoPath) => {
        const trimmedSummary = summary.trim();
        if (trimmedSummary.length === 0) return '';
        const commit: QuickCommit = {
          id: crypto.randomUUID(),
          summary: trimmedSummary,
          body: body.trim(),
          createdAt: Date.now(),
          usageCount: 0,
        };
        if (repoPath) {
          const repoQuickCommits = { ...get().repoQuickCommits };
          repoQuickCommits[repoPath] = [...(repoQuickCommits[repoPath] ?? []), commit].slice(
            -QUICK_COMMIT_MAX,
          );
          set({ repoQuickCommits });
        } else {
          set((s) => ({ quickCommits: [...s.quickCommits, commit].slice(-QUICK_COMMIT_MAX) }));
        }
        return commit.id;
      },
      updateQuickCommit: (id, patch, repoPath) => {
        const apply = (commits: QuickCommit[]): QuickCommit[] =>
          sanitizeQuickCommits(
            commits.map((commit) =>
              commit.id === id
                ? {
                    ...commit,
                    ...patch,
                    id: commit.id,
                    createdAt: commit.createdAt,
                  }
                : commit,
            ),
          );
        if (repoPath) {
          const repoQuickCommits = { ...get().repoQuickCommits };
          const current = repoQuickCommits[repoPath] ?? [];
          if (!current.some((commit) => commit.id === id)) return;
          const next = apply(current);
          if (next.length === 0) delete repoQuickCommits[repoPath];
          else repoQuickCommits[repoPath] = next;
          set({ repoQuickCommits });
        } else {
          set((s) => ({ quickCommits: apply(s.quickCommits) }));
        }
      },
      removeQuickCommit: (id, repoPath) => {
        if (repoPath) {
          const repoQuickCommits = { ...get().repoQuickCommits };
          const next = (repoQuickCommits[repoPath] ?? []).filter((commit) => commit.id !== id);
          if (next.length === 0) delete repoQuickCommits[repoPath];
          else repoQuickCommits[repoPath] = next;
          set({ repoQuickCommits });
        } else {
          set((s) => ({ quickCommits: s.quickCommits.filter((commit) => commit.id !== id) }));
        }
      },
      bumpQuickCommitUsage: (id, repoPath) => {
        const bump = (commits: QuickCommit[]): QuickCommit[] =>
          commits.map((commit) =>
            commit.id === id ? { ...commit, usageCount: commit.usageCount + 1 } : commit,
          );
        if (repoPath) {
          const repoQuickCommits = { ...get().repoQuickCommits };
          const current = repoQuickCommits[repoPath] ?? [];
          if (!current.some((commit) => commit.id === id)) return;
          repoQuickCommits[repoPath] = bump(current);
          set({ repoQuickCommits });
        } else {
          set((s) => ({ quickCommits: bump(s.quickCommits) }));
        }
      },
      setQuickCommits: (commits) => set({ quickCommits: sanitizeQuickCommits(commits) }),
      setRepoQuickCommits: (repoPath, commits) => {
        const repoQuickCommits = { ...get().repoQuickCommits };
        if (commits === null || commits.length === 0) delete repoQuickCommits[repoPath];
        else repoQuickCommits[repoPath] = sanitizeQuickCommits(commits);
        set({ repoQuickCommits });
      },
      effectiveQuickCommits: (repoPath) => {
        const s = get();
        return effectiveQuickCommitsFor(s.quickCommits, s.repoQuickCommits, repoPath);
      },
      recordQuickCommitFieldValues: (values) => {
        const history = { ...get().quickCommitFieldHistory };
        for (const [rawKey, rawValue] of Object.entries(values)) {
          const key = rawKey.trim().toLowerCase();
          const value = (rawValue ?? '').trim();
          if (!key || !value) continue;
          const existing = history[key] ?? [];
          history[key] = [value, ...existing.filter((item) => item !== value)].slice(
            0,
            QUICK_COMMIT_FIELD_HISTORY_MAX,
          );
        }
        const keys = Object.keys(history).slice(-QUICK_COMMIT_FIELD_MAX);
        const trimmed: Record<string, string[]> = {};
        for (const key of keys) trimmed[key] = history[key];
        set({ quickCommitFieldHistory: trimmed });
      },
      addRepositoryGroup: (name, colorId = '0') => {
        const trimmed = name.trim();
        const id = crypto.randomUUID();
        set((s) => ({
          repositoryGroups: [
            ...s.repositoryGroups,
            { id, name: trimmed || 'Group', colorId },
          ].slice(0, REPOSITORY_GROUP_MAX),
        }));
        return id;
      },
      updateRepositoryGroup: (id, patch) =>
        set((s) => ({
          repositoryGroups: s.repositoryGroups.map((group) => {
            if (group.id !== id) return group;
            const nextColor = patch.colorId;
            const colorId =
              nextColor && (['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).includes(
                nextColor,
              )
                ? nextColor
                : group.colorId;
            return {
              ...group,
              name: patch.name !== undefined ? patch.name.trim() || group.name : group.name,
              colorId,
            };
          }),
        })),
      removeRepositoryGroup: (id) =>
        set((s) => {
          const assignments = { ...s.repoGroupAssignments };
          for (const [path, gid] of Object.entries(assignments)) {
            if (gid === id) delete assignments[path];
          }
          const defaults = Object.fromEntries(
            Object.entries(s.directoryDefaultGroups).filter(([, gid]) => gid !== id),
          );
          return {
            repositoryGroups: s.repositoryGroups.filter((group) => group.id !== id),
            repoGroupAssignments: assignments,
            directoryDefaultGroups: defaults,
          };
        }),
      setRepoGroupAssignment: (repoPath, groupId) =>
        set((s) => {
          const assignments = { ...s.repoGroupAssignments };
          if (!groupId) delete assignments[repoPath];
          else assignments[repoPath] = groupId;
          return { repoGroupAssignments: assignments };
        }),
      setDirectoryDefaultGroup: (directoryId, groupId) =>
        set((s) => {
          const defaults = { ...s.directoryDefaultGroups };
          if (!groupId) delete defaults[directoryId];
          else defaults[directoryId] = groupId;
          return { directoryDefaultGroups: defaults };
        }),
      assignReposToGroups: (added) =>
        set((s) => {
          const fresh = Object.entries(added).filter(([path]) => !(path in s.repoGroupAssignments));
          if (fresh.length === 0) return s;
          const freshMap = Object.fromEntries(fresh);
          return {
            repoGroupAssignments: { ...s.repoGroupAssignments, ...freshMap },
            directoryGroupApplied: { ...s.directoryGroupApplied, ...freshMap },
          };
        }),
      setRepoJumpShortcut: (repoPath, slot) =>
        set((s) => {
          const shortcuts = { ...s.repoJumpShortcuts };
          for (const [path, value] of Object.entries(shortcuts)) {
            if (value === slot) delete shortcuts[path];
          }
          if (!slot) delete shortcuts[repoPath];
          else shortcuts[repoPath] = slot;
          return { repoJumpShortcuts: shortcuts };
        }),
      setRepoRunHooks: (repoPath, value) => {
        const overrides = { ...get().runHooksOverrides };
        if (value === null) delete overrides[repoPath];
        else overrides[repoPath] = value;
        set({ runHooksOverrides: overrides });
      },
      effectiveRunHooks: (repoPath) => effectiveRunHooksFor(get().runHooksOverrides, repoPath),
      setReduceMotion: (reduceMotion) => {
        applyReduceMotion(reduceMotion);
        set({ reduceMotion });
      },
      setStartupTarget: (startupTarget) => set({ startupTarget }),
      addProfile: (profile) =>
        set((s) => ({
          profiles: [...s.profiles, { ...profile, id: crypto.randomUUID() }],
        })),
      updateProfile: (id, patch) =>
        set((s) => ({
          profiles: s.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        })),
      removeProfile: (id) => set((s) => ({ profiles: s.profiles.filter((p) => p.id !== id) })),
      setAi: (config) => {
        const s = get();
        const ai = { ...s.ai, ...config };
        const { provider, profile } = splitProvider(ai);
        if (config.apiKey !== undefined && config.apiKey !== s.ai.apiKey) {
          void ipc.aiKeySet(provider, config.apiKey).catch((error) => failToast('Saving API key', error));
        }
        const connectionChanged = AI_CONNECTION_KEYS.some((key) => ai[key] !== s.ai[key]);
        set({
          ai,
          aiProfiles: { ...s.aiProfiles, [provider]: profile },
          aiStatus: connectionChanged ? staleStatus(s.aiStatus) : s.aiStatus,
        });
      },
      setAiStatus: (aiStatus) => set({ aiStatus }),
      setAiResultAutoOpen: (aiResultAutoOpen) => set({ aiResultAutoOpen }),
      setAiProvider: (provider) => {
        const s = get();
        if (provider === s.ai.provider) return;
        const current = splitProvider(s.ai);
        const next = s.aiProfiles[provider] ?? defaultProfile(provider);
        set({
          ai: { provider, ...next },
          aiProfiles: {
            ...s.aiProfiles,
            [current.provider]: current.profile,
            [provider]: next,
          },
          aiStatus: staleStatus(s.aiStatus),
        });
        if (!next.apiKey) void loadAiKey(provider);
      },
      setCommitStyle: (style) =>
        set((s) => ({ aiStyle: { ...s.aiStyle, commit: { ...s.aiStyle.commit, ...style } } })),
      setReviewStyle: (style) =>
        set((s) => ({ aiStyle: { ...s.aiStyle, review: { ...s.aiStyle.review, ...style } } })),
      setReviewAgent: (reviewAgent) => set({ reviewAgent }),
      setReviewPresetId: (reviewPresetId) => set({ reviewPresetId }),
      setReviewPresets: (presets) => set({ reviewPresets: presets.slice(0, 20) }),
      setAtomicStyle: (style) =>
        set((s) => ({ aiStyle: { ...s.aiStyle, atomic: { ...s.aiStyle.atomic, ...style } } })),
      setCommitPrefixes: (lists) =>
        set({ commitPrefixes: lists.slice(0, COMMIT_PREFIX_MAX) }),
      setCommitPrefixTemplate: (commitPrefixTemplate) => set({ commitPrefixTemplate }),
      setRepoCommitPrefixes: (repoPath, lists) => {
        const overrides = { ...get().commitPrefixesOverrides };
        if (lists === null) delete overrides[repoPath];
        else overrides[repoPath] = lists.slice(0, COMMIT_PREFIX_MAX);
        set({ commitPrefixesOverrides: overrides });
      },
      setRepoCommitPrefixTemplate: (repoPath, template) => {
        const overrides = { ...get().commitPrefixTemplateOverrides };
        if (template === null) delete overrides[repoPath];
        else overrides[repoPath] = template;
        set({ commitPrefixTemplateOverrides: overrides });
      },
      setRepoPrefixRules: (repoPath, rules) => {
        const overrides = { ...get().prefixRulesOverrides };
        if (rules === null) delete overrides[repoPath];
        else overrides[repoPath] = [...rules];
        set({ prefixRulesOverrides: overrides });
      },
      effectiveCommitPrefixes: (repoPath) => {
        const s = get();
        return effectiveCommitPrefixesFor(s.commitPrefixesOverrides, s.commitPrefixes, repoPath);
      },
      effectiveCommitPrefixTemplate: (repoPath) => {
        const s = get();
        return effectiveCommitPrefixTemplateFor(
          s.commitPrefixTemplateOverrides,
          s.commitPrefixTemplate,
          repoPath,
        );
      },
      effectivePrefixRules: (repoPath) => {
        const s = get();
        return effectivePrefixRulesFor(
          s.prefixRulesOverrides,
          s.aiStyle.commit.prefixRules,
          repoPath,
        );
      },
      effectiveCommitStyle: (repoPath) => {
        const s = get();
        return {
          ...s.aiStyle.commit,
          prefixRules: effectivePrefixRulesFor(
            s.prefixRulesOverrides,
            s.aiStyle.commit.prefixRules,
            repoPath,
          ),
        };
      },
    }),
    {
      name: 'gitmoire-settings',
      partialize: partializeSettings,
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<SettingsState>;
        if (
          stored.theme === ('dark' as Theme) ||
          !stored.theme ||
          (stored.theme !== 'omarchy' && !THEMES.some((t) => t.id === stored.theme))
        ) {
          stored.theme = stored.theme === ('light' as Theme) ? 'dark-magic-light' : 'dark-magic';
        }
        return {
          ...current,
          ...stored,
          customAccents: stored.customAccents ?? [],
          logoAccentLock: stored.logoAccentLock ?? true,
          logoAccentLockOverrides: sanitizeLogoAccentOverrides(stored.logoAccentLockOverrides),
          repoLogoAccent: null,
          repoLogoAccentPath: null,
          graphPreset: (stored as { graphPreset?: GraphPresetId }).graphPreset ?? 'gitmoire',
          graphHueShift: sanitizeGraphHueShift((stored as { graphHueShift?: unknown }).graphHueShift),
          projectGraphPalette: null,
          projectGraphPalettePath: null,
          statsAliases: normalizeStatsAliases(stored.statsAliases),
          terminalFont: sanitizeTerminalFont(stored.terminalFont),
          terminalWallpaperDataUrl: sanitizeTerminalWallpaperDataUrl(
            (stored as { terminalWallpaperDataUrl?: unknown }).terminalWallpaperDataUrl,
          ),
          terminalWallpaperOpacity: sanitizeTerminalWallpaperOpacity(
            (stored as { terminalWallpaperOpacity?: unknown }).terminalWallpaperOpacity,
          ),
          terminalWallpaperBlurPx: sanitizeTerminalWallpaperBlurPx(
            (stored as { terminalWallpaperBlurPx?: unknown }).terminalWallpaperBlurPx,
          ),
          terminalCopyOnSelect: stored.terminalCopyOnSelect ?? false,
          agentTerminalWallpaperDataUrl: sanitizeTerminalWallpaperDataUrl(
            (stored as { agentTerminalWallpaperDataUrl?: unknown }).agentTerminalWallpaperDataUrl,
          ),
          agentTerminalWallpaperOpacity: sanitizeTerminalWallpaperOpacity(
            (stored as { agentTerminalWallpaperOpacity?: unknown }).agentTerminalWallpaperOpacity,
          ),
          agentTerminalWallpaperBlurPx: sanitizeTerminalWallpaperBlurPx(
            (stored as { agentTerminalWallpaperBlurPx?: unknown }).agentTerminalWallpaperBlurPx,
          ),
          omarchyWallpaperMirror:
            (stored as { omarchyWallpaperMirror?: unknown }).omarchyWallpaperMirror === true,
          agentTerminalCopyOnSelect: (stored as { agentTerminalCopyOnSelect?: unknown }).agentTerminalCopyOnSelect === true,
          interfaceFont: sanitizeInterfaceFont(stored.interfaceFont),
          interfaceFontSize: sanitizeInterfaceFontSize(stored.interfaceFontSize),
          ai: {
            ...current.ai,
            ...(stored.ai && typeof stored.ai === 'object' ? stored.ai : {}),
          },
          aiProfiles: sanitizeAiProfiles(stored.aiProfiles),
          aiStyle: {
            ...current.aiStyle,
            ...(stored.aiStyle ?? {}),
            commit: { ...current.aiStyle.commit, ...(stored.aiStyle?.commit ?? {}) },
            review: { ...current.aiStyle.review, ...(stored.aiStyle?.review ?? {}) },
            atomic: { ...current.aiStyle.atomic, ...(stored.aiStyle?.atomic ?? {}) },
          },
          reviewAgent:
            typeof stored.reviewAgent === 'string' && stored.reviewAgent.trim()
              ? stored.reviewAgent.trim()
              : null,
          reviewPresetId:
            typeof stored.reviewPresetId === 'string' && stored.reviewPresetId.trim()
              ? stored.reviewPresetId.trim()
              : 'general',
          reviewPresets: sanitizeReviewPresets(stored.reviewPresets),
          agentCommands: sanitizeAgentCommands(stored.agentCommands),
          builtinAgents:
            stored.builtinAgents === undefined && !isTauri()
              ? demoBuiltinAgentAvatars()
              : sanitizeBuiltinAgentOverrides(stored.builtinAgents),
          orchestraRoles: sanitizeRoles(stored.orchestraRoles),
          customActions: sanitizeCustomActions(stored.customActions),
          repoCustomActions: sanitizeRepoCustomActions(stored.repoCustomActions),
          quickCommits: sanitizeQuickCommits(stored.quickCommits),
          repoQuickCommits: sanitizeRepoQuickCommits(stored.repoQuickCommits),
          quickCommitFieldHistory: sanitizeQuickCommitFieldHistory(
            (stored as { quickCommitFieldHistory?: unknown }).quickCommitFieldHistory,
          ),
          repositoryGroups: sanitizeRepositoryGroups(stored.repositoryGroups),
          repoGroupAssignments: sanitizeRepoGroupAssignments(stored.repoGroupAssignments),
          directoryDefaultGroups: sanitizeRepoGroupAssignments(
            (stored as { directoryDefaultGroups?: unknown }).directoryDefaultGroups,
          ),
          directoryGroupApplied: sanitizeRepoGroupAssignments(
            (stored as { directoryGroupApplied?: unknown }).directoryGroupApplied,
          ),
          repoJumpShortcuts: sanitizeRepoJumpShortcuts(stored.repoJumpShortcuts),
          runHooksOverrides: sanitizeLogoAccentOverrides(stored.runHooksOverrides),
          commitPrefixes: stored.commitPrefixes ?? [],
          commitPrefixTemplate: stored.commitPrefixTemplate ?? '',
          confirmDeleteFile: stored.confirmDeleteFile ?? true,
          confirmDeleteBranch: stored.confirmDeleteBranch ?? true,
          confirmHardReset: stored.confirmHardReset ?? true,
          confirmForcePush: stored.confirmForcePush ?? true,
          confirmRemoveWorktree: stored.confirmRemoveWorktree ?? true,
          confirmDropStash: stored.confirmDropStash ?? true,
          confirmDiscardUnstaged: stored.confirmDiscardUnstaged ?? true,
          commitPrefixesOverrides: sanitizeCommitPrefixesOverrides(stored.commitPrefixesOverrides),
          commitPrefixTemplateOverrides: sanitizeCommitPrefixTemplateOverrides(
            stored.commitPrefixTemplateOverrides,
          ),
          prefixRulesOverrides: sanitizePrefixRulesOverrides(stored.prefixRulesOverrides),
          worktreeSetupScripts: sanitizeWorktreeSetupScripts(stored.worktreeSetupScripts),
          linearProjectByRepo: sanitizeLinearProjects(stored.linearProjectByRepo),
          linearWritebackEnabled: (stored as { linearWritebackEnabled?: unknown }).linearWritebackEnabled === true,
          linearIssueByBranchKey: sanitizeLinearBranchIssues(
            (stored as { linearIssueByBranchKey?: unknown }).linearIssueByBranchKey ??
              (stored as { taskByBranchKey?: unknown }).taskByBranchKey,
          ),
          taskBranchTemplate:
            typeof (stored as { taskBranchTemplate?: unknown }).taskBranchTemplate === 'string' &&
            (stored as { taskBranchTemplate: string }).taskBranchTemplate.trim()
              ? (stored as { taskBranchTemplate: string }).taskBranchTemplate.trim().slice(0, 120)
              : DEFAULT_TASK_BRANCH_TEMPLATE,
          taskProviderDisabled: sanitizeTaskProviderDisabled(
            (stored as { taskProviderDisabled?: unknown }).taskProviderDisabled,
          ),
          startupTarget: stored.startupTarget === 'home' ? 'home' : 'last',
          showPullRequests: stored.showPullRequests ?? true,
          showIssues:
            typeof (stored as { showIssues?: unknown }).showIssues === 'boolean'
              ? (stored as { showIssues: boolean }).showIssues
              : (stored.showPullRequests ?? true),
        };
      },
      onRehydrateStorage: () => (state) => {
        applyInterfaceFont(sanitizeInterfaceFont(state?.interfaceFont));
        applyTerminalFont(sanitizeTerminalFont(state?.terminalFont));
        applyInterfaceFontSize(sanitizeInterfaceFontSize(state?.interfaceFontSize));
        applyTheme(state?.theme ?? 'dark-magic');
        const zoom = state?.zoom ?? 1;
        if (zoom !== 1) applyZoom(zoom);
        if (state) useSettings.getState().applyEffectiveAccent();
        if (state) useSettings.getState().applyEffectiveGraphColors();
        applyReduceMotion(state?.reduceMotion ?? false);
        if (state && Object.keys(state.aiProfiles ?? {}).length === 0) {
          const { provider, profile } = splitProvider(state.ai);
          state.aiProfiles = { [provider]: profile };
        }
        if (!state) return;
        const migrate = !state.aiKeysMigrated;
        if (migrate) {
          const plaintext: Array<[AiProviderKind, string]> = [];
          for (const [provider, profile] of Object.entries(state.aiProfiles ?? {})) {
            if (profile?.apiKey) plaintext.push([provider as AiProviderKind, profile.apiKey]);
          }
          if (state.ai.apiKey && !plaintext.some(([provider]) => provider === state.ai.provider)) {
            plaintext.push([state.ai.provider, state.ai.apiKey]);
          }
          void Promise.all(plaintext.map(([provider, key]) => ipc.aiKeySet(provider, key)))
            .then(() => useSettings.setState({ aiKeysMigrated: true }))
            .catch((error) => failToast('Moving API keys to the system keychain', error));
        }
        const active = state.ai.provider;
        queueMicrotask(() => {
          if (!useSettings.getState().ai.apiKey) void loadAiKey(active).catch(() => undefined);
        });
      },
    },
  ),
);
