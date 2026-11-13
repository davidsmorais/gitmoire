import { createContext, useContext } from 'react';
import type { SettingsScope } from './settingsScope';

export type SettingsPickedRepo = {
  path: string;
  name: string;
};

type SettingsDialogRepoValue = {
  scope: SettingsScope;
  picked: SettingsPickedRepo | null;
};

const SettingsDialogRepoContext = createContext<SettingsDialogRepoValue>({
  scope: 'global',
  picked: null,
});

export const SettingsDialogRepoProvider = SettingsDialogRepoContext.Provider;

export const useSettingsDialogRepo = () => useContext(SettingsDialogRepoContext);

export const useSettingsEditRepoPath = (): string | null => {
  const { scope, picked } = useSettingsDialogRepo();
  if (scope !== 'repository' || !picked) return null;
  return picked.path;
};

export const useSettingsPickedRepo = (): SettingsPickedRepo | null => {
  const { scope, picked } = useSettingsDialogRepo();
  if (scope !== 'repository') return null;
  return picked;
};
