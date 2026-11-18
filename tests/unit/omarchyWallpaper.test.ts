import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/core/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/ipc')>();
  return {
    ...actual,
    ipc: {
      ...actual.ipc,
      omarchyTheme: vi.fn(),
      omarchyWallpaperDataUrl: vi.fn(),
    },
  };
});

const classListShim = {
  add: () => {},
  remove: () => {},
  toggle: () => true,
  contains: () => false,
  [Symbol.iterator]: [][Symbol.iterator],
};

(globalThis as unknown as { document?: unknown }).document ??= {
  documentElement: {
    classList: classListShim,
    style: { setProperty: () => {}, removeProperty: () => {} },
  },
};

import { ipc } from '@/core/ipc';
import { fetchOmarchyTheme, resetOmarchyCache, type OmarchyTheme } from '@/features/settings/omarchy';
import {
  OMARCHY_WALLPAPER_BLUR_PX,
  disableOmarchyWallpaperMirror,
  enableOmarchyWallpaperMirror,
  releaseOmarchyWallpapers,
  resetOmarchyWallpaperSync,
  syncOmarchyWallpaper,
} from '@/features/settings/omarchyWallpaper';
import { useSettings } from '@/features/settings/store';

function makeTheme(signature: string, bytes = 500_000): OmarchyTheme {
  return {
    available: true,
    id: 'kanagawa',
    displayName: 'Kanagawa',
    mode: 'dark',
    schema: 'minimal',
    wallpaper: { path: `/tmp/omarchy-${signature}.jpg`, signature, bytes },
    hash: `hash-${signature}`,
    background: '#0d0d1a',
    foreground: '#e8f0ff',
    accent: '#6bc7f5',
    selection: '#22222e',
    muted: '#424260',
    surface: '#17171f',
    surfaceRaised: '#1c1c26',
    surfaceOverlay: '#20202c',
    border: '#2a2a3a',
    borderSubtle: '#232330',
    mutedForeground: '#6b6b89',
    faintForeground: '#55556e',
    lightForeground: '#d0d8ea',
    brightForeground: '#eef2fa',
    cursor: '#6bc7f5',
    red: '#bb324c',
    green: '#b4f09e',
    yellow: '#fbde66',
    orange: '#ff9d62',
    blue: '#6bc7f5',
    magenta: '#cfa3f5',
    cyan: '#66eeaa',
    brown: '#c7c56c',
  };
}

function resetStoreState(): void {
  useSettings.setState({
    theme: 'omarchy',
    omarchyWallpaperMirror: false,
    terminalWallpaperDataUrl: '',
    terminalWallpaperOpacity: 0.45,
    terminalWallpaperBlurPx: 0,
    agentTerminalWallpaperDataUrl: '',
    agentTerminalWallpaperOpacity: 0.45,
    agentTerminalWallpaperBlurPx: 0,
  });
}

describe('omarchy wallpaper mirror', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOmarchyCache();
    resetOmarchyWallpaperSync();
    resetStoreState();
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTheme('sig-a'));
    vi.mocked(ipc.omarchyWallpaperDataUrl).mockResolvedValue('data:image/jpeg;base64,QUJD');
  });

  it('applies the omarchy background to both terminals on first sync', async () => {
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(true);
    const state = useSettings.getState();
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).toHaveBeenCalledTimes(1);
  });

  it('does not refetch while the background signature is unchanged', async () => {
    useSettings.setState({ omarchyWallpaperMirror: true });
    await syncOmarchyWallpaper();
    await syncOmarchyWallpaper();
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).toHaveBeenCalledTimes(1);
  });

  it('refetches when the omarchy theme changes the background', async () => {
    useSettings.setState({ omarchyWallpaperMirror: true });
    await syncOmarchyWallpaper();
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTheme('sig-b'));
    vi.mocked(ipc.omarchyWallpaperDataUrl).mockResolvedValue('data:image/jpeg;base64,RkVH');
    await fetchOmarchyTheme();
    await syncOmarchyWallpaper();
    const state = useSettings.getState();
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).toHaveBeenCalledTimes(2);
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,RkVH');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,RkVH');
  });

  it('ignores backgrounds too large for terminal wallpaper settings', async () => {
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTheme('sig-huge', 3_000_000));
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).not.toHaveBeenCalled();
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('');
  });

  it('no-ops while the mirror is off or the theme is not omarchy', async () => {
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    useSettings.setState({ omarchyWallpaperMirror: true, theme: 'dark-magic' });
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).not.toHaveBeenCalled();
  });

  it('enabling the mirror arms the 20px blur and applies the background', async () => {
    await expect(enableOmarchyWallpaperMirror()).resolves.toBe(true);
    const state = useSettings.getState();
    expect(state.omarchyWallpaperMirror).toBe(true);
    expect(state.terminalWallpaperBlurPx).toBe(OMARCHY_WALLPAPER_BLUR_PX);
    expect(state.agentTerminalWallpaperBlurPx).toBe(OMARCHY_WALLPAPER_BLUR_PX);
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
  });

  it('disabling the mirror clears the mirrored images', async () => {
    await enableOmarchyWallpaperMirror();
    disableOmarchyWallpaperMirror();
    const state = useSettings.getState();
    expect(state.omarchyWallpaperMirror).toBe(false);
    expect(state.terminalWallpaperDataUrl).toBe('');
    expect(state.agentTerminalWallpaperDataUrl).toBe('');
  });

  it('release clears the images without disarming the mirror, and the next sync restores them', async () => {
    await enableOmarchyWallpaperMirror();
    releaseOmarchyWallpapers();
    expect(useSettings.getState().omarchyWallpaperMirror).toBe(true);
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('');
    await syncOmarchyWallpaper();
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(vi.mocked(ipc.omarchyWallpaperDataUrl)).toHaveBeenCalledTimes(2);
  });

  it('keeps the mirror armed when omarchy has no background yet', async () => {
    const theme = makeTheme('sig-none');
    theme.wallpaper = null;
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(theme);
    await expect(enableOmarchyWallpaperMirror()).resolves.toBe(false);
    expect(useSettings.getState().omarchyWallpaperMirror).toBe(true);
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('');
  });
});
