import { useEffect } from 'react';

export interface Shortcut {
  combo: string;
  handler: (event: KeyboardEvent) => void;
  allowInInput?: boolean;
  skipInInput?: boolean;
}

export function matches(event: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1] || '+';
  const needCtrl = parts.includes('ctrl') || parts.includes('control');
  const needMod = parts.includes('mod');
  const needShift = parts.includes('shift');
  const needAlt = parts.includes('alt');

  const eventKey = event.key.toLowerCase();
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
    if (event.ctrlKey || event.metaKey) return false;
  }

  if (needShift !== isShift) return false;
  if (needAlt !== event.altKey) return false;

  if (key === '=' && eventKey === '+') return true;
  if (isTabKey) return true;
  return eventKey === key;
}

function inEditable(event: KeyboardEvent): boolean {
  const el = event.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
}

export function useShortcuts(shortcuts: Shortcut[]): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented && event.key === 'Escape') return;
      for (const shortcut of shortcuts) {
        if (!matches(event, shortcut.combo)) continue;
        const hasModifier =
          shortcut.combo.includes('mod+') ||
          shortcut.combo.includes('ctrl+') ||
          shortcut.combo.includes('control+') ||
          shortcut.combo.includes('alt+');
        if (shortcut.skipInInput && inEditable(event)) continue;
        if (!hasModifier && !shortcut.allowInInput && inEditable(event)) continue;
        event.preventDefault();
        shortcut.handler(event);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcuts]);
}
