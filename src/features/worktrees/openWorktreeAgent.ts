import { toast } from 'sonner';
import type { CliAgentInfo, WorktreeInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useAgents } from '@/features/agents/store';
import { styleForAgent } from '@/features/agents/agentStyle';

let cached: CliAgentInfo[] | null = null;
let scannedAt = 0;
let inFlight: Promise<CliAgentInfo[]> | null = null;

const FRESH_MS = 60_000;

export async function detectWorktreeCliAgents(): Promise<CliAgentInfo[]> {
  if (cached && Date.now() - scannedAt < FRESH_MS) return cached;
  if (!inFlight) {
    inFlight = ipc
      .aiCliDetect()
      .then((agents) => {
        cached = agents;
        scannedAt = Date.now();
        return agents;
      })
      .catch(() => [])
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

export async function openWorktreeCli(worktree: WorktreeInfo): Promise<void> {
  if (worktree.isMissing) return;
  const agents = await detectWorktreeCliAgents();
  const agent = agents[0];
  if (!agent) {
    toast.info('No AI CLI detected — install Claude Code, Codex, Gemini, OpenCode, or Antigravity to open one here.');
    return;
  }
  const style = styleForAgent(agent.id);
  if (!worktree.isCurrent) {
    try {
      await useRepo.getState().open(worktree.path);
    } catch (error) {
      toast.error(`Could not open ${worktree.name}: ${(error as { message?: string }).message ?? error}`);
      return;
    }
  }
  useAgents.getState().focusOrOpenAgent(worktree.path, {
    name: agent.label,
    program: agent.path,
    args: [],
    commandId: `detected:${agent.id}`,
    color: style.color,
    icon: style.icon,
  });
  toast.success(`Opened ${agent.label} in ${worktree.name}`);
}
