import { Switch } from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { SettingCard } from '@/features/settings/SettingCard';
import { useForge } from '@/features/forge/store';
import { LinearSettings } from '@/features/linear/LinearSettings';

export function IssuesSettings() {
  const showIssues = useSettings((s) => s.showIssues);
  const setShowIssues = useSettings((s) => s.setShowIssues);
  const repo = useRepo((s) => s.repo);
  const forgeRemote = useForge((s) => s.remote);
  const forgeAccount = useForge((s) => s.hasAccount);
  const viewerLogin = useForge((s) => s.viewerLogin);

  return (
    <div className="flex flex-col gap-4">
      <SettingCard
        settingId="github-issues"
        title="GitHub issues"
        description={
          repo
            ? `Issues assigned to you on ${repo.name} appear under Issues in the sidebar, next to Linear. Connect an account in Settings → Wards first.`
            : 'Issues assigned to you on the current repository appear under Issues in the sidebar, next to Linear.'
        }
        action={<Switch checked={showIssues} onCheckedChange={setShowIssues} />}
      >
        <div className="flex flex-col gap-1.5 text-xs text-muted">
          {forgeRemote ? (
            <p className="[overflow-wrap:anywhere]">
              {forgeAccount
                ? `Tracking ${forgeRemote.owner}/${forgeRemote.repo} on ${forgeRemote.host}${viewerLogin ? ` as ${viewerLogin}` : ''}. Only issues assigned to you are highlighted for agents.`
                : `Found ${forgeRemote.owner}/${forgeRemote.repo} on ${forgeRemote.host} — connect an account in Settings → Wards to load its issues.`}
            </p>
          ) : (
            <p>
              {repo
                ? 'No issue tracker detected on this repository\'s remotes yet. Add a GitHub, GitLab, or Bitbucket remote to load its issues.'
                : 'Open a repository with a GitHub, GitLab, or Bitbucket remote to load its issues.'}
            </p>
          )}
        </div>
      </SettingCard>

      <LinearSettings />
    </div>
  );
}
