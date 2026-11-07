import type { CSSProperties } from 'react';
import { cn } from '@darkmagicstudios/design-system';
import { useSettings, type AgentCommand, type BuiltinAgentOverride } from '@/features/settings/store';
import { WizardAvatar } from './wizard/WizardAvatar';
import type { WizardAvatar as WizardAvatarData } from './wizard/types';

export function avatarForCommandId(
  state: { agentCommands: AgentCommand[]; builtinAgents: Record<string, BuiltinAgentOverride> },
  commandId: string | undefined,
  snapshot: WizardAvatarData | undefined,
): WizardAvatarData | undefined {
  if (commandId?.startsWith('custom:')) {
    const id = commandId.slice('custom:'.length);
    const command = state.agentCommands.find((c) => c.id === id);
    return command ? command.avatar : snapshot;
  }
  if (commandId?.startsWith('detected:')) {
    const override = state.builtinAgents[commandId.slice('detected:'.length)];
    // No override (or no emoji pick) means the default wizard carried by the snapshot.
    return override?.avatar ?? (override?.icon ? undefined : snapshot);
  }
  return snapshot;
}

export function useAgentAvatar(
  commandId: string | undefined,
  snapshot: WizardAvatarData | undefined,
): WizardAvatarData | undefined {
  return useSettings((s) => avatarForCommandId(s, commandId, snapshot));
}

export interface AgentIconProps {
  icon: string;
  color: string;
  avatar?: WizardAvatarData;
  commandId?: string;
  className?: string;
  style?: CSSProperties;
}

export function AgentIcon({ icon, color, avatar, commandId, className, style }: AgentIconProps) {
  const live = useAgentAvatar(commandId, avatar);
  return (
    <span
      aria-hidden="true"
      className={cn('flex shrink-0 items-center justify-center leading-none', className)}
      style={{ backgroundColor: `${color}26`, color, ...style }}
    >
      {live ? <WizardAvatar avatar={live} size="90%" /> : icon}
    </span>
  );
}
