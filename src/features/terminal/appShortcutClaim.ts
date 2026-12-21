import { KEYMAP, bindingScopes, type KeyBinding } from '@/shared/keymap';
import { liveScopes } from '@/shared/liveScopes';
import { matches } from '@/shared/useShortcuts';

const CLAIMED_IDS = new Set([
  'app.reopenClosedTab',
  'agent.closeTab',
  'agent.nextTab',
  'agent.prevTab',
  'agents.jumpRepo',
  'agents.newTab',
  'agents.newTerminal',
  'agents.nextRepo',
  'agents.prevRepo',
  'agents.toggleSidebar',
  'repo.toggleSidebar',
  'repo.toggleInspector',
  'repo.toggleExplorer',
  'repo.toggleTerminal',
  'terminal.split',
  'terminal.closePane',
  'terminal.prevPane',
  'terminal.nextPane',
  'git.push',
  'git.stageAll',
]);

function claimable(b: KeyBinding): boolean {
  if ('reference' in b && b.reference) return false;
  if (b.keys.some((combo) => combo.startsWith('alt+'))) return true;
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
