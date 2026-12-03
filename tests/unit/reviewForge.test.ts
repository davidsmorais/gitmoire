import { describe, expect, it } from 'vitest';
import {
  ForgeError,
  azureForgeProvider,
  bitbucketForgeProvider,
  githubForgeProvider,
  gitlabForgeProvider,
  parseForgeRemote,
  type HttpRequest,
  type HttpResponse,
} from '@darkmagicstudios/core';

function fakeHttp(handler: (request: HttpRequest) => HttpResponse) {
  const calls: HttpRequest[] = [];
  const http = async (request: HttpRequest): Promise<HttpResponse> => {
    calls.push(request);
    return handler(request);
  };
  return { http, calls };
}

const remote = (url: string) => {
  const parsed = parseForgeRemote(url);
  if (!parsed) throw new Error('expected a forge remote');
  return parsed;
};

const patch = `@@ -1,2 +1,3 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
`;

const comments = [
  {
    path: 'src/a.ts',
    oldPath: 'src/old-a.ts',
    startLine: 2,
    endLine: 3,
    side: 'new' as const,
    body: 'Fix this.',
  },
  {
    path: 'src/b.ts',
    startLine: 1,
    endLine: 1,
    side: 'old' as const,
    body: 'Removed line note.',
  },
];

describe('github review posting', () => {
  it('posts one batched review with inline comments', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ html_url: 'https://github.com/o/r/pull/7#review' }),
    }));
    const provider = githubForgeProvider(remote('git@github.com:o/r.git'), http);
    const result = await provider.submitReview({
      number: 7,
      body: 'Summary',
      comments,
      headSha: 'abc123',
    });
    expect(result).toMatchObject({ inline: 2, summary: true, failed: 0 });
    expect(result.url).toContain('/pull/7');
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toContain('/repos/o/r/pulls/7/reviews');
    const payload = JSON.parse(calls[0].body ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({ event: 'COMMENT', body: 'Summary', commit_id: 'abc123' });
    const posted = payload.comments as Array<Record<string, unknown>>;
    expect(posted[0]).toMatchObject({
      path: 'src/a.ts',
      line: 3,
      side: 'RIGHT',
      start_line: 2,
      start_side: 'RIGHT',
    });
    expect(posted[1]).toMatchObject({ path: 'src/b.ts', line: 1, side: 'LEFT' });
  });

  it('rejects an empty review', async () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const provider = githubForgeProvider(remote('git@github.com:o/r.git'), http);
    await expect(provider.submitReview({ number: 1, body: '', comments: [] })).rejects.toBeInstanceOf(
      ForgeError,
    );
  });

  it('maps pull request files into review files', async () => {
    const { http, calls } = fakeHttp((request) =>
      request.url.includes('/files')
        ? {
            status: 200,
            body: JSON.stringify([
              {
                filename: 'src/a.ts',
                previous_filename: 'src/old-a.ts',
                additions: 2,
                deletions: 1,
                patch,
              },
              { filename: 'assets/logo.png', additions: 0, deletions: 0 },
            ]),
          }
        : {
            status: 200,
            body: JSON.stringify({ number: 7, head: { sha: 'deadbeef' } }),
          },
    );
    const provider = githubForgeProvider(remote('git@github.com:o/r.git'), http);
    const diff = await provider.pullRequestDiff(7);
    expect(diff.headSha).toBe('deadbeef');
    expect(diff.files[0]).toMatchObject({
      path: 'src/a.ts',
      oldPath: 'src/old-a.ts',
      additions: 2,
      deletions: 1,
    });
    expect(diff.files[1].binary).toBe(true);
    expect(calls).toHaveLength(2);
  });
});

describe('gitlab review posting', () => {
  it('creates draft notes then publishes them in bulk', async () => {
    const { http, calls } = fakeHttp((request) =>
      request.url.endsWith('/bulk_publish')
        ? { status: 201, body: '{}' }
        : { status: 201, body: JSON.stringify({ id: calls.length }) },
    );
    const provider = gitlabForgeProvider(remote('git@gitlab.com:group/project.git'), http);
    const result = await provider.submitReview({
      number: 4,
      body: 'Summary',
      comments,
      diffRefs: { baseSha: 'base', startSha: 'start', headSha: 'head' },
    });
    expect(result).toMatchObject({ inline: 2, summary: true, failed: 0 });
    expect(calls).toHaveLength(4);
    expect(calls[0].url).toContain('/merge_requests/4/draft_notes');
    const summary = JSON.parse(calls[0].body ?? '{}') as { body?: string };
    expect(summary.body).toBe('Summary');
    const positioned = JSON.parse(calls[1].body ?? '{}') as {
      position?: Record<string, unknown>;
    };
    expect(positioned.position).toMatchObject({
      base_sha: 'base',
      start_sha: 'start',
      head_sha: 'head',
      position_type: 'text',
      new_path: 'src/a.ts',
      old_path: 'src/old-a.ts',
      new_line: 3,
    });
    expect(calls[3].url).toContain('/draft_notes/bulk_publish');
  });

  it('requires diff refs before posting', async () => {
    const { http } = fakeHttp(() => ({ status: 201, body: '{}' }));
    const provider = gitlabForgeProvider(remote('git@gitlab.com:group/project.git'), http);
    await expect(
      provider.submitReview({ number: 4, body: 'x', comments: [] }),
    ).rejects.toBeInstanceOf(ForgeError);
  });

  it('maps merge request changes with diff refs', async () => {
    const { http } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        sha: 'head',
        diff_refs: { base_sha: 'base', start_sha: 'start', head_sha: 'head' },
        changes: [{ old_path: 'src/old-a.ts', new_path: 'src/a.ts', diff: `--- a/src/old-a.ts\n+++ b/src/a.ts\n${patch}` }],
      }),
    }));
    const provider = gitlabForgeProvider(remote('git@gitlab.com:group/project.git'), http);
    const diff = await provider.pullRequestDiff(4);
    expect(diff.diffRefs).toEqual({ baseSha: 'base', startSha: 'start', headSha: 'head' });
    expect(diff.files[0].path).toBe('src/a.ts');
    expect(diff.files[0].additions).toBe(2);
  });
});

describe('bitbucket review posting', () => {
  it('posts a summary and individual inline comments', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 201, body: JSON.stringify({ id: 1 }) }));
    const provider = bitbucketForgeProvider(remote('git@bitbucket.org:team/repo.git'), http);
    const result = await provider.submitReview({ number: 9, body: 'Summary', comments });
    expect(result).toMatchObject({ inline: 2, summary: true, failed: 0 });
    expect(calls).toHaveLength(3);
    const summary = JSON.parse(calls[0].body ?? '{}') as { content?: { raw?: string } };
    expect(summary.content?.raw).toBe('Summary');
    const first = JSON.parse(calls[1].body ?? '{}') as { inline?: Record<string, unknown> };
    expect(first.inline).toMatchObject({ path: 'src/a.ts', to: 3 });
    const second = JSON.parse(calls[2].body ?? '{}') as { inline?: Record<string, unknown> };
    expect(second.inline).toMatchObject({ path: 'src/b.ts', from: 1 });
  });

  it('parses the raw pull request diff', async () => {
    const raw = `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n${patch}`;
    const { http } = fakeHttp((request) =>
      request.url.endsWith('/diff')
        ? { status: 200, body: raw }
        : { status: 200, body: JSON.stringify({ id: 9, source: { commit: { hash: 'abc' } } }) },
    );
    const provider = bitbucketForgeProvider(remote('git@bitbucket.org:team/repo.git'), http);
    const diff = await provider.pullRequestDiff(9);
    expect(diff.headSha).toBe('abc');
    expect(diff.files[0].path).toBe('src/a.ts');
    expect(diff.files[0].additions).toBe(2);
  });
});

describe('unsupported review providers', () => {
  it('refuses azure reviews clearly', async () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const provider = azureForgeProvider(
      remote('https://dev.azure.com/contoso/Portal/_git/portal'),
      http,
    );
    await expect(provider.pullRequestDiff(1)).rejects.toBeInstanceOf(ForgeError);
    await expect(provider.submitReview({ number: 1, body: 'x', comments: [] })).rejects.toBeInstanceOf(
      ForgeError,
    );
  });
});
