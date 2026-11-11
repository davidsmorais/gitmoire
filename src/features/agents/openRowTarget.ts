import { activateRepo } from '@/features/repository/repoActions';
import { useUi } from '@/features/ui/store';
import { openTerminalTab } from '@/features/terminal/openTab';

/** Open `path` as the active repo and show its commit graph. */
export const openPathGraph = (path: string): void => {
  useUi.getState().setActiveCenterTab('graph');
  activateRepo(path);
};

/**
 * Open a new shell tab (cwd = `path`) in the terminal dock. The dock lives on the repository
 * screen and is keyed by repo path, so the path is activated first. Blank program = default shell.
 */
export const openPathTerminal = (path: string): void => {
  activateRepo(path);
  openTerminalTab(path, { cwd: path, program: '', args: [] });
};
