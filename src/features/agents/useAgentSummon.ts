import { useEffect } from 'react';
import { matches } from '@/shared/useShortcuts';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { useSettings } from '@/features/settings/store';
import { useAgents, type AgentLaunch } from './store';

function matchesSummon(event: KeyboardEvent, combo: string): boolean {
  const digit = /^ctrl\+shift\+([1-9])$/.exec(combo);
  if (digit) {
    const n = digit[1];
    return (
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      (event.code === `Digit${n}` || event.code === `Numpad${n}`)
    );
  }
  return matches(event, combo);
}

export function summonCustomCommand(commandId: string): boolean {
  const command = useSettings.getState().agentCommands.find((c) => c.id === commandId);
  const repoPath = useRepo.getState().repo?.path;
  if (!command || !repoPath) return false;
  const launch: AgentLaunch = {
    name: command.name.trim() || command.program,
    program: command.program,
    args: command.args,
    commandId: `custom:${command.id}`,
    color: command.color || undefined,
    icon: command.icon || undefined,
  };
  useAgents.getState().focusOrOpenAgent(repoPath, launch);
  return true;
}

export function useAgentSummonShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.dialog || ui.conflictFile) return;
      const commands = useSettings.getState().agentCommands;
      for (const command of commands) {
        if (!command.shortcut) continue;
        if (!matchesSummon(event, command.shortcut)) continue;
        const repoPath = useRepo.getState().repo?.path;
        if (!repoPath) return;
        event.preventDefault();
        summonCustomCommand(command.id);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
