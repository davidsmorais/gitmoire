import { giteaProbeSchemes } from './providers/gitea';

export type GiteaTokenHttpRequest = (url: string) => Promise<{ status: number; body: string }>;

export type GiteaTokenValidateResult = { login: string } | 'unreachable';

export async function validateGiteaToken(
  host: string,
  request: GiteaTokenHttpRequest,
  preferredScheme: 'http' | 'https' = 'https',
): Promise<GiteaTokenValidateResult> {
  for (const scheme of giteaProbeSchemes(host, preferredScheme)) {
    const url = `${scheme}://${host}/api/v1/user`;
    let res: { status: number; body: string };
    try {
      res = await request(url);
    } catch {
      continue;
    }
    if (res.status !== 200) {
      throw new Error(`Gitea rejected the token (${res.status})`);
    }
    let parsed: { login?: string };
    try {
      parsed = JSON.parse(res.body) as { login?: string };
    } catch {
      throw new Error('The server did not respond like Gitea (expected JSON from /api/v1/user)');
    }
    if (!parsed.login) {
      throw new Error('The server did not respond like Gitea (missing login in /api/v1/user)');
    }
    return { login: parsed.login };
  }
  return 'unreachable';
}
