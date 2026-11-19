import { ipc } from '@/core/ipc';
import { fetchOmarchyTheme, getCachedOmarchy, type OmarchyTheme, type OmarchyWallpaper } from './omarchy';
import { useSettings } from './store';

export const OMARCHY_WALLPAPER_BLUR_PX = 20;
const OMARCHY_WALLPAPER_MAX_BYTES = 6_000_000;

let lastSignature: string | null = null;

export function resetOmarchyWallpaperSync(): void {
  lastSignature = null;
}

function mirroredWallpaperActive(): boolean {
  const st = useSettings.getState();
  return st.theme === 'omarchy' && st.omarchyWallpaperMirror;
}

function writeMirroredWallpapers(dockUrl: string, agentUrl: string): void {
  const st = useSettings.getState();
  st.setTerminalWallpaperDataUrl(dockUrl);
  st.setAgentTerminalWallpaperDataUrl(agentUrl);
}

function clearMirroredWallpapers(): void {
  writeMirroredWallpapers('', '');
}

export function releaseOmarchyWallpapers(): void {
  clearMirroredWallpapers();
  resetOmarchyWallpaperSync();
}

function mirroredSelection(theme: OmarchyTheme | null): OmarchyWallpaper[] {
  if (!theme) return [];
  if (theme.wallpapers?.length) return theme.wallpapers;
  if (theme.wallpaper) return [theme.wallpaper];
  return [];
}

function selectionSignature(wallpapers: OmarchyWallpaper[]): string {
  return wallpapers.map((w) => w.signature).join('|');
}

export async function syncOmarchyWallpaper(force = false): Promise<boolean> {
  if (!mirroredWallpaperActive()) return false;
  if (force || !getCachedOmarchy()) await fetchOmarchyTheme();
  if (!mirroredWallpaperActive()) return false;
  const wallpapers = mirroredSelection(getCachedOmarchy()).filter(
    (w) => w.bytes <= OMARCHY_WALLPAPER_MAX_BYTES,
  );
  if (wallpapers.length === 0) return false;
  const signature = selectionSignature(wallpapers);
  if (!force && signature === lastSignature) return false;
  lastSignature = signature;
  let urls: string[] = [];
  try {
    urls = await ipc.omarchyWallpapersDataUrls();
  } catch {
    return false;
  }
  if (urls.length === 0) return false;
  writeMirroredWallpapers(urls[0], urls[1] ?? urls[0]);
  return true;
}

export async function enableOmarchyWallpaperMirror(): Promise<boolean> {
  const st = useSettings.getState();
  st.setOmarchyWallpaperMirror(true);
  st.setTerminalWallpaperBlurPx(OMARCHY_WALLPAPER_BLUR_PX);
  st.setAgentTerminalWallpaperBlurPx(OMARCHY_WALLPAPER_BLUR_PX);
  return syncOmarchyWallpaper(true);
}

export function disableOmarchyWallpaperMirror(): void {
  useSettings.getState().setOmarchyWallpaperMirror(false);
  releaseOmarchyWallpapers();
}
