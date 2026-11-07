import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Hint, Spinner, cn } from '@darkmagicstudios/design-system';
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

  return (
    <div className="max-h-52 overflow-y-auto px-2 pb-2 pt-1">
      {detected.map((agent) => {
        const style = resolveAgentStyle(agent.id, builtinAgents[agent.id]);
        const shortcut = builtinAgents[agent.id]?.shortcut ?? '';
        const disabled = !launchPath;
        return (
          <button
            key={agent.id}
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
              'mb-0.5 flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-xs transition-colors',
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
        );
      })}
      <div className="flex justify-end px-1 pt-1">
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
