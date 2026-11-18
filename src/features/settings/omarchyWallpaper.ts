import { ipc } from '@/core/ipc';
import { fetchOmarchyTheme, getCachedOmarchy } from './omarchy';
import { useSettings } from './store';

export const OMARCHY_WALLPAPER_BLUR_PX = 20;
const OMARCHY_WALLPAPER_MAX_BYTES = 2_200_000;

let lastSignature: string | null = null;

export function resetOmarchyWallpaperSync(): void {
  lastSignature = null;
}

function mirroredWallpaperActive(): boolean {
  const st = useSettings.getState();
  return st.theme === 'omarchy' && st.omarchyWallpaperMirror;
}

function writeMirroredWallpapers(url: string): void {
  const st = useSettings.getState();
  st.setTerminalWallpaperDataUrl(url);
  st.setAgentTerminalWallpaperDataUrl(url);
}

function clearMirroredWallpapers(): void {
  writeMirroredWallpapers('');
}

export function releaseOmarchyWallpapers(): void {
  clearMirroredWallpapers();
  resetOmarchyWallpaperSync();
}

export async function syncOmarchyWallpaper(force = false): Promise<boolean> {
  if (!mirroredWallpaperActive()) return false;
  if (force || !getCachedOmarchy()) await fetchOmarchyTheme();
  if (!mirroredWallpaperActive()) return false;
  const wallpaper = getCachedOmarchy()?.wallpaper ?? null;
  if (!wallpaper || wallpaper.bytes > OMARCHY_WALLPAPER_MAX_BYTES) return false;
  if (!force && wallpaper.signature === lastSignature) return false;
  lastSignature = wallpaper.signature;
  let url: string | null = null;
  try {
    url = await ipc.omarchyWallpaperDataUrl();
  } catch {
    return false;
  }
  if (!url) return false;
  writeMirroredWallpapers(url);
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
