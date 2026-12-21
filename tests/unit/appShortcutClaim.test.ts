import { beforeEach, describe, expect, it } from 'vitest';
import { isAppShortcutClaim } from '@/features/terminal/appShortcutClaim';
import { binding } from '@/shared/keymap';
import { setLiveScopesForPath } from '@/shared/liveScopes';
import { matches } from '@/shared/useShortcuts';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({
    key: k,
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  }) as KeyboardEvent;

const onRoute = (pathname: string) => setLiveScopesForPath(pathname);

beforeEach(() => {
  onRoute('/repo');
});

describe('app shortcut claim', () => {
  it('hands the agents view toggle up on every route', () => {
    for (const route of ['/repo', '/agents', '/welcome']) {
      onRoute(route);
      expect(isAppShortcutClaim(key('a', { altKey: true, code: 'KeyA' }))).toBe(true);
    }
  });

  it('claims the toggle by physical key when Option reports a symbol', () => {
    expect(isAppShortcutClaim(key('å', { altKey: true, code: 'KeyA' }))).toBe(true);
  });

  it('claims by reported key when the code belongs to another letter', () => {
    expect(isAppShortcutClaim(key('a', { altKey: true, code: 'KeyQ' }))).toBe(true);
  });

  it('only claims keys the shortcut matcher actually answers', () => {
    const event = key('a', { altKey: true, code: 'KeyA' });
    expect(isAppShortcutClaim(event)).toBe(true);
    expect(binding('agent.togglePane').keys.some((combo) => matches(event, combo))).toBe(true);
  });

  it('tolerates AltGr reported as ctrl+alt', () => {
    expect(isAppShortcutClaim(key('a', { altKey: true, ctrlKey: true, code: 'KeyA' }))).toBe(true);
  });

  it('claims the sidebar toggle on the repository and agents routes', () => {
    for (const route of ['/repo', '/agents']) {
      onRoute(route);
      expect(isAppShortcutClaim(key('b', { ctrlKey: true, code: 'KeyB' }))).toBe(true);
    }
  });

  it('leaves the sidebar toggle to the terminal on the home route', () => {
    onRoute('/welcome');
    expect(isAppShortcutClaim(key('b', { ctrlKey: true, code: 'KeyB' }))).toBe(false);
  });

  it('keeps AltGr letters out of the sidebar toggle claim', () => {
    expect(isAppShortcutClaim(key('b', { ctrlKey: true, altKey: true, code: 'KeyB' }))).toBe(false);
  });

  it('claims the inspector toggle only on the repository route', () => {
    expect(isAppShortcutClaim(key('B', { ctrlKey: true, shiftKey: true, code: 'KeyB' }))).toBe(true);
    onRoute('/agents');
    expect(isAppShortcutClaim(key('B', { ctrlKey: true, shiftKey: true, code: 'KeyB' }))).toBe(false);
  });

  it('claims every repository jump digit on the agents route', () => {
    onRoute('/agents');
    for (let digit = 1; digit <= 9; digit++) {
      expect(isAppShortcutClaim(key(String(digit), { ctrlKey: true, code: `Digit${digit}` }))).toBe(
        true,
      );
    }
    expect(isAppShortcutClaim(key('3', { ctrlKey: true, code: 'Numpad3' }))).toBe(true);
  });

  it('leaves repository jump digits to the repository route on purpose', () => {
    expect(isAppShortcutClaim(key('3', { ctrlKey: true, code: 'Digit3' }))).toBe(false);
    onRoute('/welcome');
    expect(isAppShortcutClaim(key('1', { ctrlKey: true, code: 'Digit1' }))).toBe(false);
  });

  it('leaves plain typing to the terminal', () => {
    expect(isAppShortcutClaim(key('a', { code: 'KeyA' }))).toBe(false);
    expect(isAppShortcutClaim(key('b', { code: 'KeyB' }))).toBe(false);
    expect(isAppShortcutClaim(key('3', { code: 'Digit3' }))).toBe(false);
  });

  it('leaves shift and meta combos to the terminal', () => {
    expect(isAppShortcutClaim(key('A', { altKey: true, shiftKey: true, code: 'KeyA' }))).toBe(false);
    expect(isAppShortcutClaim(key('a', { altKey: true, metaKey: true, code: 'KeyA' }))).toBe(false);
    onRoute('/agents');
    expect(isAppShortcutClaim(key('B', { ctrlKey: true, shiftKey: true, code: 'KeyB' }))).toBe(false);
  });

  it('leaves unclaimed alt keys to the terminal', () => {
    onRoute('/agents');
    expect(isAppShortcutClaim(key('f', { altKey: true, code: 'KeyF' }))).toBe(false);
    expect(isAppShortcutClaim(key('.', { altKey: true, code: 'Period' }))).toBe(false);
  });

  it('claims the agent and terminal alt bindings in both views', () => {
    for (const route of ['/repo', '/agents']) {
      onRoute(route);
      for (const letter of ['a', 't', 'o', 'p']) {
        expect(
          isAppShortcutClaim(key(letter.toUpperCase(), { altKey: true, code: `Key${letter.toUpperCase()}` })),
        ).toBe(true);
      }
    }
    onRoute('/agents');
    expect(isAppShortcutClaim(key('1', { altKey: true, code: 'Digit1' }))).toBe(true);
    expect(isAppShortcutClaim(key('å', { altKey: true, code: 'KeyA' }))).toBe(true);
    expect(isAppShortcutClaim(key('ArrowLeft', { altKey: true }))).toBe(true);
    onRoute('/repo');
    expect(isAppShortcutClaim(key('1', { altKey: true, code: 'Digit1' }))).toBe(false);
    expect(isAppShortcutClaim(key('ArrowLeft', { altKey: true }))).toBe(false);
  });

  it('claims the agents ctrl shortcuts that open tabs and terminals', () => {
    onRoute('/agents');
    expect(isAppShortcutClaim(key('t', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('`', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('w', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('ArrowUp', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('ArrowDown', { ctrlKey: true, shiftKey: true }))).toBe(true);
    onRoute('/repo');
    expect(isAppShortcutClaim(key('t', { ctrlKey: true }))).toBe(false);
  });

  it('claims terminal pane and panel shortcuts in both views', () => {
    for (const route of ['/repo', '/agents']) {
      onRoute(route);
      expect(isAppShortcutClaim(key('D', { ctrlKey: true, shiftKey: true }))).toBe(true);
      expect(isAppShortcutClaim(key('W', { ctrlKey: true, shiftKey: true }))).toBe(true);
    }
    onRoute('/repo');
    expect(isAppShortcutClaim(key('[', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key(']', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('`', { ctrlKey: true }))).toBe(true);
    expect(isAppShortcutClaim(key('e', { ctrlKey: true, shiftKey: true }))).toBe(true);
  });

  it('claims reopen last closed tab on every route', () => {
    for (const route of ['/repo', '/agents', '/welcome']) {
      onRoute(route);
      const event = key('T', { ctrlKey: true, shiftKey: true, code: 'KeyT' });
      expect(isAppShortcutClaim(event)).toBe(true);
      expect(binding('app.reopenClosedTab').keys.some((combo) => matches(event, combo))).toBe(true);
    }
  });

  it('claims ctrl+a stage all and ctrl+p push over the repository terminal', () => {
    onRoute('/repo');
    expect(isAppShortcutClaim(key('a', { ctrlKey: true, code: 'KeyA' }))).toBe(true);
    expect(isAppShortcutClaim(key('p', { ctrlKey: true, code: 'KeyP' }))).toBe(true);
    expect(binding('git.stageAll').keys.some((combo) => matches(key('a', { ctrlKey: true }), combo))).toBe(true);
    expect(binding('git.push').keys.some((combo) => matches(key('p', { ctrlKey: true }), combo))).toBe(true);
  });

  it('leaves plain a and p to the terminal', () => {
    onRoute('/repo');
    expect(isAppShortcutClaim(key('a', { code: 'KeyA' }))).toBe(false);
    expect(isAppShortcutClaim(key('p', { code: 'KeyP' }))).toBe(false);
  });

  it('leaves shell control keys to the terminal', () => {
    onRoute('/repo');
    expect(isAppShortcutClaim(key('c', { ctrlKey: true }))).toBe(false);
    expect(isAppShortcutClaim(key('z', { ctrlKey: true }))).toBe(false);
    expect(isAppShortcutClaim(key('r', { ctrlKey: true }))).toBe(false);
  });
});
