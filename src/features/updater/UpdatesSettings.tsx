import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Spinner, Switch } from '@darkmagicstudios/design-system';
import { appVersion, isTauri, openExternal } from '@/core/ipc';
import { Field, SettingCard, SettingRow } from '@/features/settings/SettingCard';
import { ISSUES_PAGE_URL, RELEASES_PAGE_URL, SOURCE_REPO_URL } from './releases';
import { openWhatsNew } from './WhatsNewDialog';
import { useUpdater } from './store';
import { checkForUpdates, refreshAutoUpdaterInterval } from './check';

const INTERVAL_CHOICES = [1, 6, 12, 24, 72];

export function UpdatesSettings() {
  const autoCheck = useUpdater((s) => s.autoCheck);
  const setAutoCheck = useUpdater((s) => s.setAutoCheck);
  const checkIntervalHours = useUpdater((s) => s.checkIntervalHours);
  const setCheckIntervalHours = useUpdater((s) => s.setCheckIntervalHours);
  const skippedVersion = useUpdater((s) => s.skippedVersion);
  const clearSkippedVersion = useUpdater((s) => s.clearSkippedVersion);
  const status = useUpdater((s) => s.status);
  const lastCheckedAt = useUpdater((s) => s.lastCheckedAt);
  const [version, setVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let active = true;
    void appVersion()
      .then((v) => {
        if (active) setVersion(v);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const runCheck = async () => {
    setChecking(true);
    try {
      await checkForUpdates({ silent: false });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <SettingCard
        title="Software update"
        description="Signed releases from the public releases repo. The app checks the updater feed, verifies the signature, then restarts into the new version."
        action={
          <Button variant="secondary" size="sm" disabled={checking || !isTauri()} onClick={() => void runCheck()}>
            {checking || status === 'checking' ? <Spinner /> : null}
            Check now
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <SettingRow
            title="Check automatically"
            description="Check on startup and on a schedule while the app is open."
            control={
              <Switch
                checked={autoCheck}
                onCheckedChange={(on) => {
                  setAutoCheck(on === true);
                  refreshAutoUpdaterInterval();
                }}
              />
            }
          />
          <Field label="Check every">
            <div className="flex flex-wrap gap-1.5">
              {INTERVAL_CHOICES.map((hours) => (
                <Button
                  key={hours}
                  variant={checkIntervalHours === hours ? 'default' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    setCheckIntervalHours(hours);
                    refreshAutoUpdaterInterval();
                  }}
                >
                  {hours}h
                </Button>
              ))}
            </div>
          </Field>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle pt-3 text-xs text-muted">
            <span>{version ? `Installed v${version}` : 'Installed version unknown'}</span>
            <span aria-hidden>·</span>
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => openWhatsNew()}
            >
              CHANGELOG
            </button>
            <span aria-hidden>·</span>
            <span>
              {lastCheckedAt
                ? `Last checked ${new Date(lastCheckedAt).toLocaleString()}`
                : 'Never checked yet'}
            </span>
            {skippedVersion && (
              <>
                <span aria-hidden>·</span>
                <span>Skipped v{skippedVersion}</span>
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => {
                    clearSkippedVersion();
                    toast.success('Skipped version cleared — the next check will offer it again');
                  }}
                >
                  Offer again
                </button>
              </>
            )}
          </div>
          {!isTauri() && (
            <p className="text-xs text-faint">Update checks run in the desktop app, not in demo mode.</p>
          )}
        </div>
      </SettingCard>
      <SettingCard
        title="Releases repo"
        description="Every published tag lands here with installers and the signed updater feed."
        action={
          <Button variant="secondary" size="sm" onClick={() => void openExternal(RELEASES_PAGE_URL)}>
            Open releases
          </Button>
        }
      />
      <SettingCard
        title="Source and issues"
        description="gitmoire is open source. Browse the code, or report a bug and request a feature on GitHub."
        action={
          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => void openExternal(SOURCE_REPO_URL)}>
              GitHub
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void openExternal(ISSUES_PAGE_URL)}>
              Issues
            </Button>
          </div>
        }
      />
    </div>
  );
}
