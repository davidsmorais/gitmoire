import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@darkmagicstudios/design-system';
import { useUi } from '@/features/ui/store';
import { KEYMAP, bindingsFor, type KeyBinding, type KeyScope } from '@/shared/keymap';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { modKey } from '@/shared/utils';
import { KeymapList } from './KeymapList';

/** `?` opens the keys for the current screen; the mod+K alias opens every binding. */
export function KeymapOverlay() {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const pathname = useLocation().pathname;
  const inRepo = pathname === '/repo';
  const onAgents = pathname === '/agents';
  const diffOpen = useUi((s) => s.centerDiff !== null);

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      {
        id: 'app.keymap',
        allowInDialog: open,
        handler: (event: KeyboardEvent) => {
          const ui = useUi.getState();
          if (ui.dialog || ui.paletteOpen) return;
          setAll(event.key.toLowerCase() === 'k');
          setOpen((v) => !v);
        },
      },
    ],
    [open],
  );
  useShortcuts(shortcuts);

  const bindings = useMemo<readonly KeyBinding[]>(() => {
    if (all) return KEYMAP;
    const scopes: KeyScope[] = onAgents
      ? ['app', 'agents']
      : !inRepo
        ? ['app', 'home']
        : diffOpen
          ? ['app', 'repo', 'diff']
          : ['app', 'repo', 'graph', 'palette'];
    // Single-letter Git keys are suspended while a diff is open.
    return bindingsFor(scopes).filter((b) => !(diffOpen && inRepo && b.group === 'Git'));
  }, [inRepo, onAgents, diffOpen, all]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            {all
              ? 'Every action with a keyboard shortcut.'
              : `${onAgents ? 'Keys for the Agents screen.' : inRepo ? (diffOpen ? 'Keys for the diff view.' : 'Keys for the repository window.') : 'Keys for the home screen.'} Press ${modKey()}+K for every shortcut.`}
          </DialogDescription>
        </DialogHeader>
        <div className="-mr-2 max-h-[65vh] overflow-y-auto pr-2">
          <KeymapList bindings={bindings} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
