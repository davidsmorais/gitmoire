import { X } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';
import type { AgentRunState } from '@/features/orchestra/types';
import { AgentIcon } from './AgentIcon';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import type { WizardAvatar } from './wizard/types';

interface AgentPaneHeaderProps {
  title: string;
  state: AgentRunState | 'exited';
  color?: string;
  icon?: string;
  avatar?: WizardAvatar;
  commandId?: string;
  onClose?: () => void;
}

const STATE_LABEL: Record<AgentRunState | 'exited', string> = {
  running: 'running',
  waiting: 'waiting',
  blocked: 'blocked',
  done: 'done',
  exited: 'exited',
};

export function AgentPaneHeader({ title, state, color, icon, avatar, commandId, onClose }: AgentPaneHeaderProps) {
  return (
    <div
      className={cn(
        'group flex h-6 shrink-0 items-center gap-1.5 border-b border-border-subtle px-1.5 text-[11px]',
        state === 'waiting' ? 'bg-warning/15 text-foreground' : 'bg-surface-raised/50 text-muted',
      )}
    >
      <AgentIcon
        color={color || DEFAULT_AGENT_STYLE.color}
        icon={icon || title.trim().charAt(0).toUpperCase() || '›'}
        avatar={avatar}
        commandId={commandId}
        className="size-4 rounded text-[9px]"
      />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span
        className={cn(
          'shrink-0 rounded px-1 font-mono text-[9px] uppercase',
          state === 'running' && 'bg-info/15 text-info',
          state === 'done' && 'bg-success/20 text-success',
          state === 'waiting' && 'animate-pulse bg-warning/20 text-warning',
          state === 'blocked' && 'bg-danger/20 text-danger',
          state === 'exited' && 'bg-muted/20 text-muted',
        )}
      >
        {STATE_LABEL[state]}
      </span>
      {onClose && (
        <button
          className="shrink-0 rounded p-0.5 text-faint hover:bg-surface hover:text-foreground"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}
