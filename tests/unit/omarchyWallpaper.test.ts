import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/core/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/ipc')>();
  return {
    ...actual,
    ipc: {
      ...actual.ipc,
      omarchyTheme: vi.fn(),
      omarchyWallpapersDataUrls: vi.fn(),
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
    wallpapers: [{ path: `/tmp/omarchy-${signature}.jpg`, signature, bytes }],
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

function makeTwoWallpaperTheme(): OmarchyTheme {
  const theme = makeTheme('sig-a');
  theme.wallpapers = [
    { path: '/tmp/omarchy-dock.jpg', signature: 'dock-sig', bytes: 900_000 },
    { path: '/tmp/omarchy-agent.jpg', signature: 'agent-sig', bytes: 800_000 },
  ];
  return theme;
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
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue(['data:image/jpeg;base64,QUJD']);
  });

  it('applies the omarchy wallpaper to both terminals on first sync', async () => {
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(true);
    const state = useSettings.getState();
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(1);
  });

  it('splits two theme wallpapers across dock and agent terminals', async () => {
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTwoWallpaperTheme());
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue([
      'data:image/jpeg;base64,RkVH',
      'data:image/png;base64,RE9DSw==',
    ]);
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(true);
    const state = useSettings.getState();
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,RkVH');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/png;base64,RE9DSw==');
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(1);
  });

  it('reuses the single wallpaper for the agent terminal when only one url returns', async () => {
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue(['data:image/jpeg;base64,QUJD']);
    useSettings.setState({ omarchyWallpaperMirror: true });
    await syncOmarchyWallpaper();
    const state = useSettings.getState();
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,QUJD');
  });

  it('falls back to the legacy single wallpaper field when the theme has no list', async () => {
    const theme = makeTheme('sig-legacy');
    theme.wallpapers = [];
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(theme);
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(true);
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(1);
  });

  it('does not refetch while the wallpaper signature is unchanged', async () => {
    useSettings.setState({ omarchyWallpaperMirror: true });
    await syncOmarchyWallpaper();
    await syncOmarchyWallpaper();
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(1);
  });

  it('refetches when the omarchy theme changes the wallpaper selection', async () => {
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTwoWallpaperTheme());
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue([
      'data:image/jpeg;base64,RkVH',
      'data:image/png;base64,RE9DSw==',
    ]);
    useSettings.setState({ omarchyWallpaperMirror: true });
    await syncOmarchyWallpaper();
    const switched = makeTwoWallpaperTheme();
    switched.id = 'catppuccin-glass';
    switched.wallpapers = [
      { path: '/tmp/omarchy-next-dock.jpg', signature: 'next-dock-sig', bytes: 700_000 },
      { path: '/tmp/omarchy-next-agent.jpg', signature: 'next-agent-sig', bytes: 750_000 },
    ];
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(switched);
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue([
      'data:image/png;base64,TkVYVEQ=',
      'data:image/png;base64,TkVYVEE=',
    ]);
    await fetchOmarchyTheme();
    await syncOmarchyWallpaper();
    const state = useSettings.getState();
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(2);
    expect(state.terminalWallpaperDataUrl).toBe('data:image/png;base64,TkVYVEQ=');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/png;base64,TkVYVEE=');
  });

  it('ignores wallpapers too large for terminal wallpaper settings', async () => {
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(makeTheme('sig-huge', 7_000_000));
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).not.toHaveBeenCalled();
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('');
  });

  it('keeps a usable selection when only one of two wallpapers fits the size cap', async () => {
    const theme = makeTwoWallpaperTheme();
    theme.wallpapers = [
      { path: '/tmp/omarchy-dock.jpg', signature: 'dock-sig', bytes: 900_000 },
      { path: '/tmp/omarchy-agent-huge.jpg', signature: 'agent-huge-sig', bytes: 7_000_000 },
    ];
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(theme);
    vi.mocked(ipc.omarchyWallpapersDataUrls).mockResolvedValue(['data:image/jpeg;base64,RkVH']);
    useSettings.setState({ omarchyWallpaperMirror: true });
    await expect(syncOmarchyWallpaper()).resolves.toBe(true);
    const state = useSettings.getState();
    expect(state.terminalWallpaperDataUrl).toBe('data:image/jpeg;base64,RkVH');
    expect(state.agentTerminalWallpaperDataUrl).toBe('data:image/jpeg;base64,RkVH');
  });

  it('no-ops while the mirror is off or the theme is not omarchy', async () => {
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    useSettings.setState({ omarchyWallpaperMirror: true, theme: 'dark-magic' });
    await expect(syncOmarchyWallpaper()).resolves.toBe(false);
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).not.toHaveBeenCalled();
  });

  it('enabling the mirror arms the 20px blur and applies the wallpaper', async () => {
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
    expect(vi.mocked(ipc.omarchyWallpapersDataUrls)).toHaveBeenCalledTimes(2);
  });

  it('keeps the mirror armed when omarchy has no wallpapers yet', async () => {
    const theme = makeTheme('sig-none');
    theme.wallpaper = null;
    theme.wallpapers = [];
    vi.mocked(ipc.omarchyTheme).mockResolvedValue(theme);
    await expect(enableOmarchyWallpaperMirror()).resolves.toBe(false);
    expect(useSettings.getState().omarchyWallpaperMirror).toBe(true);
    expect(useSettings.getState().terminalWallpaperDataUrl).toBe('');
  });
});
