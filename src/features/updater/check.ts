import { failToast } from '@/shared/copy';
import { toast } from 'sonner';
import { appVersion, isTauri, openExternal } from '@/core/ipc';
import { useUpdater } from './store';
import {
  RELEASES_PAGE_URL,
  fetchLatestReleaseInfo,
  isNewerVersion,
} from './releases';

let checking = false;
let intervalId: number | undefined;

type TauriUpdate = {
  version: string;
  body?: string;
  date?: string;
  rawJson: Record<string, unknown>;
  downloadAndInstall: (onEvent?: (event: unknown) => void) => Promise<void>;
  close: () => Promise<void>;
};

function releaseUrlFrom(update: TauriUpdate): string | null {
  const raw = update.rawJson as { notes?: unknown; pub_date?: unknown };
  void raw;
  return null;
}

function describeError(error: unknown): string {
  return (error as { message?: string }).message ?? String(error);
}

export async function checkForUpdates(options: { silent: boolean }): Promise<void> {
  if (!isTauri() || checking) return;
  checking = true;
  const store = useUpdater.getState();
  store.patch({ status: 'checking', error: null });
  try {
    const currentVersion = await appVersion();
    store.patch({ currentVersion });
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = (await check()) as unknown as TauriUpdate | null;
    const checkedAt = Date.now();
    store.patch({ lastCheckedAt: checkedAt });

    if (update) {
      if (store.skippedVersion === update.version && options.silent) {
        await update.close().catch(() => undefined);
        store.patch({ status: 'idle' });
        return;
      }
      store.patch({
        status: 'available',
        availableVersion: update.version,
        currentVersion,
        releaseNotes: update.body ?? '',
        releaseDate: update.date ?? null,
        releaseUrl: releaseUrlFrom(update),
        downloadedBytes: 0,
        contentLength: null,
        dialogOpen: true,
      });
      await update.close().catch(() => undefined);
      return;
    }

    const latest = await fetchLatestReleaseInfo().catch(() => null);
    if (latest && isNewerVersion(latest.version, currentVersion)) {
      if (store.skippedVersion === latest.version && options.silent) {
        store.patch({ status: 'idle' });
        return;
      }
      store.patch({
        status: 'available',
        availableVersion: latest.version,
        currentVersion,
        releaseNotes: latest.body,
        releaseDate: latest.publishedAt,
        releaseUrl: latest.url,
        downloadedBytes: 0,
        contentLength: null,
        dialogOpen: true,
      });
      return;
    }

    store.patch({ status: 'up-to-date' });
    if (!options.silent) toast.success('gitmoire is up to date');
  } catch (error) {
    useUpdater.getState().patch({ status: 'error', error: describeError(error) });
    if (!options.silent) failToast('Update check', error);
  } finally {
    checking = false;
  }
}

export async function downloadAndInstallUpdate(): Promise<void> {
  if (!isTauri()) return;
  const store = useUpdater.getState();
  if (store.status === 'downloading') return;
  if (!store.availableVersion) {
    await checkForUpdates({ silent: false });
    return;
  }
  const fallbackUrl = store.releaseUrl ?? RELEASES_PAGE_URL;
  store.patch({ status: 'downloading', downloadedBytes: 0, contentLength: null, error: null });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = (await check()) as unknown as TauriUpdate | null;
    if (!update) {
      store.patch({ status: 'available' });
      toast.info('No signed update bundle yet', {
        description: 'The release page has the installers instead.',
        action: { label: 'Open releases', onClick: () => void openExternal(fallbackUrl) },
      });
      return;
    }
    let contentLength: number | null = null;
    let downloaded = 0;
    await update.downloadAndInstall((event) => {
      const typed = event as { event: string; data?: { contentLength?: number; chunkLength?: number } };
      if (typed.event === 'Started') {
        contentLength = typed.data?.contentLength ?? null;
        useUpdater.getState().patch({ contentLength, downloadedBytes: 0 });
      } else if (typed.event === 'Progress') {
        downloaded += typed.data?.chunkLength ?? 0;
        useUpdater.getState().patch({ downloadedBytes: downloaded, contentLength });
      } else if (typed.event === 'Finished') {
        useUpdater.getState().patch({ downloadedBytes: contentLength ?? downloaded });
      }
    });
    useUpdater.getState().patch({ status: 'ready', dialogOpen: false });
    toast.success('Update installed — restarting');
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (error) {
    useUpdater.getState().patch({ status: 'available', error: describeError(error) });
    toast.error(`Update failed: ${describeError(error)}`, {
      action: { label: 'Open releases', onClick: () => void openExternal(fallbackUrl) },
    });
  }
}

export function startAutoUpdater(): () => void {
  if (!isTauri()) return () => undefined;
  stopAutoUpdater();
  const run = () => {
    if (useUpdater.getState().autoCheck) void checkForUpdates({ silent: true });
  };
  const initial = window.setTimeout(run, 5000);
  const hours = useUpdater.getState().checkIntervalHours;
  intervalId = window.setInterval(run, Math.max(1, hours) * 3_600_000);
  return () => {
    window.clearTimeout(initial);
    stopAutoUpdater();
  };
}

export function stopAutoUpdater(): void {
  if (intervalId !== undefined) {
    window.clearInterval(intervalId);
    intervalId = undefined;
  }
}

export function refreshAutoUpdaterInterval(): void {
  if (intervalId === undefined) return;
  stopAutoUpdater();
  const hours = useUpdater.getState().checkIntervalHours;
  intervalId = window.setInterval(() => {
    if (useUpdater.getState().autoCheck) void checkForUpdates({ silent: true });
  }, Math.max(1, hours) * 3_600_000);
}
