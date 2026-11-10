import { useShallow } from 'zustand/react/shallow';
import { useSettings } from '@/features/settings/store';

export function TerminalWallpaperLayer({ variant }: { variant: 'dock' | 'agent' }) {
  const dock = useSettings(
    useShallow((s) => ({
      url: s.terminalWallpaperDataUrl,
      opacity: s.terminalWallpaperOpacity,
      blurPx: s.terminalWallpaperBlurPx,
    })),
  );
  const agent = useSettings(
    useShallow((s) => ({
      url: s.agentTerminalWallpaperDataUrl,
      opacity: s.agentTerminalWallpaperOpacity,
      blurPx: s.agentTerminalWallpaperBlurPx,
    })),
  );
  const { url, opacity, blurPx } = variant === 'agent' ? agent : dock;
  if (!url) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      aria-hidden
    >
      <div
        className="absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: `url(${JSON.stringify(url)})`,
          opacity,
          filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
          transform: blurPx > 0 ? 'scale(1.06)' : undefined,
        }}
      />
    </div>
  );
}
