import { describe, expect, it } from 'vitest';
import { isTerminalKeyClaim } from '@/features/agents/terminalKeyClaim';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    isComposing: false,
    ...mods,
  }) as KeyboardEvent;

const element = (tagName: string, options: { editable?: boolean; inside?: string | null } = {}) =>
  ({
    tagName,
    isContentEditable: options.editable ?? false,
    closest: () => options.inside ?? null,
  }) as unknown as HTMLElement;

describe('terminal key claim', () => {
  it('claims a plain letter when focus sits outside any editor', () => {
    expect(isTerminalKeyClaim(key('d'), element('DIV'))).toBe(true);
  });

  it('claims shifted letters so capitals still type', () => {
    expect(isTerminalKeyClaim(key('D', { shiftKey: true }), element('BODY'))).toBe(true);
  });

  it('never steals keys from inputs, textareas or editable text', () => {
    expect(isTerminalKeyClaim(key('d'), element('INPUT'))).toBe(false);
    expect(isTerminalKeyClaim(key('d'), element('TEXTAREA'))).toBe(false);
    expect(isTerminalKeyClaim(key('d'), element('DIV', { editable: true }))).toBe(false);
  });

  it('leaves menus and dialogs alone', () => {
    expect(isTerminalKeyClaim(key('d'), element('BUTTON', { inside: '[role="menu"]' }))).toBe(false);
    expect(isTerminalKeyClaim(key('d'), element('BUTTON', { inside: '[role="dialog"]' }))).toBe(false);
  });

  it('ignores anything with a shortcut modifier', () => {
    expect(isTerminalKeyClaim(key('d', { ctrlKey: true }), element('DIV'))).toBe(false);
    expect(isTerminalKeyClaim(key('d', { metaKey: true }), element('DIV'))).toBe(false);
    expect(isTerminalKeyClaim(key('d', { altKey: true }), element('DIV'))).toBe(false);
  });

  it('ignores keys that are not printable characters', () => {
    expect(isTerminalKeyClaim(key(' '), element('DIV'))).toBe(false);
    expect(isTerminalKeyClaim(key('Enter'), element('DIV'))).toBe(false);
    expect(isTerminalKeyClaim(key('Dead', { isComposing: true }), element('DIV'))).toBe(false);
  });

  it('ignores handled keys and reserved app shortcuts', () => {
    expect(isTerminalKeyClaim(key('d', { defaultPrevented: true }), element('DIV'))).toBe(false);
    expect(isTerminalKeyClaim(key('?', { shiftKey: true }), element('DIV'))).toBe(false);
  });

  it('ignores a detached event target', () => {
    expect(isTerminalKeyClaim(key('d'), null)).toBe(false);
  });
});
