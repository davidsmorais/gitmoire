import { useEffect } from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { CLI_AGENTS } from '@darkmagicstudios/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Hint,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';
import { summonShortcutLabel } from '@/shared/summonShortcut';
import { useAgents } from './store';
import { resolveAgentStyle } from './agentStyle';
import { AgentIcon } from './AgentIcon';

export function AgentsSidebarDetected() {
  const detected = useAgents((s) => s.detected);
  const detecting = useAgents((s) => s.detecting);
  const launchPath = useAgents((s) => s.launchPath);
  const openAgent = useAgents((s) => s.openAgent);
  const ensureDetected = useAgents((s) => s.ensureDetected);
  const refreshDetected = useAgents((s) => s.refreshDetected);
  const hiddenAgents = useAgents((s) => s.hiddenAgents);
  const hideAgent = useAgents((s) => s.hideAgent);
  const unhideAgent = useAgents((s) => s.unhideAgent);
  const builtinAgents = useSettings((s) => s.builtinAgents);

  useEffect(() => {
    void ensureDetected();
  }, [ensureDetected]);

  if (detecting && detected.length === 0) {
    return (
      <p className="flex items-center gap-2 px-3 py-3 text-[11px] text-faint">
        <Spinner className="size-3.5 text-primary" />
        Scanning for installed agents…
      </p>
    );
  }

  if (detected.length === 0) {
    return (
      <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">
        No AI CLI found on this machine. Use Add agent for custom commands, or scan again after you install
        one.
      </p>
    );
  }

  const hiddenSet = new Set(hiddenAgents);
  const visible = detected.filter((agent) => !hiddenSet.has(agent.id));
  const hiddenOptions = hiddenAgents.map((id) => ({
    id,
    label: detected.find((agent) => agent.id === id)?.label ?? CLI_AGENTS[id as keyof typeof CLI_AGENTS]?.label ?? id,
  }));

  return (
    <div className="max-h-52 overflow-y-auto px-2 pb-2 pt-1">
      {visible.map((agent) => {
        const style = resolveAgentStyle(agent.id, builtinAgents[agent.id]);
        const shortcut = builtinAgents[agent.id]?.shortcut ?? '';
        const disabled = !launchPath;
        return (
          <div key={agent.id} className="group mb-0.5 flex items-center gap-0.5">
            <button
              type="button"
              disabled={disabled}
              title={disabled ? 'Pick a repository folder first' : agent.path}
              onClick={() => {
                if (!launchPath) return;
                openAgent(launchPath, {
                  name: agent.label,
                  program: agent.path,
                  args: [],
                  commandId: `detected:${agent.id}`,
                  color: style.color,
                  icon: style.icon,
                  ...(style.avatar ? { avatar: style.avatar } : {}),
                });
              }}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-xs transition-colors',
                disabled
                  ? 'cursor-not-allowed opacity-50'
                  : 'text-muted hover:border-border-subtle hover:bg-surface-raised/60 hover:text-foreground',
              )}
            >
              <AgentIcon
                color={style.color}
                icon={style.icon}
                avatar={style.avatar}
                commandId={`detected:${agent.id}`}
                className="size-6 shrink-0 rounded text-[11px]"
              />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-foreground">{agent.label}</span>
                  {agent.version && (
                    <span className="shrink-0 font-mono text-[10px] text-faint">{agent.version}</span>
                  )}
                </span>
                <span className="block truncate font-mono text-[10px] text-faint">{agent.path}</span>
              </span>
              {shortcut && (
                <span className="hidden shrink-0 font-mono text-[9px] text-faint sm:inline">
                  {summonShortcutLabel(shortcut)}
                </span>
              )}
            </button>
            <Hint label={`Hide ${agent.label}`}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-6 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Hide ${agent.label}`}
                onClick={() => hideAgent(agent.id)}
              >
                <EyeOff className="size-3.5" />
              </Button>
            </Hint>
          </div>
        );
      })}
      {visible.length === 0 && (
        <p className="px-2 py-2 text-[11px] leading-relaxed text-faint">
          Every installed agent is hidden. Restore one from the menu below.
        </p>
      )}
      <div className="flex justify-end gap-1 px-1 pt-1">
        {hiddenOptions.length > 0 && (
          <DropdownMenu>
            <Hint label="Show hidden agents">
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] text-faint"
                  aria-label="Show hidden agents"
                >
                  <Eye className="size-3" /> Hidden ({hiddenOptions.length})
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" className="max-h-64 overflow-y-auto">
              <DropdownMenuLabel>Hidden agents</DropdownMenuLabel>
              {hiddenOptions.map(({ id, label }) => (
                <DropdownMenuItem key={id} onClick={() => unhideAgent(id)}>
                  <span className="min-w-0 truncate">{label}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Hint label="Scan again">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-[11px] text-faint"
            disabled={detecting}
            onClick={() => void refreshDetected()}
          >
            {detecting ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />}
            Scan again
          </Button>
        </Hint>
      </div>
    </div>
  );
}
