import { describe, expect, it } from 'vitest';
import { matches, shortcutAllowed, type Shortcut } from '@/shared/useShortcuts';
import fs from 'node:fs';
import path from 'node:path';
import { COEXISTING_SCOPES, KEYMAP, bindingScopes, formatCombo } from '@/shared/keymap';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

describe('shortcut input ownership', () => {
  const shortcut: Shortcut = { id: 'repo.close', handler: () => undefined };
  const target = (role: string | null) => ({
    closest: (selector: string) => role && selector.includes(`[role="${role}"]`) ? {} : null,
  }) as unknown as EventTarget;

  it('does not match composition keystrokes, including WebKit composition-end events', () => {
    expect(matches(key('w', { ctrlKey: true, isComposing: true }), 'mod+w')).toBe(false);
    expect(matches(key('Enter', { keyCode: 229 }), 'enter')).toBe(false);
    expect(matches(key('w', { ctrlKey: true }), 'mod+w')).toBe(true);
  });

  it('keeps repository shortcuts out of dialog controls and portalled menus', () => {
    for (const role of ['dialog', 'alertdialog', 'menu', 'listbox']) {
      expect(shortcutAllowed(key('w', { target: target(role) }), shortcut)).toBe(false);
    }
    expect(shortcutAllowed(key('w', { target: target(null) }), shortcut)).toBe(true);
    expect(shortcutAllowed(key('w', { target: null }), shortcut)).toBe(true);
  });

  it('only allows shortcuts explicitly opted into dialogs, not every input shortcut', () => {
    const event = key('+', { target: target('dialog') });
    expect(shortcutAllowed(event, { ...shortcut, allowInInput: true })).toBe(false);
    expect(shortcutAllowed(event, { ...shortcut, allowInDialog: true })).toBe(true);
  });
});

describe('matches: shifted symbols', () => {
  it('binds ? even though typing it needs Shift', () => {
    expect(matches(key('?', { shiftKey: true }), '?')).toBe(true);
  });

  it('binds :, { and } the same way', () => {
    expect(matches(key(':', { shiftKey: true }), ':')).toBe(true);
    expect(matches(key('{', { shiftKey: true }), '{')).toBe(true);
    expect(matches(key('}', { shiftKey: true }), '}')).toBe(true);
  });

  it('keeps [ and { distinct', () => {
    expect(matches(key('{', { shiftKey: true }), '[')).toBe(false);
    expect(matches(key('[', {}), '{')).toBe(false);
  });

  it('still refuses a symbol combo when a modifier is held', () => {
    expect(matches(key('?', { shiftKey: true, ctrlKey: true }), '?')).toBe(false);
  });

  it('still requires Shift for letters', () => {
    expect(matches(key('G', { shiftKey: true }), 'shift+g')).toBe(true);
    expect(matches(key('G', { shiftKey: true }), 'g')).toBe(false);
    expect(matches(key('g'), 'shift+g')).toBe(false);
  });

  it('keeps the zoom combos working', () => {
    expect(matches(key('=', { ctrlKey: true }), 'mod+=')).toBe(true);
    expect(matches(key('+', { ctrlKey: true, shiftKey: true }), 'mod+shift+=')).toBe(true);
    expect(matches(key('-', { ctrlKey: true }), 'mod+-')).toBe(true);
  });

  it('binds alt+digits by physical key when the layout reports a symbol', () => {
    const alt1 = { key: '¡', code: 'Digit1', altKey: true };
    expect(matches(alt1 as KeyboardEvent, 'alt+1')).toBe(true);
    expect(matches(alt1 as KeyboardEvent, 'alt+2')).toBe(false);
    expect(matches(key('1', { altKey: true }), 'alt+1')).toBe(true);
    expect(matches(key('1', {}), 'alt+1')).toBe(false);
  });

  it('binds alt+letters by physical key when Option reports a symbol', () => {
    expect(matches(key('π', { altKey: true, code: 'KeyP' }), 'alt+p')).toBe(true);
    expect(matches(key('å', { altKey: true, code: 'KeyA' }), 'alt+a')).toBe(true);
    expect(matches(key('π', { altKey: true, code: 'KeyP' }), 'alt+a')).toBe(false);
    expect(matches(key('p', { altKey: true, code: 'KeyP' }), 'alt+p')).toBe(true);
    expect(matches(key('p', { code: 'KeyP' }), 'alt+p')).toBe(false);
  });

  it('treats AltGr (ctrl+alt) as alt for alt+letter bindings', () => {
    expect(matches(key('p', { altKey: true, ctrlKey: true, code: 'KeyP' }), 'alt+p')).toBe(true);
    expect(matches(key('p', { altKey: true, ctrlKey: true, code: 'KeyP' }), 'p')).toBe(false);
  });
});

describe('matches: agents view bindings', () => {
  it('binds ctrl+t and ctrl+` without meta or shift', () => {
    expect(matches(key('t', { ctrlKey: true }), 'ctrl+t')).toBe(true);
    expect(matches(key('t', { metaKey: true }), 'ctrl+t')).toBe(false);
    expect(matches(key('`', { ctrlKey: true }), 'ctrl+`')).toBe(true);
    expect(matches(key('`', {}), 'ctrl+`')).toBe(false);
  });

  it('binds alt+t and alt+o by physical key', () => {
    expect(matches(key('T', { altKey: true, code: 'KeyT' }), 'alt+t')).toBe(true);
    expect(matches(key('O', { altKey: true, code: 'KeyO' }), 'alt+o')).toBe(true);
    expect(matches(key('t', { code: 'KeyT' }), 'alt+t')).toBe(false);
  });
});

describe('matches: repository and change navigation', () => {
  it('binds mod+shift+[ and ] on layouts that report the shifted symbol', () => {
    expect(matches(key('{', { ctrlKey: true, shiftKey: true }), 'mod+shift+{')).toBe(true);
    expect(matches(key('}', { metaKey: true, shiftKey: true }), 'mod+shift+}')).toBe(true);
    expect(matches(key('[', { ctrlKey: true, shiftKey: true }), 'mod+shift+[')).toBe(true);
  });

  it('does not treat a bare bracket as repository switching', () => {
    expect(matches(key('['), 'mod+shift+[')).toBe(false);
  });

  it('lets the right arrow walk diff changes next to n', () => {
    const next = KEYMAP.find((b) => b.id === 'diff.nextChange');
    expect(next?.keys).toEqual(expect.arrayContaining(['n', 'arrowright']));
    expect(matches(key('ArrowRight'), 'arrowright')).toBe(true);
  });
});

describe('keymap registry', () => {
  it('has unique ids', () => {
    const ids = KEYMAP.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never binds one key twice among scopes that are live together', () => {
    for (const scopes of COEXISTING_SCOPES) {
      const seen = new Map<string, string>();
      for (const b of KEYMAP) {
        if ('reference' in b && b.reference) continue;
        if (!bindingScopes(b).some((scope) => (scopes as readonly string[]).includes(scope))) continue;
        for (const combo of b.keys) {
          expect(seen.get(combo), `${combo} bound by ${seen.get(combo)} and ${b.id}`).toBeUndefined();
          seen.set(combo, b.id);
        }
      }
    }
  });

  it('has a handler in src for every live binding', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !full.endsWith('keymap.ts')) files.push(full);
      }
    };
    walk(path.resolve(__dirname, '../../src'));
    const source = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    for (const b of KEYMAP) {
      if ('reference' in b && b.reference) continue;
      expect(source.includes(`id: '${b.id}'`), `${b.id} has no handler`).toBe(true);
    }
  });

  it('formats key caps', () => {
    expect(formatCombo('?')).toEqual(['?']);
    expect(formatCombo('f')).toEqual(['F']);
    expect(formatCombo('shift+enter')).toEqual(['⇧', '⏎']);
    expect(formatCombo('arrowdown')).toEqual(['↓']);
    expect(formatCombo('mod+shift+z').slice(1)).toEqual(['⇧', 'Z']);
  });
});
