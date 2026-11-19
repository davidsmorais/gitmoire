import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, ChevronRight } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Hint,
  cn,
} from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { statusKey, useOrchestra } from '@/features/orchestra/store';
import { activateAgentTab } from './agentRepoNav';
import { AgentIcon } from './AgentIcon';
import { AgentRunBadge } from './AgentRunBadge';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { displayTitle, useAgents, type AgentTab } from './store';

const VISIBLE_LIMIT = 2;

function tabIcon(tab: AgentTab, title: string): string {
  return tab.icon || title.trim().charAt(0).toUpperCase() || '›';
}

function AgentTabChip({
  tab,
  active,
  onOpen,
}: {
  tab: AgentTab;
  active: boolean;
  onOpen: (id: string) => void;
}) {
  const title = displayTitle(tab);
  const needsAttention = tab.status === 'attention';
  const runStatuses = useOrchestra((s) => s.statuses);
  const runStatus =
    tab.callsign && tab.runId ? runStatuses[statusKey(tab.runId, tab.callsign)] : undefined;
  return (
    <button
      type="button"
      title={`${title} — ${tab.program}${needsAttention ? ' · needs attention' : ''}`}
      onClick={() => onOpen(tab.id)}
      className={cn(
        'flex min-w-0 max-w-24 shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors',
        active
          ? 'bg-primary/15 text-foreground'
          : needsAttention
            ? 'bg-warning/15 text-foreground'
            : 'text-muted hover:bg-surface-raised hover:text-foreground',
      )}
    >
      <AgentIcon
        color={tab.color || DEFAULT_AGENT_STYLE.color}
        icon={tabIcon(tab, title)}
        avatar={tab.avatar}
        commandId={tab.commandId}
        className="size-4 rounded text-[9px]"
      />
      <span className="min-w-0 truncate">{title}</span>
      <AgentRunBadge state={runStatus?.state} text={runStatus?.text} />
      {needsAttention && (
        <span
          title={`${title} needs attention`}
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning"
        />
      )}
    </button>
  );
}

export function AgentTabsGroup() {
  const repo = useRepo((s) => s.repo);
  const tabs = useAgents((s) => s.tabs);
  const activeId = useAgents((s) => s.activeId);
  const open = useUi((s) => s.agentTabsGroupOpen);
  const toggle = useUi((s) => s.toggleAgentTabsGroup);
  const navigate = useNavigate();

  const repoTabs = useMemo(
    () => (repo ? tabs.filter((tab) => tab.repoPath === repo.path && !tab.archived) : []),
    [tabs, repo],
  );

  if (repoTabs.length === 0) return null;

  const visible = open ? repoTabs.slice(0, VISIBLE_LIMIT) : [];
  const overflow = open ? repoTabs.slice(VISIBLE_LIMIT) : [];

  const openTab = (id: string) => {
    activateAgentTab(id);
    navigate('/agents');
  };

  return (
    <div className="flex min-w-0 items-center">
      <Hint label={open ? 'Collapse agent sessions' : 'Expand agent sessions in this repository'}>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-label={open ? 'Collapse agent sessions' : 'Expand agent sessions'}
          onClick={toggle}
        >
          <Bot className="size-3.5 shrink-0" />
          <span className="text-[11px] font-medium">Agents</span>
          <span className="rounded-sm bg-primary/15 px-1 font-mono text-[10px] text-primary">
            {repoTabs.length}
          </span>
          <ChevronRight
            className={cn('size-3 shrink-0 opacity-60 transition-transform duration-150', open && 'rotate-90')}
          />
        </Button>
      </Hint>
      {open && (
        <div className="flex min-w-0 items-center gap-0.5 overflow-hidden rounded-md border border-border-subtle bg-surface-raised/40 py-0.5 pl-0.5 pr-1">
          {visible.map((tab) => (
            <AgentTabChip key={tab.id} tab={tab} active={tab.id === activeId} onOpen={openTab} />
          ))}
          {overflow.length > 0 && (
            <DropdownMenu>
              <Hint label={`${overflow.length} more agent session${overflow.length === 1 ? '' : 's'}`}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-6 shrink-0 font-mono text-[10px] text-muted"
                    aria-label={`${overflow.length} more agent sessions`}
                  >
                    +{overflow.length}
                  </Button>
                </DropdownMenuTrigger>
              </Hint>
              <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
                <DropdownMenuLabel>Agent sessions</DropdownMenuLabel>
                {overflow.map((tab) => {
                  const title = displayTitle(tab);
                  return (
                    <DropdownMenuItem key={tab.id} onClick={() => openTab(tab.id)}>
                      <AgentIcon
                        color={tab.color || DEFAULT_AGENT_STYLE.color}
                        icon={tabIcon(tab, title)}
                        avatar={tab.avatar}
                        commandId={tab.commandId}
                        className="size-5 rounded text-xs"
                      />
                      <span className="min-w-0 truncate">{title}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
    </div>
  );
}
