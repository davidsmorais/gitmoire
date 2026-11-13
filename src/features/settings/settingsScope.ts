import type { SettingSearchHit, SettingsSectionId } from './settingsSearch';

export type SettingsScope = 'global' | 'repository';

const GLOBAL_ONLY: SettingsSectionId[] = ['actions', 'accounts', 'ai', 'updates', 'shortcuts'];
const REPOSITORY_ONLY: SettingsSectionId[] = ['hooks'];

export const GLOBAL_SCOPE_SECTIONS: SettingsSectionId[] = [
  'appearance',
  'git',
  'incantations',
  'worktrees',
  'actions',
  'accounts',
  'ai',
  'issues',
  'updates',
  'shortcuts',
];

export const REPOSITORY_SCOPE_SECTIONS: SettingsSectionId[] = [
  'appearance',
  'git',
  'incantations',
  'worktrees',
  'hooks',
  'issues',
];

export const sectionsForScope = (scope: SettingsScope): SettingsSectionId[] =>
  scope === 'global' ? GLOBAL_SCOPE_SECTIONS : REPOSITORY_SCOPE_SECTIONS;

export const scopeForSectionIntent = (
  section: SettingsSectionId,
  dialogSection?: string,
): SettingsScope => {
  if (dialogSection === 'linear') return 'repository';
  if (REPOSITORY_ONLY.includes(section)) return 'repository';
  if (GLOBAL_ONLY.includes(section)) return 'global';
  return 'global';
};

export const scopeForSearchHit = (hit: SettingSearchHit): SettingsScope => hit.scope;

export const firstSectionForScope = (scope: SettingsScope): SettingsSectionId =>
  sectionsForScope(scope)[0] ?? 'appearance';
