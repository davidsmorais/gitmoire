import { useEffect } from 'react';
import { isShortcutOverlayTarget, matches } from '@/shared/useShortcuts';
import { matchesSummonShortcut } from '@/shared/summonShortcut';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { useSettings } from '@/features/settings/store';
import { useAgents, type AgentLaunch } from './store';
import { resolveAgentStyle } from './agentStyle';
import { navigateToAgents } from './agentsNavigate';

function targetRepoPath(): string | null {
  return useRepo.getState().repo?.path ?? useAgents.getState().launchPath;
}

function launchForBuiltIn(agentId: string, program: string, label: string): AgentLaunch | null {
  const repoPath = targetRepoPath();
  if (!repoPath) return null;
  const override = useSettings.getState().builtinAgents[agentId];
  const style = resolveAgentStyle(agentId, override);
  return {
    name: label,
    program,
    args: [],
    commandId: `detected:${agentId}`,
    color: style.color,
    icon: style.icon,
    ...(style.avatar ? { avatar: style.avatar } : {}),
  };
}

export function summonCustomCommand(commandId: string): boolean {
  const command = useSettings.getState().agentCommands.find((c) => c.id === commandId);
  const repoPath = targetRepoPath();
  if (!command || !repoPath) return false;
  const launch: AgentLaunch = {
    name: command.name.trim() || command.program,
    program: command.program,
    args: command.args,
    commandId: `custom:${command.id}`,
    color: command.color || undefined,
    icon: command.icon || undefined,
    ...(command.avatar ? { avatar: command.avatar } : {}),
  };
  useAgents.getState().focusOrOpenAgent(repoPath, launch);
  navigateToAgents();
  return true;
}

export function summonBuiltIn(agentId: string, program: string, label: string): boolean {
  const repoPath = targetRepoPath();
  if (!repoPath) return false;
  const launch = launchForBuiltIn(agentId, program, label);
  if (!launch) return false;
  useAgents.getState().focusOrOpenAgent(repoPath, launch);
  navigateToAgents();
  return true;
}

export function useAgentSummonShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || isShortcutOverlayTarget(event.target)) return;
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.dialog || ui.conflictFile) return;
      const settings = useSettings.getState();
      for (const command of settings.agentCommands) {
        if (!command.shortcut) continue;
        if (!matchesSummonShortcut(event, command.shortcut)) continue;
        const repoPath = targetRepoPath();
        if (!repoPath) return;
        event.preventDefault();
        summonCustomCommand(command.id);
        return;
      }
      const detected = useAgents.getState().detected;
      for (const agent of detected) {
        const shortcut = settings.builtinAgents[agent.id]?.shortcut;
        if (!shortcut) continue;
        if (matchesSummonShortcut(event, shortcut)) {
          const repoPath = targetRepoPath();
          if (!repoPath) return;
          event.preventDefault();
          summonBuiltIn(agent.id, agent.path, agent.label);
          return;
        }
        if (!matches(event, shortcut)) continue;
        const repoPath = targetRepoPath();
        if (!repoPath) return;
        event.preventDefault();
        summonBuiltIn(agent.id, agent.path, agent.label);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
