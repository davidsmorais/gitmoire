import { describe, expect, it } from 'vitest';
import { isEngineNotFoundError, tasksMdTaskProvider } from '@darkmagicstudios/core';

describe('TASKS.md read errors', () => {
  it('treats engine not_found codes as a missing file', async () => {
    expect(
      isEngineNotFoundError({
        code: 'not_found',
        message: 'The system cannot find the file specified. (os error 2)',
      }),
    ).toBe(true);
    const outcome = await tasksMdTaskProvider.connect({
      repoPath: '/repo',
      projectId: null,
      readFile: async () => {
        throw { code: 'not_found', message: 'The system cannot find the file specified. (os error 2)' };
      },
    });
    expect(outcome).toEqual({ kind: 'disconnected', reason: 'not_configured' });
  });

  it('surfaces permission failures as provider errors', async () => {
    const outcome = await tasksMdTaskProvider.connect({
      repoPath: '/repo',
      projectId: null,
      readFile: async () => {
        throw { code: 'io', message: 'Permission denied (os error 13)' };
      },
    });
    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect(outcome.code).toBe('provider');
    }
  });
});
