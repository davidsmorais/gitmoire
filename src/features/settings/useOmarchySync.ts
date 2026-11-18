import { useEffect, useReducer, useState } from 'react';
import {
  fetchOmarchyTheme,
  getCachedOmarchy,
  omarchyAvailable,
  startOmarchyPolling,
  type OmarchyTheme,
} from './omarchy';
import { releaseOmarchyWallpapers, syncOmarchyWallpaper } from './omarchyWallpaper';
import { applyTheme, useSettings } from './store';

export function useOmarchyAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    void omarchyAvailable().then((v) => {
      if (live) setAvailable(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return available;
}

export function useOmarchyTheme(): OmarchyTheme | null {
  const [theme, setTheme] = useState<OmarchyTheme | null>(() => getCachedOmarchy());
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    void omarchyAvailable().then((ok) => {
      if (!ok || !live) return;
      void fetchOmarchyTheme().then((t) => {
        if (live && t) setTheme(t);
      });
      stop = startOmarchyPolling((t) => {
        if (live) setTheme(t);
      });
    });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  return theme;
}

function reapplyOmarchy(): void {
  const st = useSettings.getState();
  if (st.theme === 'omarchy') applyTheme('omarchy');
  st.applyEffectiveAccent();
  st.applyEffectiveGraphColors();
  void syncOmarchyWallpaper();
}

export function useOmarchySync(active: boolean): string {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!active) return;
    let stop: (() => void) | undefined;
    void fetchOmarchyTheme().then((t) => {
      if (!t) return;
      reapplyOmarchy();
      force();
    });
    stop = startOmarchyPolling(() => {
      reapplyOmarchy();
      force();
    });
    const unsubscribe = useSettings.subscribe((state, prev) => {
      if (prev.theme === 'omarchy' && state.theme !== 'omarchy' && state.omarchyWallpaperMirror) {
        releaseOmarchyWallpapers();
      }
    });
    return () => {
      stop?.();
      unsubscribe();
    };
  }, [active]);
  const cached = getCachedOmarchy();
  return cached?.hash ?? '';
}
