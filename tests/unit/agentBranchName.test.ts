import { describe, expect, it } from 'vitest';
import { branchNameError, suggestAgentBranch, suggestOrchestratorBranch } from '@/features/worktrees/agentBranchName';

describe('agent branch names', () => {
  it('suggests agent branches', () => {
    expect(suggestAgentBranch('Claude Code', 'ab12')).toBe('agent/claude-code-ab12');
    expect(suggestAgentBranch('!!!', 'ab12')).toBe('agent/agent-ab12');
  });
  it('suggests orchestrator branches from the first words', () => {
    expect(suggestOrchestratorBranch('Add CSV export to the stats page', 'ab12')).toBe(
      'orchestrator/add-csv-export-to-ab12',
    );
    expect(suggestOrchestratorBranch('   ', 'ab12')).toBe('orchestrator/run-ab12');
  });
  it('validates ref names', () => {
    expect(branchNameError('agent/foo-ab12')).toBeNull();
    for (const bad of ['', 'a b', 'a..b', '-x', 'a/', '/a', 'a.lock', 'a~1', 'a//b', 'x.', 'a/.b', 'a@{b']) {
      expect(branchNameError(bad), bad).not.toBeNull();
    }
  });
});
