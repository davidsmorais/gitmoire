import { useUi } from '@/features/ui/store';
import { queueTerminalTab, terminalOpenTabAction, type TerminalSpawnRequest } from './sessions';

export function openTerminalTab(repoPath: string, request: TerminalSpawnRequest): void {
  if (!useUi.getState().terminalOpen) useUi.setState({ terminalOpen: true });
  if (terminalOpenTabAction.current) terminalOpenTabAction.current(request);
  else queueTerminalTab(repoPath, request);
}
