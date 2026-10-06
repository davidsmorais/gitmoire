import { toast } from 'sonner';

export const TAGLINE = 'Git, with a little dark magic.';
export const SPLASH_LINE = 'Summoning your repositories…';

export const EMPTY = {
  commits: 'A blank page. Every grimoire starts somewhere.',
  commitsFiltered: 'No commits match these filters',
  staged: 'Nothing in the circle yet. Stage something to begin.',
  unstaged: 'Working tree clean. All quiet.',
  repositories: 'No repositories summoned yet.',
  undo: 'No spells to unravel',
  redo: 'Nothing to recast',
  stashes: 'The hoard is empty',
  tags: 'No tags yet',
  remotes: 'No remotes bound',
} as const;

export const BUSY = {
  scanning: 'Divining repositories…',
  connecting: 'Opening the portal…',
  updates: 'Consulting the oracle…',
  projects: 'Divining projects…',
  repositories: 'Gathering repositories…',
} as const;

export const DONE = {
  committed: 'Sealed ✦',
  amended: 'Rewritten in the margins',
  copied: 'Copied to your spellbook',
} as const;

export const STATUS = {
  clean: 'All quiet ✦',
  wip: '// brewing',
} as const;

export function errorMessage(error: unknown): string {
  const message = (error as { message?: string } | null)?.message;
  return message ?? String(error);
}

export function failToast(label: string, error: unknown): void {
  toast.error(`${label} failed — the spell fizzled: ${errorMessage(error)}`);
}
