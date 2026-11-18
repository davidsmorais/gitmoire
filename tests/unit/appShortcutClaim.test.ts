import { describe, expect, it } from 'vitest';
import { isAppShortcutClaim } from '@/features/terminal/appShortcutClaim';
import { binding } from '@/shared/keymap';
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

describe('app shortcut claim', () => {
  it('hands the agents view toggle up instead of typing it into the terminal', () => {
    expect(isAppShortcutClaim(key('a', { altKey: true, code: 'KeyA' }))).toBe(true);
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
    expect(
      binding('agent.togglePane').keys.some((combo) => matches(event, combo)),
    ).toBe(true);
  });

  it('tolerates AltGr reported as ctrl+alt', () => {
    expect(isAppShortcutClaim(key('a', { altKey: true, ctrlKey: true, code: 'KeyA' }))).toBe(true);
  });

  it('leaves plain typing to the terminal', () => {
    expect(isAppShortcutClaim(key('a', { code: 'KeyA' }))).toBe(false);
    expect(isAppShortcutClaim(key('å', { code: 'KeyA' }))).toBe(false);
  });

  it('leaves shift and meta combos to the terminal', () => {
    expect(isAppShortcutClaim(key('A', { altKey: true, shiftKey: true, code: 'KeyA' }))).toBe(false);
    expect(isAppShortcutClaim(key('a', { altKey: true, metaKey: true, code: 'KeyA' }))).toBe(false);
  });

  it('leaves unclaimed alt keys to the terminal', () => {
    expect(isAppShortcutClaim(key('f', { altKey: true, code: 'KeyF' }))).toBe(false);
    expect(isAppShortcutClaim(key('.', { altKey: true, code: 'Period' }))).toBe(false);
    expect(isAppShortcutClaim(key('1', { altKey: true, code: 'Digit1' }))).toBe(false);
    expect(isAppShortcutClaim(key('ArrowLeft', { altKey: true }))).toBe(false);
  });
});
