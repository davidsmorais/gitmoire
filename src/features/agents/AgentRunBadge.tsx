import { cn } from '@darkmagicstudios/design-system';
import type { AgentRunState } from '@/features/orchestra/types';

const LABEL: Record<Exclude<AgentRunState, 'running'>, string> = {
  waiting: 'needs you',
  blocked: 'blocked',
  done: 'done',
  exited: 'exited',
};

interface AgentRunBadgeProps {
  state?: AgentRunState;
  text?: string;
  className?: string;
}

export function AgentRunBadge({ state, text, className }: AgentRunBadgeProps) {
  if (!state || state === 'running') return null;
  return (
    <span
      title={text || LABEL[state]}
      className={cn(
        'shrink-0 rounded px-1 font-mono text-[9px] uppercase',
        state === 'done' && 'bg-success/20 text-success',
        state === 'waiting' && 'animate-pulse bg-warning/20 text-warning',
        state === 'blocked' && 'bg-danger/20 text-danger',
        state === 'exited' && 'bg-muted/20 text-muted',
        className,
      )}
    >
      {LABEL[state]}
    </span>
  );
}
