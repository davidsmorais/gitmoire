import { Bot, ChevronDown, Terminal, Zap } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from '@darkmagicstudios/design-system';
import { DEFAULT_AGENT_STYLE } from '@/features/agents/agentStyle';
import { AgentIcon } from '@/features/agents/AgentIcon';
import { summonCustomCommand } from '@/features/agents/useAgentSummon';
import { runCustomAction } from '@/features/actions/run';
import { useRepo } from '@/features/repository/store';
import { useAgents } from '@/features/agents/store';
import { effectiveActionsFor, repoActionsKey, useSettings } from '@/features/settings/store';

export function AgentsCommandsMenu() {
  const repo = useRepo((s) => s.repo);
  const launchPath = useAgents((s) => s.launchPath);
  const effectiveRepo = repo ?? (launchPath ? { path: launchPath } : null);
  const agentCommands = useSettings((s) => s.agentCommands);
  const globalActions = useSettings((s) => s.customActions);
  const repoCustomActions = useSettings((s) => s.repoCustomActions);
  const path = repoActionsKey(effectiveRepo);
  const customActions = effectiveActionsFor(globalActions, repoCustomActions, path);
  const hasAgents = agentCommands.length > 0;
  const hasCommands = customActions.length > 0;

  if (!effectiveRepo || (!hasAgents && !hasCommands)) return null;

  return (
    <DropdownMenu>
      <Hint label="Agents and commands">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label="Agents and commands">
            <Bot className="size-3.5" />
            <ChevronDown className="size-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="start" className="min-w-56 max-w-72">
        {hasAgents && (
          <>
            <DropdownMenuLabel>Agents</DropdownMenuLabel>
            {agentCommands.map((command) => {
              const name = command.name.trim() || command.program;
              return (
                <DropdownMenuItem key={command.id} onClick={() => summonCustomCommand(command.id)}>
                  <AgentIcon
                    color={command.color || DEFAULT_AGENT_STYLE.color}
                    icon={command.icon || DEFAULT_AGENT_STYLE.icon}
                    avatar={command.avatar}
                    className="size-5 rounded text-xs"
                  />
                  <span className="min-w-0 truncate">{name}</span>
                </DropdownMenuItem>
              );
            })}
          </>
        )}
        {hasAgents && hasCommands && <DropdownMenuSeparator />}
        {hasCommands && (
          <>
            <DropdownMenuLabel>Commands</DropdownMenuLabel>
            {customActions.map((action) => (
              <DropdownMenuItem key={action.id} onClick={() => void runCustomAction(action)}>
                {action.runIn === 'background' ? (
                  <Zap className="size-3.5 shrink-0 text-muted" />
                ) : (
                  <Terminal className="size-3.5 shrink-0 text-muted" />
                )}
                <span className="min-w-0 truncate">{action.label}</span>
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
