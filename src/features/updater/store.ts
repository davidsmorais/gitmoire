import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'up-to-date'
  | 'error';

interface UpdaterState {
  autoCheck: boolean;
  checkIntervalHours: number;
  skippedVersion: string | null;
  status: UpdaterStatus;
  currentVersion: string | null;
  availableVersion: string | null;
  releaseNotes: string;
  releaseUrl: string | null;
  releaseDate: string | null;
  downloadedBytes: number;
  contentLength: number | null;
  error: string | null;
  lastCheckedAt: number | null;
  dialogOpen: boolean;
  lastSeenVersion: string | null;
  whatsNewDisabled: boolean;
  whatsNewOpen: boolean;
  setAutoCheck: (on: boolean) => void;
  setCheckIntervalHours: (hours: number) => void;
  skipVersion: (version: string) => void;
  clearSkippedVersion: () => void;
  setDialogOpen: (open: boolean) => void;
  setWhatsNewOpen: (open: boolean) => void;
  setWhatsNewDisabled: (disabled: boolean) => void;
  markWhatsNewSeen: (version: string) => void;
  patch: (patch: Partial<UpdaterState>) => void;
  resetTransient: () => void;
}

const TRANSIENT_RESET: Pick<
  UpdaterState,
  | 'status'
  | 'availableVersion'
  | 'releaseNotes'
  | 'releaseUrl'
  | 'releaseDate'
  | 'downloadedBytes'
  | 'contentLength'
  | 'error'
> = {
  status: 'idle',
  availableVersion: null,
  releaseNotes: '',
  releaseUrl: null,
  releaseDate: null,
  downloadedBytes: 0,
  contentLength: null,
  error: null,
};

export const useUpdater = create<UpdaterState>()(
  persist(
    (set) => ({
      autoCheck: true,
      checkIntervalHours: 6,
      skippedVersion: null,
      status: 'idle',
      currentVersion: null,
      availableVersion: null,
      releaseNotes: '',
      releaseUrl: null,
      releaseDate: null,
      downloadedBytes: 0,
      contentLength: null,
      error: null,
      lastCheckedAt: null,
      dialogOpen: false,
      lastSeenVersion: null,
      whatsNewDisabled: false,
      whatsNewOpen: false,
      setAutoCheck: (autoCheck) => set({ autoCheck }),
      setCheckIntervalHours: (checkIntervalHours) =>
        set({ checkIntervalHours: Math.min(72, Math.max(1, checkIntervalHours)) }),
      skipVersion: (version) => set({ skippedVersion: version, dialogOpen: false, status: 'idle' }),
      clearSkippedVersion: () => set({ skippedVersion: null }),
      setDialogOpen: (dialogOpen) => set({ dialogOpen }),
      setWhatsNewOpen: (whatsNewOpen) => set({ whatsNewOpen }),
      setWhatsNewDisabled: (whatsNewDisabled) => set({ whatsNewDisabled }),
      markWhatsNewSeen: (lastSeenVersion) => set({ lastSeenVersion }),
      patch: (patch) => set(patch),
      resetTransient: () => set({ ...TRANSIENT_RESET }),
    }),
    {
      name: 'gitmoire-updater',
      partialize: (state) => ({
        autoCheck: state.autoCheck,
        checkIntervalHours: state.checkIntervalHours,
        skippedVersion: state.skippedVersion,
        lastSeenVersion: state.lastSeenVersion,
        whatsNewDisabled: state.whatsNewDisabled,
      }),
    },
  ),
);

export function updaterProgress(state: UpdaterState): number | null {
  if (state.contentLength == null || state.contentLength <= 0) return null;
  return Math.min(1, Math.max(0, state.downloadedBytes / state.contentLength));
}
