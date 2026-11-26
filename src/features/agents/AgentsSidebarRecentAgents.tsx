import { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Hint,
} from '@darkmagicstudios/design-system';
import { isNewTabPage, useAgents, type AgentRecent, type AgentTab } from './store';
import { AGENTS_SHELL_COMMAND_ID } from './openAgentsShell';
import { AgentIcon } from './AgentIcon';
import { DEFAULT_AGENT_STYLE } from './agentStyle';

const VISIBLE = 3;

type QuickAgent = Pick<
  AgentRecent,
  'name' | 'program' | 'args' | 'commandId' | 'color' | 'icon' | 'avatar' | 'customName' | 'sessionId'
>;

function identity(agent: QuickAgent): string {
  if (agent.commandId) return `command:${agent.commandId}`;
  return `program:${agent.program}\u0000${agent.args.join('\u0000')}`;
}

function launchable(tab: AgentTab | AgentRecent): QuickAgent {
  return {
    name: tab.name,
    program: tab.program,
    args: tab.args ?? [],
    commandId: tab.commandId,
    color: tab.color,
    icon: tab.icon,
    ...(tab.avatar ? { avatar: tab.avatar } : {}),
    ...(tab.customName ? { customName: tab.customName } : {}),
    ...(tab.sessionId ? { sessionId: tab.sessionId } : {}),
  };
}

export function AgentsSidebarRecentAgents() {
  const tabs = useAgents((s) => s.tabs);
  const recents = useAgents((s) => s.recents);
  const launchPath = useAgents((s) => s.launchPath);

  const agents = useMemo(() => {
    if (!launchPath) return [];
    const seen = new Set<string>();
    const list: QuickAgent[] = [];
    const push = (candidate: AgentTab | AgentRecent) => {
      if (candidate.repoPath !== launchPath) return;
      if (candidate.commandId === AGENTS_SHELL_COMMAND_ID) return;
      if ('status' in candidate && isNewTabPage(candidate)) return;
      const agent = launchable(candidate);
      const key = identity(agent);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(agent);
    };
    for (const tab of tabs) push(tab);
    for (const recent of recents) {
      if (!recent.archived) push(recent);
    }
    return list;
  }, [tabs, recents, launchPath]);

  if (!launchPath || agents.length === 0) return null;

  const start = (agent: QuickAgent) => {
    useAgents.getState().focusOrOpenAgent(launchPath, {
      name: agent.name,
      program: agent.program,
      args: agent.args,
      commandId: agent.commandId,
      color: agent.color,
      icon: agent.icon,
      ...(agent.avatar ? { avatar: agent.avatar } : {}),
      ...(agent.customName ? { customName: agent.customName } : {}),
      ...(agent.sessionId ? { sessionId: agent.sessionId } : {}),
    });
  };

  const visible = agents.slice(0, VISIBLE);
  const others = agents.slice(VISIBLE);

  return (
    <div className="flex items-center gap-0.5">
      {visible.map((agent) => {
        const title = agent.customName || agent.name;
        return (
          <Hint key={identity(agent)} label={`${title} · ${launchPath}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 shrink-0"
              aria-label={`Start ${title}`}
              onClick={() => start(agent)}
            >
              <AgentIcon
                color={agent.color || DEFAULT_AGENT_STYLE.color}
                icon={agent.icon || title.trim().charAt(0).toUpperCase() || '›'}
                avatar={agent.avatar}
                commandId={agent.commandId}
                className="size-5 rounded text-[10px]"
              />
            </Button>
          </Hint>
        );
      })}
      {others.length > 0 && (
        <DropdownMenu>
          <Hint label="More recent agents">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="size-7 shrink-0" aria-label="More recent agents">
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" side="top" className="max-h-72 overflow-y-auto">
            {others.map((agent) => {
              const title = agent.customName || agent.name;
              return (
                <DropdownMenuItem key={identity(agent)} onClick={() => start(agent)}>
                  <AgentIcon
                    color={agent.color || DEFAULT_AGENT_STYLE.color}
                    icon={agent.icon || title.trim().charAt(0).toUpperCase() || '›'}
                    avatar={agent.avatar}
                    commandId={agent.commandId}
                    className="size-5 shrink-0 rounded text-[10px]"
                  />
                  <span className="min-w-0 truncate">{title}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
