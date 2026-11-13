import { describe, expect, it } from 'vitest';
import { launchWithPrompt } from '@/features/agents/agentLaunch';

describe('launchWithPrompt', () => {
  it('passes the opencode prompt via --prompt and only sends Enter', () => {
    const out = launchWithPrompt('opencode', null, null, ' read brief.md ');
    expect(out.args).toEqual(['--prompt', 'read brief.md']);
    expect(out.initialPrompt).toBe('\r');
  });
  it('still pastes for other agents', () => {
    expect(launchWithPrompt('claude', null, null, 'hi').initialPrompt).toBe('hi\r');
  });
});
