import { seededWizardAvatar, type WizardAvatar } from '@davidsmorais/dark-magic-avatars';
import { styleForAgent } from '../agentStyle';

export { DEFAULT_WIZARD_AVATAR, describeWizardAvatar, randomWizardAvatar, sanitizeWizardAvatar } from '@davidsmorais/dark-magic-avatars';

export function defaultWizardAvatarFor(agentId: string): WizardAvatar {
  return seededWizardAvatar(agentId, styleForAgent(agentId).color);
}
