import { X } from 'lucide-react';
import { Button, cn } from '@darkmagicstudios/design-system';
import { useAgents } from './store';
import { AgentIcon } from './AgentIcon';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { basename } from '@/shared/utils';

export function AgentsSidebarSessions() {
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const setActive = useAgents((s) => s.setActive);
  const closeAgent = useAgents((s) => s.closeAgent);

  if (tabs.length === 0) {
    return (
      <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">No running sessions. Use Add agent below.</p>
    );
  }

  return (
    <div className="max-h-44 overflow-y-auto px-2 pb-2 pt-1">
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        const needsAttention = tab.status === 'attention' && !isActive;
        const exited = tab.status === 'exited';
        const color = tab.color || DEFAULT_AGENT_STYLE.color;
        const icon = tab.icon || tab.name.trim().charAt(0).toUpperCase() || '›';
        return (
          <div
            key={tab.id}
            className={cn(
              'group mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
              isActive
                ? 'bg-primary/15 text-foreground'
                : needsAttention
                  ? 'bg-warning/15 text-foreground'
                  : exited
                    ? 'text-muted hover:bg-surface-raised/60'
                    : 'text-muted hover:bg-surface-raised/60 hover:text-foreground',
            )}
          >
            <AgentIcon
              color={color}
              icon={icon}
              avatar={tab.avatar}
              commandId={tab.commandId}
              className="size-5 shrink-0 rounded text-[10px]"
            />
            <button
              type="button"
              onClick={() => setActive(tab.id)}
              title={`${tab.name} · ${tab.repoPath}`}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block truncate font-medium">{tab.name}</span>
              <span className="block truncate font-mono text-[10px] text-faint">{basename(tab.repoPath)}</span>
            </button>
            {needsAttention && (
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning" aria-hidden />
            )}
            {index < 9 && (
              <span className="hidden shrink-0 font-mono text-[9px] text-faint group-hover:inline">⌥{index + 1}</span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Close ${tab.name}`}
              onClick={() => closeAgent(tab.id)}
            >
              <X className="size-3" />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
