import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ipc } from '@/core/ipc';
import { continueSequencerAfterConflicts } from '@/features/conflicts/continueSequencer';
import { useUndo } from '@/features/history/undoStore';

vi.mock('@/core/ipc', () => ({
  ipc: {
    cherryPickContinue: vi.fn(),
    mergeContinue: vi.fn(),
    rebaseContinue: vi.fn(),
  },
}));

const tracked = vi.fn(async ({ action }: { action: () => Promise<unknown> }) => action());

vi.mock('@/features/history/undoStore', () => ({
  useUndo: { getState: () => ({ tracked }) },
}));

describe('continueSequencerAfterConflicts', () => {
  beforeEach(() => vi.clearAllMocks());

  it('continues a cherry-pick and returns subsequent conflicts', async () => {
    const outcome = { status: 'conflicts' as const, message: 'Next pick has conflicts' };
    vi.mocked(ipc.cherryPickContinue).mockResolvedValue(outcome);
    expect(await continueSequencerAfterConflicts('/repo', 'cherrypick')).toBe(outcome);
    expect(ipc.cherryPickContinue).toHaveBeenCalledWith('/repo');
    expect(useUndo.getState().tracked).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/repo', kind: 'cherryPick' }),
    );
    expect(ipc.mergeContinue).not.toHaveBeenCalled();
    expect(ipc.rebaseContinue).not.toHaveBeenCalled();
  });

  it('does nothing without an active sequencer', async () => {
    expect(await continueSequencerAfterConflicts('/repo', undefined)).toBeNull();
    expect(await continueSequencerAfterConflicts('/repo', 'clean')).toBeNull();
    expect(ipc.cherryPickContinue).not.toHaveBeenCalled();
  });

  it('propagates continuation failures', async () => {
    vi.mocked(ipc.cherryPickContinue).mockRejectedValue(new Error('Signing failed'));
    await expect(continueSequencerAfterConflicts('/repo', 'cherrypick')).rejects.toThrow('Signing failed');
  });
});
