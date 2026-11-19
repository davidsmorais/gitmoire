import { KEYMAP, bindingScopes, type KeyBinding } from '@/shared/keymap';
import { liveScopes } from '@/shared/liveScopes';
import { matches } from '@/shared/useShortcuts';

const CLAIMED_IDS = new Set([
  'agents.jumpRepo',
  'agents.toggleSidebar',
  'repo.toggleSidebar',
  'repo.toggleInspector',
]);

const APP_ALT_COMBO = /^alt\+[a-z0-9]$/;

function claimable(b: KeyBinding): boolean {
  if ('reference' in b && b.reference) return false;
  if (bindingScopes(b).includes('app') && b.keys.some((combo) => APP_ALT_COMBO.test(combo))) {
    return true;
  }
  return CLAIMED_IDS.has(b.id);
}

const CLAIMED: readonly KeyBinding[] = KEYMAP.filter(claimable);

export function isAppShortcutClaim(event: KeyboardEvent): boolean {
  const live = liveScopes();
  for (const b of CLAIMED) {
    if (!bindingScopes(b).some((scope) => live.includes(scope))) continue;
    if (b.keys.some((combo) => matches(event, combo))) return true;
  }
  return false;
}
