import { describe, expect, it } from 'vitest';
import { linearQuery } from '@darkmagicstudios/core';
import type { HttpClient } from '@darkmagicstudios/core';

function mockHttp(status: number, body: string): HttpClient {
  return async () => ({ status, body });
}

describe('linearQuery rate limits', () => {
  it('maps HTTP 400 RATELIMITED bodies to rate-limit errors', async () => {
    await expect(
      linearQuery(
        mockHttp(
          400,
          JSON.stringify({ errors: [{ message: 'Rate limit exceeded', extensions: { code: 'RATELIMITED' } }] }),
        ),
        'key',
        'query { viewer { id } }',
      ),
    ).rejects.toMatchObject({ status: 429 });
  });
});
