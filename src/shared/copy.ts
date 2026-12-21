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
  closedTabs: 'No closed tab to reopen in this view',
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

export function errorDetail(error: unknown): string | null {
  const detail = (error as { detail?: string } | null)?.detail;
  return detail?.trim() ? detail.trim() : null;
}

export const LFS_UNSUPPORTED_COPY = 'LFS-tracked file — stage the whole file instead';

export const OPEN_WORKTREE_COPY = 'Open worktree in gitmoire';

const WORKTREE_CHECKOUT_HINT = /already checked out in the worktree at (.+?)\. Switch to that worktree/;
const WORKTREE_ADD_HINT = /already checked out in (.+?)\. Open that worktree instead/;

export function worktreePathFromError(message: string): string | null {
  return WORKTREE_CHECKOUT_HINT.exec(message)?.[1] ?? WORKTREE_ADD_HINT.exec(message)?.[1] ?? null;
}

function openWorktreeAction(path: string): { label: string; onClick: () => void } {
  return {
    label: OPEN_WORKTREE_COPY,
    onClick: () => {
      void import('@/features/repository/repoActions').then(({ activateRepo }) => activateRepo(path));
    },
  };
}

export function failToast(label: string, error: unknown): void {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'lfs_cancelled') return;
  if (code === 'lfs_unsupported') {
    const engineMessage = (error as { message?: string }).message?.trim();
    toast.warning(engineMessage || LFS_UNSUPPORTED_COPY);
    return;
  }
  const message = errorMessage(error);
  const worktreePath = worktreePathFromError(message);
  const action = worktreePath ? openWorktreeAction(worktreePath) : undefined;
  const detail = errorDetail(error);
  if (detail && detail !== message) {
    toast.error(
      `${label} failed — ${message}`,
      action ? { description: detail, action } : { description: detail },
    );
    return;
  }
  const text = `${label} failed — the spell fizzled: ${message}`;
  if (action) toast.error(text, { action });
  else toast.error(text);
}

export const AGENT_ATTENTION = {
  title: 'Agent is waiting for input',
} as const;

export const AGENT_FINISHED = {
  title: 'Agent finished',
} as const;
