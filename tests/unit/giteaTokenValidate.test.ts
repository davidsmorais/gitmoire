import { describe, expect, it } from 'vitest';
import { validateGiteaToken } from '@darkmagicstudios/core';

describe('validateGiteaToken', () => {
  it('throws after one https response when the body is not json', async () => {
    const calls: string[] = [];
    await expect(
      validateGiteaToken('git.corp', async (url) => {
        calls.push(url);
        return { status: 200, body: '<html><body>Sign in</body></html>' };
      }),
    ).rejects.toThrow(/did not respond like Gitea/);
    expect(calls).toEqual(['https://git.corp/api/v1/user']);
  });

  it('throws after one https response when the token is rejected', async () => {
    const calls: string[] = [];
    await expect(
      validateGiteaToken('git.corp', async (url) => {
        calls.push(url);
        return { status: 401, body: '{"message":"invalid token"}' };
      }),
    ).rejects.toThrow(/rejected the token \(401\)/);
    expect(calls).toEqual(['https://git.corp/api/v1/user']);
  });

  it('tries http only after an https transport failure on self-hosted hosts', async () => {
    const calls: string[] = [];
    const result = await validateGiteaToken('git.corp', async (url) => {
      calls.push(url);
      if (url.startsWith('https://')) {
        throw new Error('ECONNREFUSED');
      }
      return { status: 200, body: JSON.stringify({ login: 'alice' }) };
    });
    expect(calls).toEqual(['https://git.corp/api/v1/user', 'http://git.corp/api/v1/user']);
    expect(result).toEqual({ login: 'alice' });
  });

  it('never tries http on codeberg.org', async () => {
    const calls: string[] = [];
    const result = await validateGiteaToken('codeberg.org', async (url) => {
      calls.push(url);
      throw new Error('ECONNREFUSED');
    });
    expect(calls).toEqual(['https://codeberg.org/api/v1/user']);
    expect(result).toBe('unreachable');
  });
});
