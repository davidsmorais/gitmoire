import type { WizardAvatar } from './types';

export const DEMO_WIZARD_AVATARS: Record<string, WizardAvatar> = {
  claude: {
    v: 1,
    body: { id: 'round', color: '#F5D0A9' },
    hat: { id: 'pointy', color: '#D97757' },
    eyes: { id: 'round', color: '#1E293B' },
    mouth: { id: 'beard', color: '#E2E8F0' },
    staff: { id: 'orb', color: '#F59E0B' },
    cape: { id: 'classic', color: '#D97757' },
  },
  cursor: {
    v: 1,
    body: { id: 'ghost', color: '#E2E8F0' },
    hat: { id: 'floppy', color: '#3B82F6' },
    eyes: { id: 'wide', color: '#1E293B' },
    mouth: { id: 'o', color: '#64748B' },
    staff: { id: 'crystal', color: '#06B6D4' },
    cape: { id: 'starry', color: '#4796E3' },
  },
};

export function demoBuiltinAgentAvatars(): Record<string, { color: string; icon: string; shortcut: string; avatar: WizardAvatar }> {
  return Object.fromEntries(
    Object.entries(DEMO_WIZARD_AVATARS).map(([id, avatar]) => [id, { color: '', icon: '', shortcut: '', avatar }]),
  );
}
