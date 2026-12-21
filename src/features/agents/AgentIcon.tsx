import type { CSSProperties } from 'react';
import { cn } from '@darkmagicstudios/design-system';
import { useAgentAvatar } from './agentAvatar';
import { devIconFor, devIconName } from './devAgentIcons';
import { WizardAvatar } from './wizard/WizardAvatar';
import type { WizardAvatar as WizardAvatarData } from './wizard/types';

export { avatarForCommandId, useAgentAvatar } from './agentAvatar';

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
  const DevIcon = devIconFor(devIconName(icon));
  return (
    <span
      aria-hidden="true"
      className={cn('flex shrink-0 items-center justify-center leading-none', className)}
      style={{ backgroundColor: `${color}26`, color, ...style }}
    >
      {live ? (
        <WizardAvatar avatar={live} size="90%" />
      ) : DevIcon ? (
        <DevIcon size="100%" className="size-full" />
      ) : (
        icon
      )}
    </span>
  );
}
