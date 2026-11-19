import type { KeyScope } from './keymap';

const ROUTE_SCOPES: Record<string, readonly KeyScope[]> = {
  '/agents': ['app', 'agents'],
  '/repo': ['app', 'repo'],
  '/welcome': ['app', 'home'],
};

let scopes: readonly KeyScope[] = ['app'];

export function setLiveScopesForPath(pathname: string): void {
  scopes = ROUTE_SCOPES[pathname] ?? ['app'];
}

export function liveScopes(): readonly KeyScope[] {
  return scopes;
}
