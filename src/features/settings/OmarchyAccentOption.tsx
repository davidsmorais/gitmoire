import { Check } from 'lucide-react';
import { Hint, cn } from '@darkmagicstudios/design-system';
import { useSettings } from './store';
import { OMARCHY_ACCENT_ID } from './omarchy';
import { useOmarchyAvailable, useOmarchyTheme } from './useOmarchySync';

interface OmarchyAccentOptionProps {
  logoAccentActive: boolean;
  overrideNote: string;
}

export function OmarchyAccentOption({ logoAccentActive, overrideNote }: OmarchyAccentOptionProps) {
  const available = useOmarchyAvailable();
  const live = useOmarchyTheme();
  const active = useSettings((s) => s.accent === OMARCHY_ACCENT_ID);
  if (!available) return null;
  const color = live?.accent ?? '#0073ff';
  const label = live?.displayName ? `Omarchy · ${live.displayName}${overrideNote}` : `Omarchy${overrideNote}`;
  return (
    <Hint label={label}>
      <button
        type="button"
        aria-label="Accent: Omarchy"
        onClick={() => useSettings.getState().setAccent(OMARCHY_ACCENT_ID)}
        className={cn(
          'flex size-8 items-center justify-center rounded-full transition-transform hover:scale-110',
          logoAccentActive && 'opacity-60',
          active && 'ring-2 ring-foreground/70 ring-offset-2 ring-offset-background',
        )}
        style={{ background: color }}
      >
        {active && <Check className="size-4 text-white drop-shadow" />}
      </button>
    </Hint>
  );
}
