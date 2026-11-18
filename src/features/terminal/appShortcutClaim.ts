import { KEYMAP, bindingScopes } from '@/shared/keymap';

const CLAIMED_KEYS = new Set(
  KEYMAP.filter((entry) => !('reference' in entry && entry.reference))
    .filter((entry) => bindingScopes(entry).includes('app'))
    .flatMap((entry) => entry.keys)
    .filter((combo) => /^alt\+[a-z0-9]$/.test(combo))
    .map((combo) => combo.split('+')[1]),
);

export function isAppShortcutClaim(event: KeyboardEvent): boolean {
  if (!event.altKey || event.metaKey || event.shiftKey) return false;
  if (CLAIMED_KEYS.has(event.key.toLowerCase())) return true;
  const codeLetter = /^Key([A-Z])$/.exec(event.code ?? '');
  if (codeLetter && CLAIMED_KEYS.has(codeLetter[1].toLowerCase())) return true;
  const codeDigit = /^Digit([0-9])$/.exec(event.code ?? '');
  return !!codeDigit && CLAIMED_KEYS.has(codeDigit[1]);
}
