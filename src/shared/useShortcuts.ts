import { useEffect } from 'react';
import { binding, type KeyId } from './keymap';

export interface Shortcut {
  /** Registry id; its keys come from `KEYMAP` in keymap.ts. */
  id: KeyId;
  handler: (event: KeyboardEvent) => void;
  allowInInput?: boolean;
  allowInDialog?: boolean;
  skipInInput?: boolean;
}

export function matches(event: KeyboardEvent, combo: string): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1] || '+';
  const needCtrl = parts.includes('ctrl') || parts.includes('control');
  const needMod = parts.includes('mod');
  const needShift = parts.includes('shift');
  const needAlt = parts.includes('alt');

  const eventKey = event.key.toLowerCase();
  const code = event.code ?? '';
  const codeDigit = /^Digit([0-9])$/.exec(code);
  const effectiveKey =
    codeDigit && codeDigit[1] === key && /^[0-9]$/.test(key) ? key : eventKey;
  const codeLetter = /^Key([A-Z])$/.exec(code);
  const physicalLetter =
    codeLetter && /^[a-z]$/.test(key) && codeLetter[1].toLowerCase() === key
      ? key
      : null;
  const isTabKey =
    key === 'tab' &&
    (eventKey === 'tab' ||
      eventKey === 'backtab' ||
      eventKey === 'iso_left_tab' ||
      event.code === 'Tab');

  const isShift =
    event.shiftKey || eventKey === 'backtab' || eventKey === 'iso_left_tab';

  if (needCtrl) {
    if (!event.ctrlKey) return false;
    if (!needMod && event.metaKey) return false;
  } else if (needMod) {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return false;
  } else {
    if (event.metaKey) return false;
    if (event.ctrlKey && !(needAlt && event.altKey)) return false;
  }

  // Symbols like ? : { } already need Shift on most layouts, so the key itself is
  // the match; only letters, digits and named keys treat Shift as a modifier.
  const isSymbol = key.length === 1 && !/[a-z0-9]/.test(key);
  if (!(isSymbol && !needShift) && needShift !== isShift) return false;
  if (needAlt !== event.altKey) return false;

  if (key === '=' && eventKey === '+') return true;
  if (isTabKey) return true;
  if (physicalLetter) return true;
  return effectiveKey === key;
}

function inEditable(event: KeyboardEvent): boolean {
  const el = event.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
}

export function isShortcutOverlayTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

export function shortcutAllowed(event: KeyboardEvent, shortcut: Shortcut): boolean {
  return !isShortcutOverlayTarget(event.target) || shortcut.allowInDialog === true;
}

export function useShortcuts(shortcuts: Shortcut[]): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented && event.key === 'Escape') return;
      for (const shortcut of shortcuts) {
        if (!shortcutAllowed(event, shortcut)) continue;
        for (const combo of binding(shortcut.id).keys) {
          if (!matches(event, combo)) continue;
          const hasModifier =
            combo.includes('mod+') ||
            combo.includes('ctrl+') ||
            combo.includes('control+') ||
            combo.includes('alt+');
          if (shortcut.skipInInput && inEditable(event)) continue;
          if (!hasModifier && !shortcut.allowInInput && inEditable(event)) continue;
          event.preventDefault();
          shortcut.handler(event);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcuts]);
}
