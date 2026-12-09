import { useEffect } from 'react';
import { isShortcutOverlayTarget } from '@/shared/useShortcuts';
import { matchesSummonShortcut } from '@/shared/summonShortcut';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { effectiveActionsFor, repoActionsKey, useSettings } from '@/features/settings/store';
import { runCustomAction } from './run';

export function useActionSummonShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || isShortcutOverlayTarget(event.target)) return;
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.dialog || ui.conflictFile) return;
      const repo = useRepo.getState().repo;
      if (!repo) return;
      const path = repoActionsKey(repo);
      const settings = useSettings.getState();
      const actions = effectiveActionsFor(settings.customActions, settings.repoCustomActions, path);
      for (const action of actions) {
        if (!action.shortcut) continue;
        if (!matchesSummonShortcut(event, action.shortcut)) continue;
        event.preventDefault();
        void runCustomAction(action);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
