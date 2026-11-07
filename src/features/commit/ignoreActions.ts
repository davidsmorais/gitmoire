import { toast } from 'sonner';
import { confirmDialog } from '@/components/confirm';
import { ipc } from '@/core/ipc';

export interface IgnoreChoice {
  label: string;
  pattern: string;
  tracks: string[];
}

export function ignoreChoicesFor(file: string): IgnoreChoice[] {
  const segments = file.split('/');
  const name = segments[segments.length - 1];
  const choices: IgnoreChoice[] = [{ label: 'Ignore this file', pattern: `/${file}`, tracks: [file] }];
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    choices.push({ label: `Ignore all *${name.slice(dot)}`, pattern: `*${name.slice(dot)}`, tracks: [] });
  }
  if (segments.length > 1) {
    const folder = segments.slice(0, -1).join('/');
    choices.push({ label: `Ignore folder ${folder}/`, pattern: `/${folder}/`, tracks: [`${folder}/`] });
  }
  return choices;
}

export async function addToGitignore(
  repoPath: string,
  choice: IgnoreChoice,
  onChanged: () => Promise<unknown> | void,
): Promise<void> {
  try {
    const added = await ipc.ignoreAppend(repoPath, choice.pattern);
    toast.success(added ? `Added ${choice.pattern} to .gitignore` : `${choice.pattern} is already ignored`);
    const tracked = await ipc.ignoreTracked(repoPath, choice.tracks);
    if (tracked.length > 0) {
      const ok = await confirmDialog({
        title: 'Stop tracking it too?',
        description:
          'Ignoring does nothing for files git already tracks. Stop tracking removes them from the index and stages the deletion; the files stay on disk.',
        path: tracked.join(', '),
        confirmLabel: 'Stop tracking',
      });
      if (ok) {
        const removed = await ipc.ignoreUntrack(repoPath, tracked);
        toast.success(`Stopped tracking ${removed} ${removed === 1 ? 'file' : 'files'}`);
      }
    }
    await onChanged();
  } catch (error) {
    toast.error(`Could not update .gitignore: ${(error as { message?: string }).message ?? error}`);
  }
}
