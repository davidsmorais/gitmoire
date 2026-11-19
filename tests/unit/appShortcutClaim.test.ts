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
    expect(isAppShortcutClaim(key('1', { altKey: true, code: 'Digit1' }))).toBe(false);
    expect(isAppShortcutClaim(key('ArrowLeft', { altKey: true }))).toBe(false);
  });
});
