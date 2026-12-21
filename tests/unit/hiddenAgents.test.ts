import { describe, expect, it } from 'vitest';
import { sanitizeHiddenAgents, useAgents } from '@/features/agents/store';

describe('hidden installed agents', () => {
  it('sanitizes and deduplicates stored agent ids', () => {
    expect(sanitizeHiddenAgents(['claude', 'vibe', 'bad id', 'claude', 3])).toEqual(['claude', 'vibe']);
    expect(sanitizeHiddenAgents(null)).toEqual([]);
  });

  it('hides and restores an agent idempotently', () => {
    useAgents.setState({ hiddenAgents: [] });
    useAgents.getState().hideAgent('gemini');
    useAgents.getState().hideAgent('gemini');
    expect(useAgents.getState().hiddenAgents).toEqual(['gemini']);
    useAgents.getState().unhideAgent('gemini');
    expect(useAgents.getState().hiddenAgents).toEqual([]);
  });
});
