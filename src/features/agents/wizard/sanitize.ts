import { seededWizardAvatar, type WizardAvatar } from 'dark-magic-avatars';
import { styleForAgent } from '../agentStyle';

export {
  DEFAULT_WIZARD_AVATAR,
  describeWizardAvatar,
  randomWizardAvatar,
  sanitizeWizardAvatar,
  withWizardVariant,
} from 'dark-magic-avatars';

export function defaultWizardAvatarFor(agentId: string): WizardAvatar {
  return seededWizardAvatar(agentId, styleForAgent(agentId).color);
}
