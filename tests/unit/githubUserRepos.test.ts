import { describe, expect, it } from 'vitest';
import { parseGithubUserRepos } from '../../src/features/repository/githubUserRepos';

describe('parseGithubUserRepos', () => {
  it('maps GitHub API rows to clone entries', () => {
    const body = JSON.stringify([
      {
        full_name: 'acme/widget',
        clone_url: 'https://github.com/acme/widget.git',
        description: 'Widgets',
        private: false,
        updated_at: '2026-01-01T00:00:00Z',
      },
      { clone_url: 'https://github.com/incomplete.git' },
    ]);
    expect(parseGithubUserRepos(body)).toEqual([
      {
        fullName: 'acme/widget',
        cloneUrl: 'https://github.com/acme/widget.git',
        description: 'Widgets',
        private: false,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
  });
});
