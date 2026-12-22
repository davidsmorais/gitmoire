import { describe, expect, it } from 'vitest';
import { forgeCommitUrl, forgeFileUrl, forgeLabel, parseForgeRemote } from '@darkmagicstudios/core';

const remote = (url: string) => {
  const parsed = parseForgeRemote(url);
  if (!parsed) throw new Error(`unparsed ${url}`);
  return parsed;
};

const oid = 'abc1234def';

describe('forgeCommitUrl', () => {
  it('builds GitHub commit links from ssh remotes', () => {
    expect(forgeCommitUrl(remote('git@github.com:acme/app.git'), oid)).toBe('https://github.com/acme/app/commit/abc1234def');
  });

  it('builds GitLab commit links for nested groups', () => {
    expect(forgeCommitUrl(remote('https://gitlab.com/acme/web/app.git'), oid)).toBe(
      'https://gitlab.com/acme/web/app/-/commit/abc1234def',
    );
  });

  it('builds Bitbucket Cloud and Server commit links', () => {
    expect(forgeCommitUrl(remote('git@bitbucket.org:acme/app.git'), oid)).toBe(
      'https://bitbucket.org/acme/app/commits/abc1234def',
    );
    expect(forgeCommitUrl(remote('https://bitbucket.acme.io/scm/proj/app.git'), oid)).toBe(
      'https://bitbucket.acme.io/projects/PROJ/repos/app/commits/abc1234def',
    );
  });

  it('builds Azure DevOps commit links', () => {
    expect(forgeCommitUrl(remote('https://dev.azure.com/org/proj/_git/app'), oid)).toBe(
      'https://dev.azure.com/org/proj/_git/app/commit/abc1234def',
    );
  });

  it('refuses an empty oid', () => {
    expect(forgeCommitUrl(remote('git@github.com:acme/app.git'), '')).toBeNull();
  });
});

describe('forgeFileUrl', () => {
  it('anchors GitHub single lines and ranges', () => {
    const r = remote('git@github.com:acme/app.git');
    expect(forgeFileUrl(r, oid, 'src/a b.ts', { start: 4 })).toBe('https://github.com/acme/app/blob/abc1234def/src/a%20b.ts#L4');
    expect(forgeFileUrl(r, oid, 'src/a.ts', { start: 4, end: 9 })).toBe('https://github.com/acme/app/blob/abc1234def/src/a.ts#L4-L9');
    expect(forgeFileUrl(r, oid, 'src/a.ts')).toBe('https://github.com/acme/app/blob/abc1234def/src/a.ts');
  });

  it('anchors GitLab and Bitbucket ranges in their own formats', () => {
    expect(forgeFileUrl(remote('https://gitlab.com/acme/app'), oid, 'a.ts', { start: 2, end: 3 })).toBe(
      'https://gitlab.com/acme/app/-/blob/abc1234def/a.ts#L2-3',
    );
    expect(forgeFileUrl(remote('git@bitbucket.org:acme/app.git'), oid, 'a.ts', { start: 2, end: 3 })).toBe(
      'https://bitbucket.org/acme/app/src/abc1234def/a.ts#lines-2:3',
    );
    expect(forgeFileUrl(remote('https://bitbucket.acme.io/scm/proj/app.git'), oid, 'a.ts', { start: 2, end: 3 })).toBe(
      'https://bitbucket.acme.io/projects/PROJ/repos/app/browse/a.ts?at=abc1234def#2-3',
    );
  });

  it('uses query params on Azure DevOps', () => {
    const url = new URL(forgeFileUrl(remote('https://dev.azure.com/org/proj/_git/app'), oid, 'src/a.ts', { start: 5, end: 6 }) ?? '');
    expect(url.searchParams.get('path')).toBe('/src/a.ts');
    expect(url.searchParams.get('version')).toBe('GCabc1234def');
    expect(url.searchParams.get('line')).toBe('5');
    expect(url.searchParams.get('lineEnd')).toBe('7');
  });

  it('ignores an inverted or invalid range', () => {
    const r = remote('git@github.com:acme/app.git');
    expect(forgeFileUrl(r, oid, 'a.ts', { start: 8, end: 3 })).toBe('https://github.com/acme/app/blob/abc1234def/a.ts#L8');
    expect(forgeFileUrl(r, oid, 'a.ts', { start: 0 })).toBe('https://github.com/acme/app/blob/abc1234def/a.ts');
  });

  it('labels forge kinds', () => {
    expect(forgeLabel('bitbucket-server')).toBe('Bitbucket');
    expect(forgeLabel('azure')).toBe('Azure DevOps');
    expect(forgeLabel('gitea')).toBe('Gitea');
  });

  it('builds Gitea commit and file links', () => {
    const r = remote('https://codeberg.org/acme/app.git');
    expect(forgeCommitUrl(r, oid)).toBe('https://codeberg.org/acme/app/commit/abc1234def');
    expect(forgeFileUrl(r, oid, 'src/a.ts', { start: 2, end: 3 })).toBe(
      'https://codeberg.org/acme/app/src/commit/abc1234def/src/a.ts#L2-L3',
    );
  });
});
