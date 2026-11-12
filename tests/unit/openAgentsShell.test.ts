import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useAgents } from '@/features/agents/store';
import { AGENTS_SHELL_COMMAND_ID, openAgentsShell } from '@/features/agents/openAgentsShell';

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}));

describe('openAgentsShell', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
    useAgents.setState({ tabs: [], activeId: null, launchPath: null });
  });

  it('toasts when no repository is available', () => {
    openAgentsShell(null);
    expect(toast.error).toHaveBeenCalledWith('Choose a repository in the sidebar first.');
    expect(useAgents.getState().tabs).toHaveLength(0);
  });

  it('opens a shell tab for the given path', () => {
    openAgentsShell('/tmp/repo');
    const state = useAgents.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0]).toMatchObject({
      repoPath: '/tmp/repo',
      name: 'Terminal',
      program: '',
      commandId: AGENTS_SHELL_COMMAND_ID,
    });
    expect(state.activeId).toBe(state.tabs[0].id);
    expect(state.launchPath).toBe('/tmp/repo');
  });
});
