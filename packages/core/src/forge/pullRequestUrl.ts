import { giteaAccountProvider, gitlabAccountProvider, parseRemote } from './remote';

export function pullRequestUrl(
  remoteUrl: string,
  branch: string,
  accountProvider?: string | null,
): string | null {
  if (!branch) return null;
  const remote = parseRemote(remoteUrl);
  if (!remote) return null;
  const hostname = remote.host.split(':')[0];
  const base = `${remote.scheme}://${remote.host}/${remote.path}`;
  const encoded = encodeURIComponent(branch);
  if (hostname === 'dev.azure.com' || hostname.endsWith('.visualstudio.com')) {
    return `${base}/pullrequestcreate?sourceRef=${encoded}`;
  }
  if (hostname === 'bitbucket.org') {
    return `${base}/pull-requests/new?source=${encoded}`;
  }
  if (hostname.includes('bitbucket')) {
    const segments = remote.path.split('/');
    if (segments[0] === 'scm' && segments.length >= 3) {
      const project = segments[1].toUpperCase();
      const repo = segments.slice(2).join('/');
      const source = encodeURIComponent(`refs/heads/${branch}`);
      return `${remote.scheme}://${remote.host}/projects/${project}/repos/${repo}/pull-requests?create&sourceBranch=${source}`;
    }
    return null;
  }
  if (hostname.includes('gitlab')) {
    return `${base}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encoded}`;
  }
  if (hostname.includes('github')) {
    return `${base}/compare/${encoded}?expand=1`;
  }
  if (hostname === 'codeberg.org' || hostname.includes('gitea') || hostname.includes('forgejo')) {
    return `${base}/compare/${encoded}?expand=1`;
  }
  if (giteaAccountProvider(accountProvider)) {
    const segments = remote.path.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    return `${base}/compare/${encoded}?expand=1`;
  }
  if (gitlabAccountProvider(accountProvider)) {
    const segments = remote.path.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    return `${base}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encoded}`;
  }
  return null;
}
