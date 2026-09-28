import { useState } from 'react';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';
import { OMARCHY_THEME_META, applyTheme, useSettings } from './store';
import { OMARCHY_ACCENT_ID, fetchOmarchyTheme } from './omarchy';
import { useOmarchyAvailable, useOmarchyTheme } from './useOmarchySync';

export function OmarchyThemeOption() {
  const available = useOmarchyAvailable();
  const live = useOmarchyTheme();
  const active = useSettings((s) => s.theme === 'omarchy');
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  const swatch = live
    ? { bg: live.background, fg: live.foreground, dots: [live.red, live.green, live.blue] as [string, string, string] }
    : OMARCHY_THEME_META.swatch;
  const dark = (live?.mode ?? 'dark') === 'dark';
  const label = live?.displayName ? `Omarchy · ${live.displayName}` : 'Omarchy';
  const refresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try {
      const t = await fetchOmarchyTheme();
      if (t && useSettings.getState().theme === 'omarchy') {
        applyTheme('omarchy');
        useSettings.getState().applyEffectiveAccent();
        useSettings.getState().applyEffectiveGraphColors();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      onClick={() => {
        useSettings.getState().setTheme('omarchy');
        useSettings.getState().setAccent(OMARCHY_ACCENT_ID);
      }}
      aria-label="Theme: Omarchy"
      className={cn(
        'group flex flex-col overflow-hidden rounded-lg border text-left transition-colors',
        active ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-muted',
      )}
    >
      <span className="flex h-14 flex-col justify-center gap-1.5 px-3" style={{ backgroundColor: swatch.bg }}>
        <span className="flex items-center gap-1">
          {swatch.dots.map((dot) => (
            <span key={dot} className="size-2 rounded-full" style={{ backgroundColor: dot }} />
          ))}
        </span>
        <span className="h-1.5 w-3/4 rounded-full opacity-60" style={{ backgroundColor: swatch.fg }} />
        <span className="h-1.5 w-1/2 rounded-full opacity-30" style={{ backgroundColor: swatch.fg }} />
      </span>
      <span
        className={cn(
          'flex items-center justify-between px-3 py-1.5 text-xs',
          active ? 'text-primary' : 'text-muted group-hover:text-foreground',
        )}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="flex items-center gap-1.5">
          <span
            role="button"
            tabIndex={0}
            aria-label="Refresh Omarchy theme"
            onClick={refresh}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') void refresh(e as unknown as React.MouseEvent);
            }}
            className="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          >
            <RefreshCw className={cn('size-3', busy && 'animate-spin')} />
          </span>
          {dark ? <Moon className="size-3" /> : <Sun className="size-3" />}
        </span>
      </span>
    </button>
  );
}
