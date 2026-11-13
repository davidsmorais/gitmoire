import { useEffect, useState } from 'react';
import { shiftHexHue, worktreeGroupHueFor } from '@darkmagicstudios/core';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useUi } from '@/features/ui/store';
import { extractAccentFromImage } from './logoAccent';
import { effectiveLogoAccentLockFor, themeBase, useSettings } from './store';

export function useRepoAccentColor(repoPath: string): string | null {
  const logo = useProjects((s) => logoFromMap(s.logos, repoPath));
  const mainPath = useUi((s) => s.worktreeMainPaths[repoPath] ?? null);
  const mainLogo = useProjects((s) => (mainPath ? logoFromMap(s.logos, mainPath) : undefined));
  const lockEnabled = useSettings((s) =>
    effectiveLogoAccentLockFor(s.logoAccentLockOverrides, s.logoAccentLock, repoPath),
  );
  const base = useSettings((s) => themeBase(s.theme));
  const source = logo ?? mainLogo;
  const hue = mainPath ? worktreeGroupHueFor(repoPath, mainPath) : 0;
  const [accent, setAccent] = useState<string | null>(null);

  useEffect(() => {
    setAccent(null);
    if (!source || !lockEnabled) return;
    const controller = new AbortController();
    let active = true;
    void extractAccentFromImage(source, base, controller.signal)
      .then((hex) => {
        if (!active || !hex) return;
        setAccent(hue ? (shiftHexHue(hex, hue) ?? hex) : hex);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [source, lockEnabled, base, hue]);

  return accent;
}
