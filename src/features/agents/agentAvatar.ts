import { useSettings, type AgentCommand, type BuiltinAgentOverride } from '@/features/settings/store';
import { DEVICON_AGENT_IDS } from './agentStyle';
import type { WizardAvatar } from './wizard/types';

export function avatarForCommandId(
  state: { agentCommands: AgentCommand[]; builtinAgents: Record<string, BuiltinAgentOverride> },
  commandId: string | undefined,
  snapshot: WizardAvatar | undefined,
): WizardAvatar | undefined {
  if (commandId?.startsWith('custom:')) {
    const id = commandId.slice('custom:'.length);
    const command = state.agentCommands.find((c) => c.id === id);
    return command ? command.avatar : snapshot;
  }
  if (commandId?.startsWith('detected:')) {
    const id = commandId.slice('detected:'.length);
    const override = state.builtinAgents[id];
    if (override?.avatar) return override.avatar;
    if (override?.icon || DEVICON_AGENT_IDS.includes(id)) return undefined;
    return snapshot;
  }
  return snapshot;
}

export function useAgentAvatar(
  commandId: string | undefined,
  snapshot: WizardAvatar | undefined,
): WizardAvatar | undefined {
  return useSettings((s) => avatarForCommandId(s, commandId, snapshot));
}
