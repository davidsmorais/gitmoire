import { KEYMAP, bindingScopes } from '@/shared/keymap';

const BLOCKING_SELECTOR =
  '[role="menu"], [role="dialog"], [role="listbox"], [role="option"], [data-radix-popper-content-wrapper]';

const RESERVED_KEYS = new Set(
  KEYMAP.filter((entry) => bindingScopes(entry).some((scope) => scope === 'app' || scope === 'agents'))
    .flatMap((entry) => entry.keys)
    .filter((combo) => combo.length === 1)
    .map((combo) => combo.toLowerCase()),
);

export function isTerminalKeyClaim(event: KeyboardEvent, target: EventTarget | null): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key.length !== 1 || event.key === ' ') return false;
  if (RESERVED_KEYS.has(event.key.toLowerCase())) return false;
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return false;
  return el.closest(BLOCKING_SELECTOR) === null;
}
