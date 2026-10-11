import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@darkmagicstudios/design-system';
import { ArrowUpCircle, ExternalLink, RefreshCw } from 'lucide-react';
import { openExternal } from '@/core/ipc';
import { RELEASES_PAGE_URL } from './releases';
import { updaterProgress, useUpdater } from './store';
import { checkForUpdates, downloadAndInstallUpdate } from './check';

function formatBytes(value: number): string {
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unit]}`;
}

export function UpdateDialog() {
  const dialogOpen = useUpdater((s) => s.dialogOpen);
  const setDialogOpen = useUpdater((s) => s.setDialogOpen);
  const status = useUpdater((s) => s.status);
  const currentVersion = useUpdater((s) => s.currentVersion);
  const availableVersion = useUpdater((s) => s.availableVersion);
  const releaseNotes = useUpdater((s) => s.releaseNotes);
  const releaseUrl = useUpdater((s) => s.releaseUrl);
  const releaseDate = useUpdater((s) => s.releaseDate);
  const downloadedBytes = useUpdater((s) => s.downloadedBytes);
  const contentLength = useUpdater((s) => s.contentLength);
  const error = useUpdater((s) => s.error);
  const skipVersion = useUpdater((s) => s.skipVersion);
  const progress = useUpdater(updaterProgress);

  const downloading = status === 'downloading';
  const notes = releaseNotes.trim();
  const targetUrl = releaseUrl ?? RELEASES_PAGE_URL;

  return (
    <Dialog open={dialogOpen} onOpenChange={(o) => !downloading && setDialogOpen(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowUpCircle className="size-5 text-primary" />
            {availableVersion ? `gitmoire ${availableVersion} is available` : 'Update available'}
          </DialogTitle>
          <DialogDescription>
            {currentVersion && availableVersion
              ? `v${currentVersion} → v${availableVersion}, signature-verified from the releases repo.`
              : 'A newer signed release is ready from the releases repo.'}
            {releaseDate ? ` Released ${new Date(releaseDate).toLocaleDateString()}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {notes ? (
            <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border border-border-subtle bg-surface-raised/50 px-3 py-2.5 text-xs text-muted">
              {notes.slice(0, 4000)}
            </div>
          ) : (
            <p className="text-xs text-faint">Release notes will open on the releases page.</p>
          )}
          {downloading && (
            <div className="flex flex-col gap-1.5">
              <div
                className="h-1.5 overflow-hidden rounded-full bg-surface-raised"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress == null ? undefined : Math.round(progress * 100)}
              >
                {progress == null ? (
                  <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
                ) : (
                  <div
                    className="h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                )}
              </div>
              <p className="text-xs text-faint">
                {contentLength != null
                  ? `${formatBytes(downloadedBytes)} of ${formatBytes(contentLength)}`
                  : `${formatBytes(downloadedBytes)} downloaded`}
              </p>
            </div>
          )}
          {error && status !== 'downloading' && <p className="text-xs text-danger">{error}</p>}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={downloading}
            onClick={() => void openExternal(targetUrl)}
          >
            <ExternalLink /> Release notes
          </Button>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" disabled={downloading} onClick={() => setDialogOpen(false)}>
            Later
          </Button>
          {availableVersion && (
            <Button
              variant="ghost"
              size="sm"
              disabled={downloading}
              onClick={() => skipVersion(availableVersion)}
            >
              Skip this version
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={downloading} onClick={() => void checkForUpdates({ silent: false })}>
            <RefreshCw /> Recheck
          </Button>
          <Button size="sm" disabled={downloading} onClick={() => void downloadAndInstallUpdate()}>
            {downloading ? 'Downloading…' : 'Update now'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
