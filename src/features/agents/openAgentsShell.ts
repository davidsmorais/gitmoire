import { toast } from 'sonner';
import { useAgents, type AgentLaunch } from './store';
import { DEFAULT_AGENT_STYLE } from './agentStyle';

export const AGENTS_SHELL_COMMAND_ID = 'builtin:shell';

export const agentsShellLaunch = (): AgentLaunch => ({
  name: 'Terminal',
  program: '',
  args: [],
  commandId: AGENTS_SHELL_COMMAND_ID,
  color: DEFAULT_AGENT_STYLE.color,
  icon: '⌨️',
});

export function openAgentsShell(repoPath: string | null | undefined): void {
  const path = repoPath?.trim() || useAgents.getState().launchPath;
  if (!path) {
    toast.error('Choose a repository in the sidebar first.');
    return;
  }
  useAgents.getState().openAgent(path, agentsShellLaunch());
}
