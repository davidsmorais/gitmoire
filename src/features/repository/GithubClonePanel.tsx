import { failToast } from '@/shared/copy';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Github, KeyRound, Lock, RefreshCw, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc, openExternal, type HostingAccount } from '@/core/ipc';
import {
  connectGithubWithToken,
  fetchGithubUserRepos,
  githubAccounts,
  type GithubUserRepo,
} from './githubUserRepos';

function accountKey(account: Pick<HostingAccount, 'host' | 'username'>): string {
  return `${account.host}:${account.username}`;
}

export function GithubClonePanel({
  selectedUrl,
  onSelectUrl,
}: {
  selectedUrl: string;
  onSelectUrl: (cloneUrl: string) => void;
}) {
  const [accounts, setAccounts] = useState<HostingAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [repos, setRepos] = useState<GithubUserRepo[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoFilter, setRepoFilter] = useState('');
  const [token, setToken] = useState('');
  const [connectBusy, setConnectBusy] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);

  const reloadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const list = await ipc.accountList();
      setAccounts(list);
      const gh = githubAccounts(list);
      if (gh.length === 0) {
        setActiveKey(null);
        return;
      }
      setActiveKey((prev) => {
        if (prev && gh.some((a) => accountKey(a) === prev)) return prev;
        const preferred = gh.find((a) => a.isDefault) ?? gh[0];
        return accountKey(preferred);
      });
    } catch (error) {
      failToast('Accounts', error);
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadAccounts();
  }, [reloadAccounts]);

  const githubList = useMemo(() => githubAccounts(accounts), [accounts]);
  const activeAccount = githubList.find((a) => accountKey(a) === activeKey) ?? null;

  useEffect(() => {
    if (!activeAccount?.verified) {
      setRepos([]);
      return;
    }
    let cancelled = false;
    setReposLoading(true);
    void fetchGithubUserRepos(activeAccount)
      .then((list) => {
        if (!cancelled) setRepos(list);
      })
      .catch((error) => {
        if (!cancelled) failToast('GitHub repositories', error);
      })
      .finally(() => {
        if (!cancelled) setReposLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeAccount]);

  const filteredRepos = useMemo(() => {
    const q = repoFilter.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (repo) =>
        repo.fullName.toLowerCase().includes(q) ||
        (repo.description?.toLowerCase().includes(q) ?? false),
    );
  }, [repoFilter, repos]);

  const connect = async () => {
    if (!token.trim() || connectBusy) return;
    setConnectBusy(true);
    try {
      const updated = await connectGithubWithToken(token);
      setAccounts(updated);
      setToken('');
      setSignInOpen(false);
      const gh = githubAccounts(updated);
      const added = gh[gh.length - 1];
      if (added) setActiveKey(accountKey(added));
    } catch (error) {
      failToast('Connect', error);
    } finally {
      setConnectBusy(false);
    }
  };

  if (accountsLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted">
        <Spinner className="size-4" /> Loading GitHub…
      </div>
    );
  }

  if (githubList.length === 0) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface text-muted">
            <Github className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">Sign in to GitHub</p>
            <p className="text-xs text-muted">
              Connect with a personal access token to browse your repositories and clone into the
              destination folder below.
            </p>
          </div>
        </div>
        {signInOpen ? (
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
            <Input
              autoFocus
              type="password"
              placeholder="Personal access token (repo scope)"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void connect();
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!token.trim() || connectBusy} onClick={() => void connect()}>
                {connectBusy ? <Spinner className="text-primary-foreground" /> : <KeyRound className="size-3.5" />}
                Connect
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSignInOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="link"
                size="sm"
                className="h-auto px-0"
                onClick={() =>
                  void openExternal(
                    'https://github.com/settings/tokens/new?scopes=repo&description=gitmoire',
                  )
                }
              >
                Create token on GitHub <ExternalLink className="size-3" />
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => setSignInOpen(true)}>
            <Github className="size-3.5" /> Sign in to GitHub
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {githubList.length > 1 ? (
          <Select value={activeKey ?? undefined} onValueChange={setActiveKey}>
            <SelectTrigger className="h-8 min-w-0 flex-1 font-mono text-xs">
              <SelectValue placeholder="GitHub account" />
            </SelectTrigger>
            <SelectContent>
              {githubList.map((account) => (
                <SelectItem key={accountKey(account)} value={accountKey(account)}>
                  {account.username} @ {account.host}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Github className="size-3.5" />
            {activeAccount?.username}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh repositories"
          disabled={reposLoading}
          onClick={() => {
            if (activeAccount) {
              setReposLoading(true);
              void fetchGithubUserRepos(activeAccount)
                .then(setRepos)
                .catch((error) => failToast('GitHub repositories', error))
                .finally(() => setReposLoading(false));
            }
          }}
        >
          <RefreshCw className={cn('size-3.5', reposLoading && 'animate-spin')} />
        </Button>
        <Button variant="ghost" size="sm" className="h-8" onClick={() => setSignInOpen((v) => !v)}>
          <KeyRound className="size-3.5" /> Add account
        </Button>
      </div>
      {signInOpen && (
        <div className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2">
          <Input
            type="password"
            placeholder="Personal access token (repo scope)"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void connect();
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!token.trim() || connectBusy} onClick={() => void connect()}>
              {connectBusy ? <Spinner className="text-primary-foreground" /> : null}
              Connect
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSignInOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
        <Input
          className="pl-8"
          placeholder="Filter repositories"
          value={repoFilter}
          onChange={(e) => setRepoFilter(e.target.value)}
        />
      </div>
      <div className="max-h-52 overflow-y-auto rounded-lg border border-border-subtle">
        {reposLoading && repos.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
            <Spinner className="size-3.5" /> Loading repositories…
          </div>
        ) : filteredRepos.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted">No repositories match.</p>
        ) : (
          filteredRepos.map((repo) => {
            const selected = selectedUrl === repo.cloneUrl;
            return (
              <button
                key={repo.fullName}
                type="button"
                className={cn(
                  'flex w-full flex-col gap-0.5 border-b border-border-subtle px-3 py-2 text-left last:border-b-0',
                  selected ? 'bg-primary/10' : 'hover:bg-surface-raised/80',
                )}
                onClick={() => onSelectUrl(repo.cloneUrl)}
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                  <span className="truncate font-mono">{repo.fullName}</span>
                  {repo.private && (
                    <Badge tone="neutral" className="shrink-0 gap-0.5 py-0">
                      <Lock className="size-2.5" /> Private
                    </Badge>
                  )}
                </span>
                {repo.description && (
                  <span className="line-clamp-1 text-xs text-muted">{repo.description}</span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
