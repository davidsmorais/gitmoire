import { confirmChoiceDialog } from '@/components/confirm';
import { ipc } from '@/core/ipc';

/**
 * Amending HEAD gives it a new hash, so tags on the old commit would be left behind. Asks
 * whether to recreate them on the amended commit. Resolves to `null` when the user cancels the
 * amend, otherwise whether the tags should move.
 */
export async function askRetagOnAmend(path: string): Promise<boolean | null> {
  let tags: string[];
  try {
    tags = await ipc.headTags(path);
  } catch {
    return false;
  }
  if (tags.length === 0) return false;
  const choice = await confirmChoiceDialog({
    title: tags.length === 1 ? 'HEAD has a tag' : `HEAD has ${tags.length} tags`,
    description: `${tags.join(', ')} points at the commit you are amending. Recreate ${
      tags.length === 1 ? 'it' : 'them'
    } on the amended commit? Tags that were already pushed need a force push of the tag afterwards.`,
    confirmLabel: 'Move tags',
    alternateLabel: 'Leave on old commit',
    cancelLabel: 'Cancel',
  });
  if (choice === 'cancel') return null;
  return choice === 'confirm';
}
