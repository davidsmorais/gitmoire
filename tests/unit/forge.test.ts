import { describe, expect, it } from 'vitest';
import {
  ForgeError,
  azureForgeProvider,
  bitbucketForgeProvider,
  bitbucketServerForgeProvider,
  createForgeProvider,
  forgeIssuePrompt,
  giteaAccumulatePages,
  giteaApiBase,
  giteaCheckEntriesFromCombined,
  giteaDraftTitle,
  giteaForgeProvider,
  giteaProbeSchemes,
  giteaPullIsDraft,
  giteaReviewCommentBody,
  giteaReviewFilesFromPullDiff,
  mapGiteaCommitCheckStatus,
  githubApiBase,
  githubForgeProvider,
  gitlabForgeProvider,
  parseForgeRemote,
  pickForgeRemote,
  suggestForgeBranchName,
  type HttpRequest,
  type HttpResponse,
  type IssueInfo,
} from '@darkmagicstudios/core';

function fakeHttp(handler: (request: HttpRequest) => HttpResponse) {
  const calls: HttpRequest[] = [];
  const http = async (request: HttpRequest): Promise<HttpResponse> => {
    calls.push(request);
    return handler(request);
  };
  return { http, calls };
}

const githubRemote = () => {
  const remote = parseForgeRemote('git@github.com:dark-magic-studios/gitmoire.git');
  if (!remote) throw new Error('expected a parsed remote');
  return remote;
};

const samplePull = (overrides: Record<string, unknown> = {}) => ({
  number: 12,
  title: 'Add worktrees',
  html_url: 'https://github.com/dark-magic-studios/gitmoire/pull/12',
  state: 'open',
  draft: false,
  merged_at: null,
  created_at: '2026-08-20T10:00:00Z',
  updated_at: '2026-08-21T11:30:00Z',
  user: { login: 'dara', avatar_url: 'https://avatars.example/dara' },
  head: { ref: 'feature/worktrees', sha: 'abc123', repo: { full_name: 'dark-magic-studios/gitmoire' } },
  base: { ref: 'main' },
  ...overrides,
});

describe('parseForgeRemote', () => {
  it('parses github https, scp and ssh remotes', () => {
    for (const url of [
      'https://github.com/dark-magic-studios/gitmoire.git',
      'git@github.com:dark-magic-studios/gitmoire.git',
      'ssh://git@github.com/dark-magic-studios/gitmoire',
    ]) {
      const remote = parseForgeRemote(url);
      expect(remote?.kind).toBe('github');
      expect(remote?.host).toBe('github.com');
      expect(remote?.owner).toBe('dark-magic-studios');
      expect(remote?.repo).toBe('gitmoire');
    }
  });

  it('rejects github paths that are not owner/repo', () => {
    expect(parseForgeRemote('https://github.com/dark-magic-studios')).toBeNull();
    expect(parseForgeRemote('https://github.com/a/b/c')).toBeNull();
  });

  it('parses gitlab subgroups into the owner', () => {
    const remote = parseForgeRemote('git@gitlab.example.com:group/subgroup/project.git');
    expect(remote?.kind).toBe('gitlab');
    expect(remote?.owner).toBe('group/subgroup');
    expect(remote?.repo).toBe('project');
  });

  it('parses bitbucket cloud and server shapes', () => {
    const cloud = parseForgeRemote('git@bitbucket.org:team/repo.git');
    expect(cloud?.kind).toBe('bitbucket');
    expect(cloud?.owner).toBe('team');
    const server = parseForgeRemote('https://bitbucket.corp.dev/scm/PROJ/repo.git');
    expect(server?.kind).toBe('bitbucket-server');
    expect(server?.owner).toBe('PROJ');
    expect(server?.repo).toBe('repo');
  });

  it('parses azure devops and legacy visualstudio remotes', () => {
    const dev = parseForgeRemote('https://dev.azure.com/contoso/Portal/_git/portal');
    expect(dev?.kind).toBe('azure');
    expect(dev?.owner).toBe('contoso');
    expect(dev?.project).toBe('Portal');
    expect(dev?.repo).toBe('portal');

    const legacy = parseForgeRemote('https://contoso.visualstudio.com/Portal/_git/portal');
    expect(legacy?.kind).toBe('azure');
    expect(legacy?.owner).toBe('contoso');
    expect(legacy?.project).toBe('Portal');
    expect(legacy?.repo).toBe('portal');

    expect(parseForgeRemote('https://dev.azure.com/contoso/_git/portal')).toBeNull();
    expect(parseForgeRemote('https://dev.azure.com/contoso/Portal/portal')).toBeNull();
    expect(parseForgeRemote('https://contoso.visualstudio.com/Portal/portal')).toBeNull();
  });

  it('returns null for unknown forges and non-remote strings', () => {
    expect(parseForgeRemote('git@git.sr.ht:~user/repo')).toBeNull();
    expect(parseForgeRemote('not a url')).toBeNull();
  });

  it('parses GitLab remotes on custom hosts when the connected account is GitLab', () => {
    const remote = parseForgeRemote('git@git.corp.dev:team/api.git', { accountProvider: 'gitlab-self' });
    expect(remote).toMatchObject({ kind: 'gitlab', host: 'git.corp.dev', owner: 'team', repo: 'api' });
  });

  it('parses Codeberg and hostname-gitea remotes by default', () => {
    const codeberg = parseForgeRemote('https://codeberg.org/acme/app.git');
    expect(codeberg).toMatchObject({ kind: 'gitea', host: 'codeberg.org', owner: 'acme', repo: 'app' });
    const forgejo = parseForgeRemote('git@forgejo.corp.dev:team/api.git');
    expect(forgejo).toMatchObject({ kind: 'gitea', host: 'forgejo.corp.dev', owner: 'team', repo: 'api' });
  });

  it('parses Gitea remotes on custom hosts when the connected account is Gitea', () => {
    const remote = parseForgeRemote('git@git.corp.dev:team/api.git', { accountProvider: 'gitea-self' });
    expect(remote).toMatchObject({ kind: 'gitea', host: 'git.corp.dev', owner: 'team', repo: 'api' });
  });
});

describe('createForgeProvider', () => {
  it('creates providers for github, gitlab and bitbucket cloud', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    expect(createForgeProvider(githubRemote(), http)?.kind).toBe('github');
    const gitlab = parseForgeRemote('git@gitlab.com:group/project.git');
    expect(gitlab && createForgeProvider(gitlab, http)?.kind).toBe('gitlab');
    const cloud = parseForgeRemote('git@bitbucket.org:team/repo.git');
    expect(cloud && createForgeProvider(cloud, http)?.kind).toBe('bitbucket');
  });

  it('creates a provider for bitbucket server', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    const server = parseForgeRemote('https://bitbucket.corp.dev/scm/PROJ/repo.git');
    expect(server && createForgeProvider(server, http)?.kind).toBe('bitbucket-server');
  });

  it('creates a provider for azure devops', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const azure = parseForgeRemote('https://dev.azure.com/contoso/Portal/_git/portal');
    expect(azure && createForgeProvider(azure, http)?.kind).toBe('azure');
  });

  it('creates a provider for gitea and codeberg', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    const codeberg = parseForgeRemote('https://codeberg.org/acme/app.git');
    expect(codeberg && createForgeProvider(codeberg, http)?.kind).toBe('gitea');
  });
});

describe('githubForgeProvider', () => {
  it('uses api.github.com for github.com and /api/v3 for enterprise hosts', () => {
    expect(githubApiBase('github.com')).toBe('https://api.github.com');
    expect(githubApiBase('github.corp.dev:8443')).toBe('https://github.corp.dev:8443/api/v3');
  });

  it('lists open pull requests with mapped fields', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        samplePull(),
        samplePull({
          number: 13,
          draft: true,
          head: { ref: 'fix/typo', sha: 'def456', repo: { full_name: 'someone/gitmoire' } },
        }),
        samplePull({ number: 14, head: { ref: 'gone', sha: 'ffff00', repo: null } }),
      ]),
    }));
    const prs = await githubForgeProvider(githubRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://api.github.com/repos/dark-magic-studios/gitmoire/pulls?state=open&sort=updated&direction=desc&per_page=50',
    );
    expect(prs).toHaveLength(3);
    expect(prs[0]).toMatchObject({
      number: 12,
      title: 'Add worktrees',
      author: 'dara',
      sourceBranch: 'feature/worktrees',
      targetBranch: 'main',
      state: 'open',
      isDraft: false,
      isFromFork: false,
    });
    expect(prs[0].updatedAt).toBe(Math.floor(Date.parse('2026-08-21T11:30:00Z') / 1000));
    expect(prs[1].isDraft).toBe(true);
    expect(prs[1].isFromFork).toBe(true);
    expect(prs[2].isFromFork).toBe(true);
  });

  it('creates a pull request and returns the mapped result', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 201,
      body: JSON.stringify(samplePull({ number: 21, title: 'New feature' })),
    }));
    const created = await githubForgeProvider(githubRemote(), http).createPullRequest({
      title: 'New feature',
      body: 'Adds the thing.',
      sourceBranch: 'feature/thing',
      targetBranch: 'main',
      draft: true,
    });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.github.com/repos/dark-magic-studios/gitmoire/pulls');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      title: 'New feature',
      head: 'feature/thing',
      base: 'main',
      body: 'Adds the thing.',
      draft: true,
    });
    expect(created.number).toBe(21);
  });

  it('surfaces github error messages with the status', async () => {
    const { http } = fakeHttp(() => ({
      status: 422,
      body: JSON.stringify({
        message: 'Validation Failed',
        errors: [{ message: 'A pull request already exists for feature/thing.' }],
      }),
    }));
    await expect(
      githubForgeProvider(githubRemote(), http).listOpenPullRequests(),
    ).rejects.toMatchObject({
      name: 'ForgeError',
      status: 422,
      message: expect.stringContaining('A pull request already exists'),
    } satisfies Partial<ForgeError> & { message: unknown });
  });

  it('reads the default branch with a fallback', async () => {
    const { http } = fakeHttp((request) => ({
      status: 200,
      body: request.url.endsWith('/repos/dark-magic-studios/gitmoire')
        ? JSON.stringify({ default_branch: 'develop' })
        : '{}',
    }));
    await expect(githubForgeProvider(githubRemote(), http).defaultBranch()).resolves.toBe('develop');
  });

  it('checks out same-repo branches with tracking and fork PRs via refs/pull', async () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    const provider = githubForgeProvider(githubRemote(), http);
    const base = {
      number: 12,
      title: 't',
      author: 'a',
      authorAvatarUrl: null,
      sourceBranch: 'feature/worktrees',
      targetBranch: 'main',
      url: '',
      state: 'open' as const,
      isDraft: false,
      headSha: '',
      createdAt: 0,
      updatedAt: 0,
    };
    expect(provider.checkoutSpec({ ...base, isFromFork: false })).toEqual({
      sourceRef: 'refs/heads/feature/worktrees',
      localBranch: 'feature/worktrees',
      track: true,
    });
    expect(provider.checkoutSpec({ ...base, isFromFork: true })).toEqual({
      sourceRef: 'refs/pull/12/head',
      localBranch: 'pr/12',
      track: false,
    });
  });
});

describe('gitlabForgeProvider', () => {
  const gitlabRemote = () => {
    const remote = parseForgeRemote('git@gitlab.example.com:group/subgroup/project.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const sampleMr = (overrides: Record<string, unknown> = {}) => ({
    iid: 7,
    title: 'Fix pipeline',
    web_url: 'https://gitlab.example.com/group/subgroup/project/-/merge_requests/7',
    state: 'opened',
    draft: false,
    sha: 'abc999',
    created_at: '2026-08-20T10:00:00Z',
    updated_at: '2026-08-21T11:30:00Z',
    author: { username: 'maly', avatar_url: 'https://gitlab.example.com/a.png' },
    source_branch: 'fix/pipeline',
    target_branch: 'main',
    source_project_id: 42,
    target_project_id: 42,
    ...overrides,
  });

  it('lists merge requests through the url-encoded project path', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([sampleMr(), sampleMr({ iid: 8, source_project_id: 99 })]),
    }));
    const prs = await gitlabForgeProvider(gitlabRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://gitlab.example.com/api/v4/projects/group%2Fsubgroup%2Fproject/merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=50',
    );
    expect(prs[0]).toMatchObject({
      number: 7,
      author: 'maly',
      sourceBranch: 'fix/pipeline',
      state: 'open',
      isFromFork: false,
    });
    expect(prs[1].isFromFork).toBe(true);
  });

  it('creates a merge request with a draft title prefix', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 201, body: JSON.stringify(sampleMr()) }));
    await gitlabForgeProvider(gitlabRemote(), http).createPullRequest({
      title: 'Fix pipeline',
      body: 'Details',
      sourceBranch: 'fix/pipeline',
      targetBranch: 'main',
      draft: true,
    });
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      title: 'Draft: Fix pipeline',
      description: 'Details',
      source_branch: 'fix/pipeline',
      target_branch: 'main',
    });
  });

  it('surfaces gitlab array error messages', async () => {
    const { http } = fakeHttp(() => ({
      status: 409,
      body: JSON.stringify({ message: ['Another open merge request already exists'] }),
    }));
    await expect(
      gitlabForgeProvider(gitlabRemote(), http).listOpenPullRequests(),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('Another open merge request'),
    });
  });

  it('checks out fork merge requests via refs/merge-requests', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    const provider = gitlabForgeProvider(gitlabRemote(), http);
    const pr = {
      number: 7,
      title: 't',
      author: 'a',
      authorAvatarUrl: null,
      sourceBranch: 'fix/pipeline',
      targetBranch: 'main',
      url: '',
      state: 'open' as const,
      isDraft: false,
      isFromFork: true,
      headSha: '',
      createdAt: 0,
      updatedAt: 0,
    };
    expect(provider.checkoutSpec(pr)).toEqual({
      sourceRef: 'refs/merge-requests/7/head',
      localBranch: 'mr/7',
      track: false,
    });
    expect(provider.checkoutSpec({ ...pr, isFromFork: false })).toEqual({
      sourceRef: 'refs/heads/fix/pipeline',
      localBranch: 'fix/pipeline',
      track: true,
    });
  });
});

describe('bitbucketForgeProvider', () => {
  const bitbucketRemote = () => {
    const remote = parseForgeRemote('git@bitbucket.org:team/repo.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const samplePr = (overrides: Record<string, unknown> = {}) => ({
    id: 3,
    title: 'Update docs',
    state: 'OPEN',
    created_on: '2026-08-20T10:00:00Z',
    updated_on: '2026-08-21T11:30:00Z',
    author: { display_name: 'Sokha Chan', nickname: 'sokha', links: { avatar: { href: 'https://bb/a.png' } } },
    source: { branch: { name: 'docs/update' }, commit: { hash: 'ff00aa' }, repository: { full_name: 'team/repo' } },
    destination: { branch: { name: 'main' } },
    links: { html: { href: 'https://bitbucket.org/team/repo/pull-requests/3' } },
    ...overrides,
  });

  it('lists open pull requests from the values envelope', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ values: [samplePr()] }),
    }));
    const prs = await bitbucketForgeProvider(bitbucketRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://api.bitbucket.org/2.0/repositories/team/repo/pullrequests?state=OPEN&sort=-updated_on&pagelen=50',
    );
    expect(prs[0]).toMatchObject({
      number: 3,
      author: 'sokha',
      sourceBranch: 'docs/update',
      targetBranch: 'main',
      state: 'open',
      isFromFork: false,
    });
  });

  it('creates a pull request with source and destination branches', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 201, body: JSON.stringify(samplePr()) }));
    await bitbucketForgeProvider(bitbucketRemote(), http).createPullRequest({
      title: 'Update docs',
      body: 'Details',
      sourceBranch: 'docs/update',
      targetBranch: 'main',
      draft: false,
    });
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      title: 'Update docs',
      description: 'Details',
      source: { branch: { name: 'docs/update' } },
      destination: { branch: { name: 'main' } },
    });
  });

  it('surfaces bitbucket error messages', async () => {
    const { http } = fakeHttp(() => ({
      status: 400,
      body: JSON.stringify({ error: { message: 'source branch not found' } }),
    }));
    await expect(
      bitbucketForgeProvider(bitbucketRemote(), http).listOpenPullRequests(),
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining('source branch not found') });
  });

  it('tracks same-repo branches and has no checkout for fork pull requests', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const provider = bitbucketForgeProvider(bitbucketRemote(), http);
    const pr = {
      number: 3,
      title: 't',
      author: 'a',
      authorAvatarUrl: null,
      sourceBranch: 'docs/update',
      targetBranch: 'main',
      url: '',
      state: 'open' as const,
      isDraft: false,
      isFromFork: false,
      headSha: '',
      createdAt: 0,
      updatedAt: 0,
    };
    expect(provider.checkoutSpec(pr)).toEqual({
      sourceRef: 'refs/heads/docs/update',
      localBranch: 'docs/update',
      track: true,
    });
    expect(provider.checkoutSpec({ ...pr, isFromFork: true })).toBeNull();
  });
});

describe('pickForgeRemote', () => {
  const remotes = [
    { name: 'github', url: 'git@github.com:me/test.git' },
    { name: 'origin', url: 'git@bitbucket.org:team/test.git' },
  ];

  it('prefers the remote of the current branch upstream', () => {
    expect(pickForgeRemote(remotes, 'github/feature/test1')?.name).toBe('github');
    expect(pickForgeRemote(remotes, 'origin/feature/test1')?.name).toBe('origin');
  });

  it('falls back to origin, then the first remote', () => {
    expect(pickForgeRemote(remotes, null)?.name).toBe('origin');
    expect(pickForgeRemote(remotes, 'gone/branch')?.name).toBe('origin');
    expect(pickForgeRemote([remotes[0]], null)?.name).toBe('github');
    expect(pickForgeRemote([], null)).toBeNull();
  });
});

describe('github validation errors', () => {
  it('spells out field-level errors that carry no message', async () => {
    const { http } = fakeHttp(() => ({
      status: 422,
      body: JSON.stringify({
        message: 'Validation Failed',
        errors: [{ resource: 'PullRequest', field: 'head', code: 'invalid' }],
      }),
    }));
    await expect(
      githubForgeProvider(githubRemote(), http).createPullRequest({
        title: 't',
        body: '',
        sourceBranch: 'feature/x',
        targetBranch: 'main',
        draft: false,
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('the source branch does not exist on this remote'),
    });
  });
});

describe('gitlab self-hosted scheme fallback', () => {
  it('retries over http when the https transport fails on a self-hosted instance', async () => {
    const calls: HttpRequest[] = [];
    const http = async (request: HttpRequest): Promise<HttpResponse> => {
      calls.push(request);
      if (request.url.startsWith('https://')) {
        throw new Error('request failed: error sending request for url');
      }
      return { status: 200, body: '[]' };
    };
    const remote = parseForgeRemote('git@gitlab.example.com:team/api.git');
    if (!remote) throw new Error('expected a parsed remote');
    const prs = await gitlabForgeProvider(remote, http).listOpenPullRequests();
    expect(prs).toEqual([]);
    expect(calls[0].url.startsWith('https://gitlab.example.com/api/v4/')).toBe(true);
    expect(calls[1].url.startsWith('http://gitlab.example.com/api/v4/')).toBe(true);
  });

  it('never falls back to http for gitlab.com or on api-level errors', async () => {
    const attempted: string[] = [];
    const failing = async (request: HttpRequest): Promise<HttpResponse> => {
      attempted.push(request.url);
      throw new Error('request failed: error sending request for url');
    };
    const cloud = parseForgeRemote('git@gitlab.com:group/project.git');
    if (!cloud) throw new Error('expected a parsed remote');
    await expect(gitlabForgeProvider(cloud, failing).listOpenPullRequests()).rejects.toThrow();
    expect(attempted).toHaveLength(1);

    const apiError = async (): Promise<HttpResponse> => ({
      status: 401,
      body: JSON.stringify({ message: '401 Unauthorized' }),
    });
    const selfHosted = parseForgeRemote('git@gitlab.example.com:group/project.git');
    if (!selfHosted) throw new Error('expected a parsed remote');
    await expect(
      gitlabForgeProvider(selfHosted, apiError).listOpenPullRequests(),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe('reviewer candidates and requests', () => {
  it('github lists collaborators and requests reviewers after creating', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/collaborators')) {
        return {
          status: 200,
          body: JSON.stringify([
            { login: 'dara', name: 'Dara Kim', avatar_url: 'https://a/dara' },
            { login: 'maly' },
          ]),
        };
      }
      if (request.url.endsWith('/requested_reviewers')) {
        return { status: 201, body: JSON.stringify(samplePull()) };
      }
      return { status: 201, body: JSON.stringify(samplePull({ number: 30 })) };
    });
    const provider = githubForgeProvider(githubRemote(), http);
    const users = await provider.listReviewerCandidates();
    expect(users).toEqual([
      { id: 'dara', username: 'dara', name: 'Dara Kim', avatarUrl: 'https://a/dara' },
      { id: 'maly', username: 'maly', name: 'maly', avatarUrl: null },
    ]);
    const pr = await provider.createPullRequest({
      title: 't',
      body: '',
      sourceBranch: 'feature/x',
      targetBranch: 'main',
      draft: false,
      reviewerIds: ['dara'],
    });
    expect(pr.number).toBe(30);
    const reviewerCall = calls.find((c) => c.url.endsWith('/pulls/30/requested_reviewers'));
    expect(reviewerCall?.method).toBe('POST');
    expect(JSON.parse(reviewerCall?.body ?? '{}')).toEqual({ reviewers: ['dara'] });
  });

  it('github still returns the created pr when the reviewer request fails', async () => {
    const { http } = fakeHttp((request) => {
      if (request.url.endsWith('/requested_reviewers')) {
        return { status: 422, body: JSON.stringify({ message: 'Reviews may not be requested' }) };
      }
      return { status: 201, body: JSON.stringify(samplePull({ number: 31 })) };
    });
    const pr = await githubForgeProvider(githubRemote(), http).createPullRequest({
      title: 't',
      body: '',
      sourceBranch: 'feature/x',
      targetBranch: 'main',
      draft: false,
      reviewerIds: ['dara'],
    });
    expect(pr.number).toBe(31);
  });

  it('gitlab lists project members and embeds reviewer_ids on create', async () => {
    const remote = parseForgeRemote('git@gitlab.example.com:group/project.git');
    if (!remote) throw new Error('expected a parsed remote');
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/members/all')) {
        return {
          status: 200,
          body: JSON.stringify([
            { id: 5, username: 'maly', name: 'Maly Sok', avatar_url: 'https://a/maly', state: 'active' },
            { id: 6, username: 'gone', name: 'Blocked', state: 'blocked' },
          ]),
        };
      }
      return {
        status: 201,
        body: JSON.stringify({ iid: 9, title: 't', state: 'opened' }),
      };
    });
    const provider = gitlabForgeProvider(remote, http);
    const users = await provider.listReviewerCandidates();
    expect(users).toEqual([
      { id: '5', username: 'maly', name: 'Maly Sok', avatarUrl: 'https://a/maly' },
    ]);
    await provider.createPullRequest({
      title: 't',
      body: '',
      sourceBranch: 'f',
      targetBranch: 'main',
      draft: false,
      reviewerIds: ['5'],
    });
    const createCall = calls.find((c) => c.method === 'POST');
    expect(JSON.parse(createCall?.body ?? '{}').reviewer_ids).toEqual([5]);
  });

  it('bitbucket lists workspace members and embeds reviewer uuids on create', async () => {
    const remote = parseForgeRemote('git@bitbucket.org:team/repo.git');
    if (!remote) throw new Error('expected a parsed remote');
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/workspaces/team/members')) {
        return {
          status: 200,
          body: JSON.stringify({
            values: [
              {
                user: {
                  uuid: '{u-1}',
                  nickname: 'sokha',
                  display_name: 'Sokha Chan',
                  links: { avatar: { href: 'https://a/s' } },
                },
              },
            ],
          }),
        };
      }
      return {
        status: 201,
        body: JSON.stringify({ id: 4, title: 't', state: 'OPEN' }),
      };
    });
    const provider = bitbucketForgeProvider(remote, http);
    const users = await provider.listReviewerCandidates();
    expect(users).toEqual([
      { id: '{u-1}', username: 'sokha', name: 'Sokha Chan', avatarUrl: 'https://a/s' },
    ]);
    await provider.createPullRequest({
      title: 't',
      body: '',
      sourceBranch: 'f',
      targetBranch: 'main',
      draft: false,
      reviewerIds: ['{u-1}'],
    });
    const createCall = calls.find((c) => c.method === 'POST');
    expect(JSON.parse(createCall?.body ?? '{}').reviewers).toEqual([{ uuid: '{u-1}' }]);
  });
});

describe('gitlab scheme fallback safety', () => {
  it('never retries a POST over http', async () => {
    const attempted: string[] = [];
    const http = async (request: HttpRequest): Promise<HttpResponse> => {
      attempted.push(request.url);
      throw new Error('request failed: error sending request for url');
    };
    const remote = parseForgeRemote('git@gitlab-post.corp.dev:g/p.git');
    if (!remote) throw new Error('expected a parsed remote');
    await expect(
      gitlabForgeProvider(remote, http).createPullRequest({
        title: 't',
        body: '',
        sourceBranch: 'f',
        targetBranch: 'main',
        draft: false,
      }),
    ).rejects.toThrow();
    expect(attempted).toHaveLength(1);
    expect(attempted[0].startsWith('https://')).toBe(true);
  });

  it('keeps a valid base when concurrent requests fall back together', async () => {
    const urls: string[] = [];
    const http = async (request: HttpRequest): Promise<HttpResponse> => {
      urls.push(request.url);
      if (request.url.startsWith('https://')) {
        throw new Error('request failed: error sending request for url');
      }
      return { status: 200, body: request.url.includes('/merge_requests') ? '[]' : '{}' };
    };
    const remote = parseForgeRemote('git@gitlab-race.corp.dev:g/p.git');
    if (!remote) throw new Error('expected a parsed remote');
    const provider = gitlabForgeProvider(remote, http);
    await Promise.all([provider.listOpenPullRequests(), provider.defaultBranch()]);
    await provider.listOpenPullRequests();
    expect(urls.every((url) => !url.includes('undefined'))).toBe(true);
    expect(urls[urls.length - 1].startsWith('http://gitlab-race.corp.dev/api/v4/')).toBe(true);
  });
});

describe('authorAvatar', () => {
  it('github reads the avatar of the commit author', async () => {
    const { http, calls } = fakeHttp((request) =>
      request.url.endsWith('/commits/abc123')
        ? { status: 200, headers: {}, body: JSON.stringify({ author: { avatar_url: 'https://a/dara' } }) }
        : { status: 404, headers: {}, body: '{}' },
    );
    const provider = createForgeProvider(githubRemote(), http)!;
    expect(await provider.authorAvatar({ email: 'dara@example.com', sha: 'abc123' })).toBe('https://a/dara');
    expect(calls[0].url).toBe('https://api.github.com/repos/dark-magic-studios/gitmoire/commits/abc123');
    const { http: unknown } = fakeHttp(() => ({ status: 200, headers: {}, body: JSON.stringify({ author: null }) }));
    expect(await createForgeProvider(githubRemote(), unknown)!.authorAvatar({ email: 'x', sha: 'abc' })).toBeNull();
  });

  it('gitlab asks the avatar endpoint by email', async () => {
    const remote = parseForgeRemote('git@gitlab.avatars.test:group/subgroup/project.git')!;
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      headers: {},
      body: JSON.stringify({ avatar_url: 'https://gitlab.avatars.test/uploads/u.png' }),
    }));
    const provider = createForgeProvider(remote, http)!;
    expect(await provider.authorAvatar({ email: 'Dara@Example.com', sha: 'abc' })).toBe(
      'https://gitlab.avatars.test/uploads/u.png',
    );
    expect(calls[0].url).toBe('https://gitlab.avatars.test/api/v4/avatar?email=Dara%40Example.com&size=64');
  });

  it('bitbucket reads the commit author user avatar', async () => {
    const remote = parseForgeRemote('git@bitbucket.org:team/repo.git')!;
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      headers: {},
      body: JSON.stringify({ author: { user: { links: { avatar: { href: 'https://bb/av.png' } } } } }),
    }));
    const provider = createForgeProvider(remote, http)!;
    expect(await provider.authorAvatar({ email: 'x', sha: 'abc' })).toBe('https://bb/av.png');
    expect(calls[0].url).toBe('https://api.bitbucket.org/2.0/repositories/team/repo/commit/abc');
  });
});

describe('github pull request detail', () => {
  it('maps a pull request detail with body and review state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(
        samplePull({ body: 'Adds worktrees.\n\nMore.', requested_reviewers: [{ login: 'maly' }] }),
      ),
    }));
    const detail = await githubForgeProvider(githubRemote(), http).getPullRequest(12);
    expect(calls[0].url).toBe('https://api.github.com/repos/dark-magic-studios/gitmoire/pulls/12');
    expect(detail.pullRequest.number).toBe(12);
    expect(detail.body).toContain('Adds worktrees.');
    expect(detail.reviewState).toBe('pending');
  });

  it('reports no review state when there are no requested reviewers', async () => {
    const { http } = fakeHttp(() => ({ status: 200, body: JSON.stringify(samplePull()) }));
    const detail = await githubForgeProvider(githubRemote(), http).getPullRequest(12);
    expect(detail.reviewState).toBe('none');
  });

  it('maps commits to the headline and author', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        {
          sha: 'abc123',
          commit: {
            message: 'Add worktrees\n\nbody text',
            author: { name: 'Dara Kim', date: '2026-08-20T10:00:00Z' },
          },
          author: { login: 'dara', avatar_url: 'https://avatars.example/dara' },
        },
      ]),
    }));
    const commits = await githubForgeProvider(githubRemote(), http).listPullRequestCommits(12);
    expect(calls[0].url).toBe(
      'https://api.github.com/repos/dark-magic-studios/gitmoire/pulls/12/commits?per_page=100',
    );
    expect(commits[0]).toEqual({
      sha: 'abc123',
      message: 'Add worktrees',
      author: 'Dara Kim',
      authorAvatarUrl: 'https://avatars.example/dara',
      authoredAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000),
    });
  });

  it('aggregates check-runs against the head sha into an overall state', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.endsWith('/check-runs')) {
        return {
          status: 200,
          body: JSON.stringify({
            check_runs: [
              { name: 'build', status: 'completed', conclusion: 'success', details_url: 'https://ci/1' },
              { name: 'lint', status: 'in_progress', conclusion: null },
            ],
          }),
        };
      }
      return { status: 200, body: JSON.stringify(samplePull()) };
    });
    const checks = await githubForgeProvider(githubRemote(), http).listPullRequestChecks(12);
    expect(calls[0].url).toBe('https://api.github.com/repos/dark-magic-studios/gitmoire/pulls/12');
    expect(calls[1].url).toBe(
      'https://api.github.com/repos/dark-magic-studios/gitmoire/commits/abc123/check-runs',
    );
    expect(checks?.status).toBe('pending');
    expect(checks?.entries).toEqual([
      { name: 'build', state: 'passing', url: 'https://ci/1' },
      { name: 'lint', state: 'pending', url: null },
    ]);
  });

  it('returns null when the checks call fails or yields no runs', async () => {
    const failing = fakeHttp(() => ({ status: 500, body: 'boom' }));
    await expect(
      githubForgeProvider(githubRemote(), failing.http).listPullRequestChecks(12),
    ).resolves.toBeNull();

    const empty = fakeHttp((request) =>
      request.url.endsWith('/check-runs')
        ? { status: 200, body: JSON.stringify({ check_runs: [] }) }
        : { status: 200, body: JSON.stringify(samplePull()) },
    );
    await expect(
      githubForgeProvider(githubRemote(), empty.http).listPullRequestChecks(12),
    ).resolves.toBeNull();
  });
});

describe('gitlab pull request detail', () => {
  const gitlabRemote = () => {
    const remote = parseForgeRemote('git@gitlab.detail.test:group/subgroup/project.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const sampleMr = (overrides: Record<string, unknown> = {}) => ({
    iid: 7,
    title: 'Fix pipeline',
    web_url: 'https://gitlab.detail.test/group/subgroup/project/-/merge_requests/7',
    state: 'opened',
    description: 'Fixes the pipeline.',
    blocking_discussions_resolved: true,
    sha: 'abc999',
    author: { username: 'maly' },
    source_branch: 'fix/pipeline',
    target_branch: 'main',
    source_project_id: 42,
    target_project_id: 42,
    ...overrides,
  });

  it('maps a merge request detail with body and review state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(sampleMr({ blocking_discussions_resolved: false })),
    }));
    const detail = await gitlabForgeProvider(gitlabRemote(), http).getPullRequest(7);
    expect(calls[0].url).toBe(
      'https://gitlab.detail.test/api/v4/projects/group%2Fsubgroup%2Fproject/merge_requests/7',
    );
    expect(detail.pullRequest.number).toBe(7);
    expect(detail.body).toBe('Fixes the pipeline.');
    expect(detail.reviewState).toBe('changes_requested');
  });

  it('maps merge request commits', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        { id: 'abc999', title: 'Fix pipeline', author_name: 'Maly Sok', authored_date: '2026-08-20T10:00:00Z' },
      ]),
    }));
    const commits = await gitlabForgeProvider(gitlabRemote(), http).listPullRequestCommits(7);
    expect(calls[0].url).toBe(
      'https://gitlab.detail.test/api/v4/projects/group%2Fsubgroup%2Fproject/merge_requests/7/commits?per_page=100',
    );
    expect(commits[0]).toEqual({
      sha: 'abc999',
      message: 'Fix pipeline',
      author: 'Maly Sok',
      authorAvatarUrl: null,
      authoredAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000),
    });
  });

  it('aggregates pipelines into an overall state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        { id: 91, status: 'success', web_url: 'https://gitlab.detail.test/p/91' },
        { id: 92, status: 'failed', web_url: 'https://gitlab.detail.test/p/92' },
      ]),
    }));
    const checks = await gitlabForgeProvider(gitlabRemote(), http).listPullRequestChecks(7);
    expect(calls[0].url).toBe(
      'https://gitlab.detail.test/api/v4/projects/group%2Fsubgroup%2Fproject/merge_requests/7/pipelines',
    );
    expect(checks?.status).toBe('failing');
    expect(checks?.entries).toEqual([
      { name: 'Pipeline #91', state: 'passing', url: 'https://gitlab.detail.test/p/91' },
      { name: 'Pipeline #92', state: 'failing', url: 'https://gitlab.detail.test/p/92' },
    ]);
  });

  it('returns null when the pipelines call fails', async () => {
    const { http } = fakeHttp(() => ({ status: 404, body: JSON.stringify({ message: '404 Not Found' }) }));
    await expect(
      gitlabForgeProvider(gitlabRemote(), http).listPullRequestChecks(7),
    ).resolves.toBeNull();
  });
});

describe('bitbucket cloud pull request detail', () => {
  const bitbucketRemote = () => {
    const remote = parseForgeRemote('git@bitbucket.org:team/repo.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const samplePr = (overrides: Record<string, unknown> = {}) => ({
    id: 3,
    title: 'Update docs',
    state: 'OPEN',
    description: 'Docs refresh.',
    created_on: '2026-08-20T10:00:00Z',
    updated_on: '2026-08-21T11:30:00Z',
    author: { display_name: 'Sokha Chan', nickname: 'sokha', links: { avatar: { href: 'https://bb/a.png' } } },
    source: { branch: { name: 'docs/update' }, commit: { hash: 'ff00aa' }, repository: { full_name: 'team/repo' } },
    destination: { branch: { name: 'main' } },
    links: { html: { href: 'https://bitbucket.org/team/repo/pull-requests/3' } },
    ...overrides,
  });

  it('maps a pull request detail with body and review state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(
        samplePr({
          participants: [
            { role: 'REVIEWER', approved: true },
            { role: 'PARTICIPANT', approved: false },
          ],
        }),
      ),
    }));
    const detail = await bitbucketForgeProvider(bitbucketRemote(), http).getPullRequest(3);
    expect(calls[0].url).toBe('https://api.bitbucket.org/2.0/repositories/team/repo/pullrequests/3');
    expect(detail.pullRequest.number).toBe(3);
    expect(detail.body).toBe('Docs refresh.');
    expect(detail.reviewState).toBe('approved');
  });

  it('maps pull request commits from the values envelope', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        values: [
          {
            hash: 'ff00aa',
            message: 'Update docs\n\nmore',
            date: '2026-08-20T10:00:00Z',
            author: { raw: 'Sokha Chan <s@bb>', user: { display_name: 'Sokha Chan', links: { avatar: { href: 'https://bb/a.png' } } } },
          },
        ],
      }),
    }));
    const commits = await bitbucketForgeProvider(bitbucketRemote(), http).listPullRequestCommits(3);
    expect(calls[0].url).toBe(
      'https://api.bitbucket.org/2.0/repositories/team/repo/pullrequests/3/commits?pagelen=100',
    );
    expect(commits[0]).toEqual({
      sha: 'ff00aa',
      message: 'Update docs',
      author: 'Sokha Chan',
      authorAvatarUrl: 'https://bb/a.png',
      authoredAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000),
    });
  });

  it('reads commit statuses for the head sha and aggregates them', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/statuses')) {
        return {
          status: 200,
          body: JSON.stringify({
            values: [
              { key: 'ci', name: 'build', state: 'SUCCESSFUL', url: 'https://ci/1' },
              { key: 'lint', name: 'lint', state: 'FAILED', url: 'https://ci/2' },
            ],
          }),
        };
      }
      return { status: 200, body: JSON.stringify(samplePr()) };
    });
    const checks = await bitbucketForgeProvider(bitbucketRemote(), http).listPullRequestChecks(3);
    expect(calls[0].url).toBe('https://api.bitbucket.org/2.0/repositories/team/repo/pullrequests/3');
    expect(calls[1].url).toBe('https://api.bitbucket.org/2.0/repositories/team/repo/commit/ff00aa/statuses');
    expect(checks?.status).toBe('failing');
    expect(checks?.entries).toEqual([
      { name: 'build', state: 'passing', url: 'https://ci/1' },
      { name: 'lint', state: 'failing', url: 'https://ci/2' },
    ]);
  });

  it('returns null when the statuses call fails', async () => {
    const { http } = fakeHttp((request) =>
      request.url.includes('/statuses')
        ? { status: 500, body: JSON.stringify({ error: { message: 'boom' } }) }
        : { status: 200, body: JSON.stringify(samplePr()) },
    );
    await expect(
      bitbucketForgeProvider(bitbucketRemote(), http).listPullRequestChecks(3),
    ).resolves.toBeNull();
  });
});

describe('bitbucketServerForgeProvider', () => {
  const serverRemote = () => {
    const remote = parseForgeRemote('https://bitbucket.corp.dev/scm/PROJ/repo.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const samplePull = (overrides: Record<string, unknown> = {}) => ({
    id: 5,
    title: 'Ship adapter',
    description: 'Adds the Bitbucket Server adapter.',
    state: 'OPEN',
    open: true,
    draft: false,
    createdDate: Date.parse('2026-08-20T10:00:00Z'),
    updatedDate: Date.parse('2026-08-21T11:30:00Z'),
    author: { user: { name: 'dara', displayName: 'Dara Kim' } },
    fromRef: {
      id: 'refs/heads/feature/server',
      displayId: 'feature/server',
      latestCommit: 'abc123',
      repository: { slug: 'repo', project: { key: 'PROJ' } },
    },
    toRef: { id: 'refs/heads/main', displayId: 'main' },
    reviewers: [{ user: { name: 'maly' }, approved: true }],
    links: { self: [{ href: 'https://bitbucket.corp.dev/projects/PROJ/repos/repo/pull-requests/5' }] },
    ...overrides,
  });

  it('lists open pull requests under rest/api/1.0 with the project key', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ values: [samplePull()] }),
    }));
    const prs = await bitbucketServerForgeProvider(serverRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://bitbucket.corp.dev/rest/api/1.0/projects/PROJ/repos/repo/pull-requests?state=OPEN&order=NEWEST&limit=50',
    );
    expect(prs[0]).toMatchObject({
      number: 5,
      title: 'Ship adapter',
      author: 'Dara Kim',
      sourceBranch: 'feature/server',
      targetBranch: 'main',
      state: 'open',
      isFromFork: false,
      headSha: 'abc123',
    });
    expect(prs[0].createdAt).toBe(Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000));
  });

  it('flags cross-project pull requests as forks', async () => {
    const { http } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        values: [
          samplePull({
            fromRef: { displayId: 'feature/server', latestCommit: 'abc123', repository: { slug: 'repo', project: { key: 'OTHER' } } },
          }),
        ],
      }),
    }));
    const prs = await bitbucketServerForgeProvider(serverRemote(), http).listOpenPullRequests();
    expect(prs[0].isFromFork).toBe(true);
  });

  it('maps a pull request detail with body and review state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(
        samplePull({ reviewers: [{ user: { name: 'maly' }, approved: false }] }),
      ),
    }));
    const detail = await bitbucketServerForgeProvider(serverRemote(), http).getPullRequest(5);
    expect(calls[0].url).toBe(
      'https://bitbucket.corp.dev/rest/api/1.0/projects/PROJ/repos/repo/pull-requests/5',
    );
    expect(detail.pullRequest.number).toBe(5);
    expect(detail.body).toBe('Adds the Bitbucket Server adapter.');
    expect(detail.reviewState).toBe('pending');
  });

  it('maps pull request commits', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        values: [
          {
            id: 'abc123',
            displayId: 'abc123',
            message: 'Ship adapter\n\nbody',
            authorTimestamp: Date.parse('2026-08-20T10:00:00Z'),
            author: { name: 'dara', displayName: 'Dara Kim' },
          },
        ],
      }),
    }));
    const commits = await bitbucketServerForgeProvider(serverRemote(), http).listPullRequestCommits(5);
    expect(calls[0].url).toBe(
      'https://bitbucket.corp.dev/rest/api/1.0/projects/PROJ/repos/repo/pull-requests/5/commits?limit=100',
    );
    expect(commits[0]).toEqual({
      sha: 'abc123',
      message: 'Ship adapter',
      author: 'Dara Kim',
      authorAvatarUrl: null,
      authoredAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000),
    });
  });

  it('reads build-status for the head sha and aggregates it', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/build-status/')) {
        return {
          status: 200,
          body: JSON.stringify({
            values: [
              { key: 'ci', name: 'build', state: 'SUCCESSFUL', url: 'https://ci/1' },
              { key: 'lint', name: 'lint', state: 'INPROGRESS', url: 'https://ci/2' },
            ],
          }),
        };
      }
      return { status: 200, body: JSON.stringify(samplePull()) };
    });
    const checks = await bitbucketServerForgeProvider(serverRemote(), http).listPullRequestChecks(5);
    expect(calls[1].url).toBe('https://bitbucket.corp.dev/rest/build-status/1.0/commits/abc123');
    expect(checks?.status).toBe('pending');
    expect(checks?.entries).toEqual([
      { name: 'build', state: 'passing', url: 'https://ci/1' },
      { name: 'lint', state: 'pending', url: 'https://ci/2' },
    ]);
  });

  it('returns null when the build-status call fails', async () => {
    const { http } = fakeHttp((request) =>
      request.url.includes('/build-status/')
        ? { status: 404, body: JSON.stringify({ errors: [{ message: 'Commit not found' }] }) }
        : { status: 200, body: JSON.stringify(samplePull()) },
    );
    await expect(
      bitbucketServerForgeProvider(serverRemote(), http).listPullRequestChecks(5),
    ).resolves.toBeNull();
  });

  it('reads the default branch with a fallback', async () => {
    const withDisplay = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ id: 'refs/heads/develop', displayId: 'develop' }),
    }));
    await expect(
      bitbucketServerForgeProvider(serverRemote(), withDisplay.http).defaultBranch(),
    ).resolves.toBe('develop');

    const idOnly = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ id: 'refs/heads/main' }),
    }));
    await expect(
      bitbucketServerForgeProvider(serverRemote(), idOnly.http).defaultBranch(),
    ).resolves.toBe('main');
  });

  it('lists reviewers from repository permissions', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        values: [
          { user: { name: 'maly', displayName: 'Maly Sok', emailAddress: 'm@corp.dev' } },
          { user: { name: '' } },
        ],
      }),
    }));
    const users = await bitbucketServerForgeProvider(serverRemote(), http).listReviewerCandidates();
    expect(calls[0].url).toBe(
      'https://bitbucket.corp.dev/rest/api/1.0/projects/PROJ/repos/repo/permissions/users?limit=100',
    );
    expect(users).toEqual([
      { id: 'maly', username: 'maly', name: 'Maly Sok', avatarUrl: null },
    ]);
  });

  it('creates a pull request with ref ids and reviewers', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 201, body: JSON.stringify(samplePull()) }));
    await bitbucketServerForgeProvider(serverRemote(), http).createPullRequest({
      title: 'Ship adapter',
      body: 'Adds the adapter.',
      sourceBranch: 'feature/server',
      targetBranch: 'main',
      draft: true,
      reviewerIds: ['maly'],
    });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(
      'https://bitbucket.corp.dev/rest/api/1.0/projects/PROJ/repos/repo/pull-requests',
    );
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      title: 'Ship adapter',
      description: 'Adds the adapter.',
      fromRef: { id: 'refs/heads/feature/server' },
      toRef: { id: 'refs/heads/main' },
      draft: true,
      reviewers: [{ name: 'maly' }],
    });
  });

  it('tracks same-project branches and has no checkout for cross-project pull requests', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const provider = bitbucketServerForgeProvider(serverRemote(), http);
    const base = {
      number: 5,
      title: 't',
      author: 'a',
      authorAvatarUrl: null,
      sourceBranch: 'feature/server',
      targetBranch: 'main',
      url: '',
      state: 'open' as const,
      isDraft: false,
      headSha: '',
      createdAt: 0,
      updatedAt: 0,
    };
    expect(provider.checkoutSpec({ ...base, isFromFork: false })).toEqual({
      sourceRef: 'refs/heads/feature/server',
      localBranch: 'feature/server',
      track: true,
    });
    expect(provider.checkoutSpec({ ...base, isFromFork: true })).toBeNull();
  });
});

describe('azureForgeProvider', () => {
  const azureRemote = () => {
    const remote = parseForgeRemote('https://dev.azure.com/contoso/Portal/_git/portal');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const samplePull = (overrides: Record<string, unknown> = {}) => ({
    pullRequestId: 42,
    title: 'Ship the adapter',
    description: 'Adds Azure DevOps support.',
    status: 'active',
    isDraft: false,
    creationDate: '2026-08-20T10:00:00Z',
    createdBy: { displayName: 'Dara Kim', uniqueName: 'dara@contoso.com', imageUrl: 'https://a/dara' },
    sourceRefName: 'refs/heads/feature/azure',
    targetRefName: 'refs/heads/main',
    lastMergeSourceCommit: { commitId: 'abc123' },
    reviewers: [
      { vote: 10 },
      { vote: 10 },
    ],
    forkSource: null,
    ...overrides,
  });

  it('lists active pull requests under the project git repositories path', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ value: [samplePull()] }),
    }));
    const prs = await azureForgeProvider(azureRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal/pullrequests?searchCriteria.status=active&api-version=7.0',
    );
    expect(prs[0]).toMatchObject({
      number: 42,
      title: 'Ship the adapter',
      author: 'Dara Kim',
      sourceBranch: 'feature/azure',
      targetBranch: 'main',
      state: 'open',
      isDraft: false,
      isFromFork: false,
      headSha: 'abc123',
    });
    expect(prs[0].createdAt).toBe(Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000));
  });

  it('maps completed and abandoned statuses and fork sources', async () => {
    const completed = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ value: [samplePull({ status: 'completed' })] }),
    }));
    expect((await azureForgeProvider(azureRemote(), completed.http).listOpenPullRequests())[0].state).toBe(
      'merged',
    );

    const abandoned = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        value: [samplePull({ status: 'abandoned', forkSource: { repository: { name: 'portal' } } })],
      }),
    }));
    const pr = (await azureForgeProvider(azureRemote(), abandoned.http).listOpenPullRequests())[0];
    expect(pr.state).toBe('closed');
    expect(pr.isFromFork).toBe(true);
  });

  it('maps a pull request detail with body and review state', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(samplePull({ reviewers: [{ vote: -10 }, { vote: 10 }] })),
    }));
    const detail = await azureForgeProvider(azureRemote(), http).getPullRequest(42);
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal/pullrequests/42?api-version=7.0',
    );
    expect(detail.pullRequest.number).toBe(42);
    expect(detail.body).toBe('Adds Azure DevOps support.');
    expect(detail.reviewState).toBe('changes_requested');
  });

  it('reports approved and no-reviewer states', async () => {
    const approved = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(samplePull({ reviewers: [{ vote: 10 }] })),
    }));
    await expect(azureForgeProvider(azureRemote(), approved.http).getPullRequest(42)).resolves.toMatchObject({
      reviewState: 'approved',
    });

    const none = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify(samplePull({ reviewers: [] })),
    }));
    await expect(azureForgeProvider(azureRemote(), none.http).getPullRequest(42)).resolves.toMatchObject({
      reviewState: 'none',
    });
  });

  it('maps pull request commits', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        value: [
          {
            commitId: 'abc123',
            comment: 'Ship it\n\nbody',
            author: { name: 'Dara Kim', date: '2026-08-20T10:00:00Z' },
          },
        ],
      }),
    }));
    const commits = await azureForgeProvider(azureRemote(), http).listPullRequestCommits(42);
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal/pullrequests/42/commits?api-version=7.0',
    );
    expect(commits[0]).toEqual({
      sha: 'abc123',
      message: 'Ship it',
      author: 'Dara Kim',
      authorAvatarUrl: null,
      authoredAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000),
    });
  });

  it('reads pull request statuses and aggregates them', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        value: [
          {
            state: 'succeeded',
            context: { name: 'build', genre: 'continuous-integration' },
            targetUrl: 'https://ci/1',
          },
          { state: 'failed', context: { name: 'lint' }, targetUrl: 'https://ci/2' },
        ],
      }),
    }));
    const checks = await azureForgeProvider(azureRemote(), http).listPullRequestChecks(42);
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal/pullrequests/42/statuses?api-version=7.1-preview.1',
    );
    expect(checks?.status).toBe('failing');
    expect(checks?.entries).toEqual([
      { name: 'build', state: 'passing', url: 'https://ci/1' },
      { name: 'lint', state: 'failing', url: 'https://ci/2' },
    ]);
  });

  it('returns null when the statuses call fails or is empty', async () => {
    const failing = fakeHttp(() => ({ status: 404, body: JSON.stringify({ message: 'Not found' }) }));
    await expect(
      azureForgeProvider(azureRemote(), failing.http).listPullRequestChecks(42),
    ).resolves.toBeNull();

    const empty = fakeHttp(() => ({ status: 200, body: JSON.stringify({ value: [] }) }));
    await expect(
      azureForgeProvider(azureRemote(), empty.http).listPullRequestChecks(42),
    ).resolves.toBeNull();
  });

  it('reads the default branch from the repository', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ defaultBranch: 'refs/heads/main' }),
    }));
    await expect(azureForgeProvider(azureRemote(), http).defaultBranch()).resolves.toBe('main');
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal?api-version=7.0',
    );
  });

  it('creates a pull request with ref names and reviewers', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 201, body: JSON.stringify(samplePull()) }));
    await azureForgeProvider(azureRemote(), http).createPullRequest({
      title: 'Ship the adapter',
      body: 'Adds Azure DevOps support.',
      sourceBranch: 'feature/azure',
      targetBranch: 'main',
      draft: true,
      reviewerIds: ['user-1'],
    });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(
      'https://dev.azure.com/contoso/Portal/_apis/git/repositories/portal/pullrequests?api-version=7.0',
    );
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      sourceRefName: 'refs/heads/feature/azure',
      targetRefName: 'refs/heads/main',
      title: 'Ship the adapter',
      description: 'Adds Azure DevOps support.',
      isDraft: true,
      reviewers: [{ id: 'user-1' }],
    });
  });

  it('surfaces azure error messages with the status', async () => {
    const { http } = fakeHttp(() => ({
      status: 400,
      body: JSON.stringify({ message: 'TF401179: The target branch was not found.' }),
    }));
    await expect(azureForgeProvider(azureRemote(), http).listOpenPullRequests()).rejects.toMatchObject({
      name: 'ForgeError',
      status: 400,
      message: expect.stringContaining('The target branch was not found'),
    } satisfies Partial<ForgeError> & { message: unknown });
  });

  it('checks out same-repo branches and fork pull requests via refs/pull', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const provider = azureForgeProvider(azureRemote(), http);
    const base = {
      number: 42,
      title: 't',
      author: 'a',
      authorAvatarUrl: null,
      sourceBranch: 'feature/azure',
      targetBranch: 'main',
      url: '',
      state: 'open' as const,
      isDraft: false,
      headSha: '',
      createdAt: 0,
      updatedAt: 0,
    };
    expect(provider.checkoutSpec({ ...base, isFromFork: false })).toEqual({
      sourceRef: 'refs/heads/feature/azure',
      localBranch: 'feature/azure',
      track: true,
    });
    expect(provider.checkoutSpec({ ...base, isFromFork: true })).toEqual({
      sourceRef: 'refs/pull/42/merge',
      localBranch: 'pr/42',
      track: false,
    });
  });
});


describe('read-only issues', () => {
  const remoteOf = (url: string) => {
    const remote = parseForgeRemote(url);
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  it('lists github issues and drops pull requests from the issues endpoint', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        {
          number: 4,
          title: 'Crash on open',
          html_url: 'https://github.com/dark-magic-studios/gitmoire/issues/4',
          state: 'open',
          comments: 2,
          created_at: '2026-08-20T10:00:00Z',
          updated_at: '2026-08-21T11:30:00Z',
          user: { login: 'dara', avatar_url: 'https://avatars.example/dara' },
          labels: [{ name: 'bug' }, 'p1'],
        },
        { number: 5, title: 'A pull request', pull_request: {}, user: { login: 'maly' } },
      ]),
    }));
    const issues = await githubForgeProvider(githubRemote(), http).listOpenIssues();
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toContain('/repos/dark-magic-studios/gitmoire/issues?state=open');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      number: 4,
      title: 'Crash on open',
      author: 'dara',
      state: 'open',
      labels: ['bug', 'p1'],
      commentCount: 2,
    });
  });

  it('reads a github issue body', async () => {
    const { http } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({ number: 4, title: 'Crash', state: 'closed', body: 'Steps to repro', user: { login: 'dara' } }),
    }));
    const detail = await githubForgeProvider(githubRemote(), http).getIssue(4);
    expect(detail.body).toBe('Steps to repro');
    expect(detail.issue.state).toBe('closed');
  });

  it('lists gitlab issues through the project path', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        {
          iid: 8,
          title: 'Slow graph',
          web_url: 'https://gitlab.com/team/repo/-/issues/8',
          state: 'opened',
          user_notes_count: 3,
          author: { username: 'sokha' },
          labels: ['perf'],
        },
      ]),
    }));
    const issues = await gitlabForgeProvider(remoteOf('git@gitlab.com:team/repo.git'), http).listOpenIssues();
    expect(calls[0].url).toContain('/projects/team%2Frepo/issues?state=opened');
    expect(issues[0]).toMatchObject({ number: 8, author: 'sokha', labels: ['perf'], commentCount: 3, state: 'open' });
  });

  it('lists bitbucket cloud issues from the values envelope', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        values: [
          {
            id: 2,
            title: 'Typo',
            state: 'new',
            content: { raw: 'fix it' },
            reporter: { nickname: 'maly' },
            links: { html: { href: 'https://bitbucket.org/team/repo/issues/2' } },
          },
        ],
      }),
    }));
    const issues = await bitbucketForgeProvider(remoteOf('git@bitbucket.org:team/repo.git'), http).listOpenIssues();
    expect(calls[0].url).toContain('/repositories/team/repo/issues?q=');
    expect(issues[0]).toMatchObject({ number: 2, author: 'maly', state: 'open' });
  });

  it('surfaces a disabled tracker as a forge error', async () => {
    const { http } = fakeHttp(() => ({ status: 404, body: '{"error":{"message":"No issue tracker"}}' }));
    await expect(
      bitbucketForgeProvider(remoteOf('git@bitbucket.org:team/repo.git'), http).listOpenIssues(),
    ).rejects.toBeInstanceOf(ForgeError);
  });

  it('flags issue support per adapter', () => {
    const { http } = fakeHttp(() => ({ status: 200, body: '[]' }));
    expect(githubForgeProvider(githubRemote(), http).supportsIssues).toBe(true);
    const server = bitbucketServerForgeProvider(remoteOf('https://bitbucket.corp.example/scm/proj/repo.git'), http);
    expect(server.supportsIssues).toBe(false);
    return expect(server.listOpenIssues()).rejects.toBeInstanceOf(ForgeError);
  });

  it('maps github assignees and reads the viewer', async () => {
    const { http } = fakeHttp((request) => {
      if (request.url.endsWith('/user')) {
        return { status: 200, body: JSON.stringify({ login: 'dara', name: 'Dara', avatar_url: null }) };
      }
      return {
        status: 200,
        body: JSON.stringify([
          {
            number: 7,
            title: 'Assigned bug',
            state: 'open',
            user: { login: 'maly' },
            assignees: [{ login: 'dara' }, { login: 'sokha' }],
            labels: [],
          },
        ]),
      };
    });
    const provider = githubForgeProvider(githubRemote(), http);
    const issues = await provider.listOpenIssues();
    expect(issues[0].assignees).toEqual(['dara', 'sokha']);
    expect(await provider.currentUser()).toMatchObject({ username: 'dara' });
  });

  it('maps gitlab assignees', async () => {
    const { http } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        {
          iid: 9,
          title: 'Assigned task',
          state: 'opened',
          author: { username: 'maly' },
          assignees: [{ username: 'dara' }],
          labels: [],
        },
      ]),
    }));
    const issues = await gitlabForgeProvider(remoteOf('git@gitlab.com:team/repo.git'), http).listOpenIssues();
    expect(issues[0].assignees).toEqual(['dara']);
  });

  it('builds a forge agent prompt and branch name', () => {
    const issue: IssueInfo = {
      number: 31,
      title: 'Graph lanes overlap after a large octopus merge',
      author: 'dara',
      authorAvatarUrl: null,
      url: 'https://github.com/demo/gitmoire/issues/31',
      state: 'open',
      labels: ['bug'],
      assignees: ['demo-user'],
      commentCount: 0,
      createdAt: 0,
      updatedAt: 0,
    };
    expect(suggestForgeBranchName(issue)).toBe('issue-31/graph-lanes-overlap-after-a-large-octopus-merge');
    const prompt = forgeIssuePrompt(issue, 'Lane assignment collides.');
    expect(prompt).toContain('Work on issue #31: Graph lanes overlap');
    expect(prompt).toContain('Assignees: demo-user');
    expect(prompt).toContain('Lane assignment collides.');
    expect(prompt).toContain('Issue: https://github.com/demo/gitmoire/issues/31');
    expect(prompt).not.toContain('\n\n\n');
  });
});

const codebergCombinedStatus = {
  state: 'pending',
  sha: '0b034a7f14b03106b00a9f1203300e3213cc9b8a',
  total_count: 3,
  statuses: [
    {
      id: 1,
      status: 'skipped',
      target_url: '/forgejo/forgejo/actions/runs/229460/jobs/0',
      description: 'Has been skipped',
      context: '/ build (push)',
      created_at: '2026-12-22T18:22:24+01:00',
      updated_at: '2026-12-22T18:22:24+01:00',
    },
    {
      id: 2,
      status: 'success',
      target_url: '/forgejo/forgejo/actions/runs/229460/jobs/1',
      description: 'OK',
      context: '/ e2e (push)',
      created_at: '2026-12-22T18:22:24+01:00',
      updated_at: '2026-12-22T18:22:24+01:00',
    },
    {
      id: 3,
      status: 'failure',
      description: 'Failed',
      context: '/ lint (push)',
      created_at: '2026-12-22T18:22:24+01:00',
      updated_at: '2026-12-22T18:22:24+01:00',
    },
  ],
};

const codebergPullDiffSnippet = `diff --git a/models/fixtures/repository.yml b/models/fixtures/repository.yml
index 8838c47898..d332494f6d 100644
--- a/models/fixtures/repository.yml
+++ b/models/fixtures/repository.yml
@@ -6,7 +6,6 @@
   lower_name: repo1
   name: repo1
   default_branch: master
-  num_watches: 4
   num_stars: 0
diff --git a/README.md b/README.md
deleted file mode 100644
index 1234567..0000000
--- a/README.md
+++ /dev/null
@@ -1,2 +0,0 @@
-# gone
diff --git a/assets/logo.png b/assets/logo.png
index 1111111..2222222 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/empty.txt b/empty.txt
new file mode 100644
index 0000000..e69de29
diff --git a/renamed.txt b/renamed.txt
similarity index 100%
rename from old-name.txt
rename to renamed.txt
`;

describe('giteaForgeProvider', () => {
  const giteaRemote = () => {
    const remote = parseForgeRemote('https://codeberg.org/acme/app.git');
    if (!remote) throw new Error('expected a parsed remote');
    return remote;
  };

  const samplePull = (overrides: Record<string, unknown> = {}) => ({
    number: 7,
    title: 'Add Gitea adapter',
    html_url: 'https://codeberg.org/acme/app/pulls/7',
    state: 'open',
    merged: false,
    merged_at: null,
    created_at: '2026-08-20T10:00:00Z',
    updated_at: '2026-08-21T11:30:00Z',
    body: 'Adapter body',
    user: { login: 'dara', avatar_url: 'https://avatars.example/dara' },
    head: { ref: 'feature/gitea', sha: 'abc123', repo: { full_name: 'acme/app' } },
    base: { ref: 'main', sha: 'def456' },
    ...overrides,
  });

  it('uses /api/v1 on the remote host', () => {
    expect(giteaApiBase('https', 'codeberg.org')).toBe('https://codeberg.org/api/v1');
  });

  it('lists open pull requests with pagination params', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([samplePull(), samplePull({ number: 6, title: 'WIP: parking lot' })]),
    }));
    const prs = await giteaForgeProvider(giteaRemote(), http).listOpenPullRequests();
    expect(calls[0].url).toBe(
      'https://codeberg.org/api/v1/repos/acme/app/pulls?state=open&sort=recentupdate&page=1&limit=50',
    );
    expect(prs[0]).toMatchObject({
      number: 7,
      author: 'dara',
      authorAvatarUrl: 'https://avatars.example/dara',
      sourceBranch: 'feature/gitea',
      targetBranch: 'main',
      isDraft: false,
      isFromFork: false,
      headSha: 'abc123',
    });
    expect(prs[1].isDraft).toBe(true);
  });

  it('fetches a second page while the first page is full', async () => {
    const fullPage = Array.from({ length: 50 }, (_, index) =>
      samplePull({ number: index + 1 }),
    );
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('page=1')) {
        return { status: 200, body: JSON.stringify(fullPage) };
      }
      return { status: 200, body: JSON.stringify([samplePull({ number: 99 })]) };
    });
    const prs = await giteaForgeProvider(giteaRemote(), http).listOpenPullRequests();
    expect(calls.some((call) => call.url.includes('page=2'))).toBe(true);
    expect(prs).toHaveLength(51);
  });

  it('keeps paging when the server caps below the requested limit', async () => {
    const cappedPage = Array.from({ length: 30 }, (_, index) =>
      samplePull({ number: index + 1 }),
    );
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('page=1')) {
        return { status: 200, body: JSON.stringify(cappedPage) };
      }
      return { status: 200, body: JSON.stringify([samplePull({ number: 31 })]) };
    });
    const prs = await giteaForgeProvider(giteaRemote(), http).listOpenPullRequests();
    expect(calls.some((call) => call.url.includes('page=2'))).toBe(true);
    expect(prs).toHaveLength(31);
  });

  it('prefixes draft pull request titles and requests reviewers after create', async () => {
    const { http, calls } = fakeHttp((request) => ({
      status: 200,
      body: JSON.stringify(
        request.method === 'POST' && request.url.includes('/pulls/7/requested_reviewers')
          ? {}
          : samplePull({ number: 7, title: 'WIP: Draft feature' }),
      ),
    }));
    await giteaForgeProvider(giteaRemote(), http).createPullRequest({
      title: 'Draft feature',
      body: 'Body',
      sourceBranch: 'feature/gitea',
      targetBranch: 'main',
      draft: true,
      reviewerIds: ['maly'],
    });
    const createCall = calls.find((call) => call.method === 'POST' && call.url.endsWith('/pulls'));
    const payload = JSON.parse(createCall?.body ?? '{}') as Record<string, unknown>;
    expect(payload).toEqual({
      title: 'WIP: Draft feature',
      head: 'feature/gitea',
      base: 'main',
      body: 'Body',
    });
    const reviewersCall = calls.find((call) => call.url.includes('/requested_reviewers'));
    expect(reviewersCall?.body).toBe(JSON.stringify({ reviewers: ['maly'] }));
  });

  it('resolves author avatars from git commit objects', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify({
        author: { avatar_url: 'https://codeberg.org/avatars/561ee781e72bbbfd2865db7b4ba4fbf' },
      }),
    }));
    const url = await giteaForgeProvider(giteaRemote(), http).authorAvatar({
      email: 'd@example.com',
      sha: '0b034a7f14b03106b00a9f1203300e3213cc9b8a',
    });
    expect(calls[0].url).toBe(
      'https://codeberg.org/api/v1/repos/acme/app/git/commits/0b034a7f14b03106b00a9f1203300e3213cc9b8a',
    );
    expect(url).toContain('codeberg.org/avatars/');
  });

  it('maps combined commit status entries by status field', async () => {
    const entries = giteaCheckEntriesFromCombined(codebergCombinedStatus);
    expect(entries).toEqual([
      expect.objectContaining({ name: '/ build (push)', state: 'passing' }),
      expect.objectContaining({ name: '/ e2e (push)', state: 'passing' }),
      expect.objectContaining({ name: '/ lint (push)', state: 'failing' }),
    ]);
    expect(mapGiteaCommitCheckStatus('pending')).toBe('pending');
    expect(mapGiteaCommitCheckStatus('warning')).toBe('passing');
  });

  it('loads pull request diffs from the text .diff endpoint', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.endsWith('.diff')) {
        return { status: 200, body: codebergPullDiffSnippet };
      }
      return { status: 200, body: JSON.stringify(samplePull()) };
    });
    const diff = await giteaForgeProvider(giteaRemote(), http).pullRequestDiff(7);
    expect(calls.some((call) => call.url.endsWith('/pulls/7.diff'))).toBe(true);
    const yaml = diff.files.find((file) => file.path.includes('repository.yml'));
    expect(yaml?.binary).toBe(false);
    expect(yaml?.patch).toContain('-  num_watches');
    const deleted = diff.files.find((file) => file.path === 'README.md');
    expect(deleted?.patch).toContain('-# gone');
    const logo = diff.files.find((file) => file.path === 'assets/logo.png');
    expect(logo?.binary).toBe(true);
  });

  it('lists reviewer candidates from the reviewers endpoint with login ids', async () => {
    const { http, calls } = fakeHttp(() => ({
      status: 200,
      body: JSON.stringify([
        { id: 42, login: 'maly', full_name: 'Maly', avatar_url: 'https://avatars.example/maly' },
      ]),
    }));
    const users = await giteaForgeProvider(giteaRemote(), http).listReviewerCandidates();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/reviewers$/);
    expect(users[0]).toMatchObject({ id: 'maly', username: 'maly', name: 'Maly' });
  });

  it('posts inline review comments with gitea position fields', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 200, body: '{}' }));
    const result = await giteaForgeProvider(giteaRemote(), http).submitReview({
      number: 7,
      headSha: 'abc123',
      body: 'Summary',
      comments: [{ path: 'src/a.ts', startLine: 4, endLine: 9, side: 'new', body: 'Fix me' }],
    });
    expect(calls).toHaveLength(1);
    const payload = JSON.parse(calls[0].body ?? '{}') as {
      comments?: Array<Record<string, unknown>>;
    };
    expect(payload.comments?.[0]).toEqual({
      path: 'src/a.ts',
      new_position: 9,
      body: 'Lines 4-9: Fix me',
    });
    expect(payload.comments?.[0]).not.toHaveProperty('new_start_position');
    expect(result.inline).toBe(1);
  });

  it('computes overall check status from every paginated status page', async () => {
    const pageOne = {
      state: 'success',
      total_count: 2,
      statuses: [
        { context: 'ci/fast', status: 'success' },
        { context: 'ci/lint', status: 'success' },
      ],
    };
    const pageTwo = {
      state: 'success',
      total_count: 1,
      statuses: [{ context: 'ci/e2e', status: 'failure' }],
    };
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/commits/abc123/status')) {
        if (request.url.includes('page=1')) {
          return { status: 200, body: JSON.stringify(pageOne) };
        }
        if (request.url.includes('page=2')) {
          return { status: 200, body: JSON.stringify(pageTwo) };
        }
        return { status: 200, body: JSON.stringify({ state: 'success', statuses: [] }) };
      }
      return { status: 200, body: JSON.stringify(samplePull()) };
    });
    const checks = await giteaForgeProvider(giteaRemote(), http).listPullRequestChecks(7);
    expect(calls.filter((call) => call.url.includes('/commits/abc123/status')).length).toBeGreaterThan(
      1,
    );
    expect(checks?.status).toBe('failing');
    expect(checks?.entries.some((entry) => entry.name === 'ci/e2e' && entry.state === 'failing')).toBe(
      true,
    );
  });

  it('reads combined status for pull request checks', async () => {
    const { http, calls } = fakeHttp((request) => {
      if (request.url.includes('/commits/abc123/status')) {
        return { status: 200, body: JSON.stringify(codebergCombinedStatus) };
      }
      return { status: 200, body: JSON.stringify(samplePull()) };
    });
    const checks = await giteaForgeProvider(giteaRemote(), http).listPullRequestChecks(7);
    expect(calls.some((call) => call.url.includes('/commits/abc123/status'))).toBe(true);
    expect(checks?.entries.find((entry) => entry.name === '/ build (push)')?.state).toBe('passing');
  });

  it('never downgrades remote hosts from https to http', () => {
    expect(giteaProbeSchemes('codeberg.org', 'https')).toEqual(['https']);
    expect(giteaProbeSchemes('git.corp:8443', 'https')).toEqual(['https']);
    expect(giteaProbeSchemes('localhost', 'https')).toEqual(['https', 'http']);
    expect(giteaProbeSchemes('git.corp', 'http')).toEqual(['http']);
  });

  it('derives draft state from wip titles', () => {
    expect(giteaDraftTitle('Feature', true)).toBe('WIP: Feature');
    expect(giteaDraftTitle('WIP: Feature', true)).toBe('WIP: Feature');
    expect(giteaPullIsDraft({ title: 'WIP: parking' })).toBe(true);
  });

  it('parses unified pull diff segments for review files', () => {
    const files = giteaReviewFilesFromPullDiff(codebergPullDiffSnippet);
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(files.find((file) => file.path === 'empty.txt')).toMatchObject({
      patch: '',
      binary: false,
    });
    expect(files.find((file) => file.path === 'renamed.txt')).toMatchObject({
      oldPath: 'old-name.txt',
      patch: '',
      binary: false,
    });
  });

  it('giteaAccumulatePages stops relative to the first page length', async () => {
    const sizes = await giteaAccumulatePages(async (page) => {
      if (page === 1) return [1, 2, 3];
      if (page === 2) return [4];
      return [5, 6, 7];
    });
    expect(sizes).toEqual([1, 2, 3, 4]);
  });

  it('prefixes multi-line review bodies without invalid api fields', () => {
    expect(giteaReviewCommentBody({ body: 'Fix', startLine: 4, endLine: 9 })).toBe('Lines 4-9: Fix');
  });
});
