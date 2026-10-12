import { githubApiBase } from '@darkmagicstudios/core';
import { ipc, type HostingAccount } from '@/core/ipc';

export interface GithubUserRepo {
  fullName: string;
  cloneUrl: string;
  description: string | null;
  private: boolean;
  updatedAt: string | null;
}

interface GithubRepoJson {
  full_name?: string;
  clone_url?: string;
  description?: string | null;
  private?: boolean;
  updated_at?: string | null;
}

export function parseGithubUserRepos(body: string): GithubUserRepo[] {
  const rows = JSON.parse(body) as GithubRepoJson[];
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row.full_name && row.clone_url)
    .map((row) => ({
      fullName: row.full_name!,
      cloneUrl: row.clone_url!,
      description: row.description ?? null,
      private: row.private === true,
      updatedAt: row.updated_at ?? null,
    }));
}

const GITHUB_HOST = 'github.com';
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

export function githubAccounts(accounts: HostingAccount[]): HostingAccount[] {
  return accounts.filter((a) => a.host === GITHUB_HOST && a.provider === 'github');
}

export async function fetchGithubUserRepos(account: HostingAccount): Promise<GithubUserRepo[]> {
  const apiBase = githubApiBase(account.host);
  const collected: GithubUserRepo[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url =
      `${apiBase}/user/repos?` +
      `affiliation=owner,collaborator,organization_member&` +
      `sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=${page}`;
    const res = await ipc.forgeRequest(null, account.host, { url, method: 'GET', headers: {} });
    if (res.status !== 200) {
      throw new Error(`GitHub returned ${res.status} while listing repositories`);
    }
    const pageRepos = parseGithubUserRepos(res.body);
    collected.push(...pageRepos);
    if (pageRepos.length < PAGE_SIZE) break;
  }
  return collected;
}

export async function connectGithubWithToken(token: string): Promise<HostingAccount[]> {
  const res = await ipc.httpRequest({
    url: 'https://api.github.com/user',
    method: 'GET',
    headers: {
      authorization: `Bearer ${token.trim()}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'gitmoire',
    },
  });
  if (res.status !== 200) throw new Error(`GitHub rejected the token (${res.status})`);
  const login = (JSON.parse(res.body) as { login: string }).login;
  return ipc.accountAdd(GITHUB_HOST, login, 'github', token.trim(), true, null);
}
