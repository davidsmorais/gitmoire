import { useEffect } from 'react';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { effectiveActionsFor, useSettings } from '@/features/settings/store';
import { runCustomAction } from './run';

function matchesSummon(event: KeyboardEvent, combo: string): boolean {
  const digit = /^ctrl\+shift\+([1-9])$/.exec(combo);
  if (!digit) return false;
  const n = digit[1];
  return (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    !event.altKey &&
    (event.code === `Digit${n}` || event.code === `Numpad${n}`)
  );
}

export function useActionSummonShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.dialog || ui.conflictFile) return;
      const path = useRepo.getState().repo?.path ?? null;
      if (!path) return;
      const settings = useSettings.getState();
      const actions = effectiveActionsFor(settings.customActions, settings.repoCustomActions, path);
      for (const action of actions) {
        if (!action.shortcut) continue;
        if (!matchesSummon(event, action.shortcut)) continue;
        event.preventDefault();
        void runCustomAction(action);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
