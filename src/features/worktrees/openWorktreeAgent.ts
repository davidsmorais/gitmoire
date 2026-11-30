import { toast } from 'sonner';
import type { CliAgentInfo, WorktreeInfo } from '@darkmagicstudios/core';
import { useRepo } from '@/features/repository/store';
import { useAgents } from '@/features/agents/store';
import { launchWithPrompt } from '@/features/agents/agentLaunch';
import { resolveAgentStyle } from '@/features/agents/agentStyle';
import { useSettings } from '@/features/settings/store';

export async function detectWorktreeCliAgents(): Promise<CliAgentInfo[]> {
  return useAgents.getState().ensureDetected();
}

export async function openWorktreeCli(worktree: WorktreeInfo, promptText?: string): Promise<void> {
  if (worktree.isMissing) return;
  const agents = await detectWorktreeCliAgents();
  const agent = agents[0];
  if (!agent) {
    toast.info('No AI CLI detected — install Claude Code, Codex, Gemini, OpenCode, Cursor Agent, or Antigravity to open one here.');
    return;
  }
  const style = resolveAgentStyle(agent.id, useSettings.getState().builtinAgents[agent.id]);
  if (!worktree.isCurrent) {
    try {
      await useRepo.getState().open(worktree.path);
    } catch (error) {
      toast.error(`Could not open ${worktree.displayName}: ${(error as { message?: string }).message ?? error}`);
      return;
    }
  }
  const launch = promptText?.trim()
    ? launchWithPrompt(agent.id, null, agent.version, promptText)
    : { args: [] as string[] };
  useAgents.getState().focusOrOpenAgent(worktree.path, {
    name: agent.label,
    program: agent.path,
    args: launch.args,
    commandId: `detected:${agent.id}`,
    color: style.color,
    icon: style.icon,
    avatar: style.avatar,
    ...(launch.initialPrompt ? { initialPrompt: launch.initialPrompt } : {}),
  });
  toast.success(`Opened ${agent.label} in ${worktree.displayName}`);
}
