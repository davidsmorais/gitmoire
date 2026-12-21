import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WizardAvatar } from '@/features/agents/wizard/WizardAvatar';
import {
  DEFAULT_WIZARD_AVATAR,
  defaultWizardAvatarFor,
  randomWizardAvatar,
  sanitizeWizardAvatar,
  withWizardVariant,
} from '@/features/agents/wizard/sanitize';
import { normalizeHexDraft, shadeColor } from '@/features/agents/wizard/palette';
import { BODY_ANCHORS, PARTS } from '@/features/agents/wizard/parts';
import { BODY_IDS, PART_IDS, type OptionalPartKey, type WizardAvatar as WizardAvatarData } from '@/features/agents/wizard/types';
import { KNOWN_AGENT_STYLES } from '@/features/agents/agentStyle';

function makeMemoryStorage(seed: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function stubBrowser(storage: unknown) {
  vi.stubGlobal('window', { localStorage: storage, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', {
    documentElement: {
      classList: { toggle() {}, remove() {}, add() {} },
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
    },
  });
  vi.stubGlobal('localStorage', storage);
}

const OPTIONAL: OptionalPartKey[] = ['hat', 'eyes', 'mouth', 'staff', 'cape'];

function bare(bodyId: (typeof BODY_IDS)[number]): WizardAvatarData {
  return {
    v: 1,
    body: { id: bodyId, color: '#F5D0A9' },
    hat: { id: 'none', color: '#8C15F9' },
    eyes: { id: 'none', color: '#1E293B' },
    mouth: { id: 'none', color: '#E2E8F0' },
    staff: { id: 'none', color: '#F59E0B' },
    cape: { id: 'none', color: '#4796E3' },
  };
}

function numbersIn(markup: string): number[] {
  const values: number[] = [];
  for (const match of markup.matchAll(/\s(?:d|cx|cy|x|y)="([^"]+)"/g)) {
    for (const n of match[1].match(/-?\d+(?:\.\d+)?/g) ?? []) values.push(Number(n));
  }
  return values;
}

describe('sanitizeWizardAvatar', () => {
  it('round-trips valid avatars through JSON', () => {
    expect(sanitizeWizardAvatar(DEFAULT_WIZARD_AVATAR)).toStrictEqual(DEFAULT_WIZARD_AVATAR);
    for (let i = 0; i < 25; i += 1) {
      const avatar = randomWizardAvatar();
      expect(sanitizeWizardAvatar(JSON.parse(JSON.stringify(avatar)))).toStrictEqual(avatar);
    }
  });

  it('rejects non-objects and versions other than 1', () => {
    expect(sanitizeWizardAvatar(undefined)).toBeUndefined();
    expect(sanitizeWizardAvatar('wizard')).toBeUndefined();
    expect(sanitizeWizardAvatar([])).toBeUndefined();
    expect(sanitizeWizardAvatar({ ...DEFAULT_WIZARD_AVATAR, v: 2 })).toBeUndefined();
    expect(sanitizeWizardAvatar({ ...DEFAULT_WIZARD_AVATAR, v: '1' })).toBeUndefined();
  });

  it('falls back to defaults for unknown ids, bad colors and missing parts', () => {
    const result = sanitizeWizardAvatar({
      v: 1,
      body: { id: 'none', color: 'red' },
      hat: { id: 'sombrero', color: '#123456' },
      eyes: { id: 'none', color: '#12345' },
      mouth: 'beard',
    });
    expect(result).toStrictEqual({
      v: 1,
      body: { id: DEFAULT_WIZARD_AVATAR.body.id, color: DEFAULT_WIZARD_AVATAR.body.color },
      hat: { id: DEFAULT_WIZARD_AVATAR.hat.id, color: '#123456' },
      eyes: { id: 'none', color: DEFAULT_WIZARD_AVATAR.eyes.color },
      mouth: DEFAULT_WIZARD_AVATAR.mouth,
      staff: DEFAULT_WIZARD_AVATAR.staff,
      cape: DEFAULT_WIZARD_AVATAR.cape,
    });
  });

  it('seeds defaults per agent deterministically from the agent color', () => {
    const claude = defaultWizardAvatarFor('claude');
    expect(defaultWizardAvatarFor('claude')).toStrictEqual(claude);
    expect(claude.hat.color).toBe(KNOWN_AGENT_STYLES.claude.color);
    expect(claude.cape.color).toBe(KNOWN_AGENT_STYLES.claude.color);
    expect(sanitizeWizardAvatar(defaultWizardAvatarFor('some-custom-id'))).toBeDefined();
  });
});

describe('palette helpers', () => {
  it('shades a hex color darker and stays a valid hex', () => {
    expect(shadeColor('#FFFFFF')).toMatch(/^#[0-9A-F]{6}$/);
    expect(shadeColor('#FFFFFF')).not.toBe('#FFFFFF');
    expect(shadeColor('#000000')).toBe('#000000');
    expect(shadeColor('not a color')).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('accepts pasted hex with or without # and rejects malformed input', () => {
    expect(normalizeHexDraft(' #d97757 ')).toBe('#D97757');
    expect(normalizeHexDraft('10a37f')).toBe('#10A37F');
    expect(normalizeHexDraft('#12')).toBeNull();
    expect(normalizeHexDraft('#GGGGGG')).toBeNull();
    expect(normalizeHexDraft('rgb(1,2,3)')).toBeNull();
  });
});

describe('WizardAvatar rendering', () => {
  it('renders every body with every part variant without throwing', () => {
    for (const bodyId of BODY_IDS) {
      for (const key of OPTIONAL) {
        for (const id of ['none', ...PART_IDS[key]]) {
          const avatar = { ...bare(bodyId), [key]: { id, color: '#D97757' } } as WizardAvatarData;
          const markup = renderToStaticMarkup(createElement(WizardAvatar, { avatar, size: 16 }));
          expect(markup).toContain('role="img"');
          expect(markup).toContain('aria-label=');
        }
      }
    }
  });

  it('keeps every part inside the 64x64 viewBox for every body', () => {
    for (const bodyId of BODY_IDS) {
      const anchor = BODY_ANCHORS[bodyId];
      for (const key of ['body', ...OPTIONAL] as const) {
        const ids = key === 'body' ? [bodyId] : PART_IDS[key];
        for (const id of ids) {
          const element = PARTS[key][id]({ main: '#D97757', dark: '#7A4130' }, anchor);
          const markup = renderToStaticMarkup(createElement('svg', null, element));
          for (const n of numbersIn(markup)) {
            expect(n, `${bodyId}/${key}/${id}`).toBeGreaterThanOrEqual(0);
            expect(n, `${bodyId}/${key}/${id}`).toBeLessThanOrEqual(64);
          }
        }
      }
    }
  });

  it('leaves no stray elements behind for hidden parts', () => {
    for (const bodyId of BODY_IDS) {
      const markup = renderToStaticMarkup(createElement(WizardAvatar, { avatar: bare(bodyId) }));
      expect(markup.match(/<g>/g) ?? []).toHaveLength(1);
    }
  });

  it('renders the title when one is given', () => {
    const markup = renderToStaticMarkup(
      createElement(WizardAvatar, { avatar: DEFAULT_WIZARD_AVATAR, title: 'Claude <wizard>' }),
    );
    expect(markup).toContain('<title>Claude &lt;wizard&gt;</title>');
    expect(markup).toContain('aria-label="Claude &lt;wizard&gt;"');
  });
});

describe('persisted state without avatar', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('loads old agent commands and built-in overrides unchanged', async () => {
    stubBrowser(makeMemoryStorage());
    const { sanitizeAgentCommands, sanitizeBuiltinAgentOverrides } = await import('@/features/settings/store');
    const commands = [{ id: 'a', name: 'Claude', program: 'claude', args: ['--x'], color: '#D97757', icon: '✳️', shortcut: 'alt+shift+1' }];
    expect(sanitizeAgentCommands(commands)).toStrictEqual(commands);
    const overrides = { claude: { color: '#10A37F', icon: '🧠', shortcut: '' } };
    expect(sanitizeBuiltinAgentOverrides(overrides)).toStrictEqual(overrides);
  });

  it('keeps a valid avatar and drops an unsupported one', async () => {
    stubBrowser(makeMemoryStorage());
    const { sanitizeAgentCommands, sanitizeBuiltinAgentOverrides } = await import('@/features/settings/store');
    const base = { id: 'a', name: 'A', program: 'a', args: [], color: '', icon: '', shortcut: '' };
    expect(sanitizeAgentCommands([{ ...base, avatar: DEFAULT_WIZARD_AVATAR }])[0].avatar).toStrictEqual(DEFAULT_WIZARD_AVATAR);
    expect(sanitizeAgentCommands([{ ...base, avatar: { ...DEFAULT_WIZARD_AVATAR, v: 3 } }])[0]).toStrictEqual(base);
    expect(sanitizeBuiltinAgentOverrides({ codex: { avatar: DEFAULT_WIZARD_AVATAR } })).toStrictEqual({
      codex: { color: '', icon: '', shortcut: '', avatar: DEFAULT_WIZARD_AVATAR },
    });
  });

  it('rehydrates old agent recents unchanged', async () => {
    const recents = [
      { name: 'Claude Code', program: 'claude', args: [], commandId: 'detected:claude', color: '#D97757', icon: '✳️', repoPath: '/r', closedAt: 1 },
    ];
    const storage = makeMemoryStorage({ 'gitmoire-agents': JSON.stringify({ state: { recents }, version: 0 }) });
    stubBrowser(storage);
    const { useAgents, sanitizeRecentAvatars } = await import('@/features/agents/store');
    await useAgents.persist.rehydrate();
    expect(useAgents.getState().recents).toStrictEqual(recents);
    expect(sanitizeRecentAvatars([{ ...recents[0], avatar: { v: 9 } }])).toStrictEqual(recents);
  });

  it('threads the avatar from launch to tab to recent and back', async () => {
    stubBrowser(makeMemoryStorage());
    const { useAgents } = await import('@/features/agents/store');
    const id = useAgents.getState().openAgent('/r', { name: 'W', program: 'w', commandId: 'custom:w', avatar: DEFAULT_WIZARD_AVATAR });
    expect(useAgents.getState().tabs[0].avatar).toStrictEqual(DEFAULT_WIZARD_AVATAR);
    useAgents.getState().closeAgent(id);
    const recent = useAgents.getState().recents[0];
    expect(recent.avatar).toStrictEqual(DEFAULT_WIZARD_AVATAR);
    useAgents.getState().resumeRecent('/r', recent);
    expect(useAgents.getState().tabs[0].avatar).toStrictEqual(DEFAULT_WIZARD_AVATAR);
  });
});

describe('live avatar lookup', () => {
  it('prefers the current settings for custom and detected agents', async () => {
    stubBrowser(makeMemoryStorage());
    const { avatarForCommandId } = await import('@/features/agents/agentAvatar');
    const fresh = defaultWizardAvatarFor('fresh');
    const state = {
      agentCommands: [{ id: 'x', name: 'X', program: 'x', args: [], color: '', icon: '', shortcut: '', avatar: fresh }],
      builtinAgents: { claude: { color: '', icon: '', shortcut: '' } },
    };
    expect(avatarForCommandId(state, 'custom:x', DEFAULT_WIZARD_AVATAR)).toBe(fresh);
    expect(avatarForCommandId(state, 'custom:gone', DEFAULT_WIZARD_AVATAR)).toBe(DEFAULT_WIZARD_AVATAR);
    expect(avatarForCommandId(state, 'detected:claude', DEFAULT_WIZARD_AVATAR)).toBeUndefined();
    expect(avatarForCommandId(state, 'detected:codex', DEFAULT_WIZARD_AVATAR)).toBeUndefined();
    expect(avatarForCommandId(state, 'detected:unknown', DEFAULT_WIZARD_AVATAR)).toBe(DEFAULT_WIZARD_AVATAR);
    const emoji = { ...state, builtinAgents: { claude: { color: '', icon: '\u{1F916}', shortcut: '' } } };
    expect(avatarForCommandId(emoji, 'detected:claude', DEFAULT_WIZARD_AVATAR)).toBeUndefined();
    const picked = { ...state, builtinAgents: { claude: { color: '', icon: '', shortcut: '', avatar: fresh } } };
    expect(avatarForCommandId(picked, 'detected:claude', DEFAULT_WIZARD_AVATAR)).toBe(fresh);
    expect(avatarForCommandId(state, undefined, DEFAULT_WIZARD_AVATAR)).toBe(DEFAULT_WIZARD_AVATAR);
  });
});

describe('8-bit wizards', () => {
  const pixel = withWizardVariant(DEFAULT_WIZARD_AVATAR, '8bit');

  it('renders every body with every part variant as 32x32 pixel art', () => {
    for (const body of BODY_IDS) {
      for (const key of Object.keys(PART_IDS) as (keyof typeof PART_IDS)[]) {
        if (key === 'body') continue;
        for (const id of PART_IDS[key]) {
          const avatar = { ...pixel, body: { ...pixel.body, id: body }, [key]: { ...pixel[key], id } } as WizardAvatarData;
          const svg = renderToStaticMarkup(createElement(WizardAvatar, { avatar }));
          expect(svg).toContain('viewBox="0 0 32 32"');
          expect(svg).toContain('shape-rendering="crispEdges"');
          expect(svg).not.toMatch(/<(circle|ellipse)/);
        }
      }
    }
  });

  it('keeps every pixel run on the 32x32 grid', () => {
    for (const body of BODY_IDS) {
      const svg = renderToStaticMarkup(
        createElement(WizardAvatar, { avatar: { ...pixel, body: { ...pixel.body, id: body }, cape: { ...pixel.cape, id: 'long' } } }),
      );
      for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) {
        expect(Number(y)).toBeLessThan(32);
        expect(Number(x) + Number(w)).toBeLessThanOrEqual(32);
      }
    }
  });

  it('lets the prop override the saved style', () => {
    expect(renderToStaticMarkup(createElement(WizardAvatar, { avatar: pixel, variant: 'vector' }))).toContain('viewBox="0 0 64 64"');
    expect(renderToStaticMarkup(createElement(WizardAvatar, { avatar: DEFAULT_WIZARD_AVATAR, variant: '8bit' }))).toContain(
      'viewBox="0 0 32 32"',
    );
  });

  it('saves only the 8-bit style and drops unknown ones', () => {
    expect(sanitizeWizardAvatar(JSON.parse(JSON.stringify(pixel)))?.variant).toBe('8bit');
    expect(sanitizeWizardAvatar({ ...DEFAULT_WIZARD_AVATAR, variant: 'oil-paint' })).not.toHaveProperty('variant');
    expect(withWizardVariant(pixel, 'vector')).toEqual(DEFAULT_WIZARD_AVATAR);
  });
});
