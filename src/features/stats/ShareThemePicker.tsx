import { cn } from '@darkmagicstudios/design-system';
import { APP_THEME, SHARE_THEMES, type ShareTheme } from './shareTheme';

interface ShareThemePickerProps {
  value: ShareTheme;
  onChange: (theme: ShareTheme) => void;
  disabled?: boolean;
}

export function ShareThemePicker({ value, onChange, disabled }: ShareThemePickerProps) {
  const options: { id: ShareTheme; label: string; swatch: { bg: string; dots: string[] } | null }[] = [{ id: APP_THEME, label: 'App theme', swatch: null }, ...SHARE_THEMES];
  return (
    <fieldset className="flex flex-col gap-1" aria-label="Theme">
      <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Theme</legend>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => {
          const active = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(option.id)}
              className={cn(
                'flex items-center gap-2 rounded-md border px-2 py-1 text-xs transition-colors',
                active ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised',
              )}
            >
              {option.swatch && (
                <span
                  aria-hidden
                  className="flex size-4 items-center justify-center gap-px rounded-[3px] border border-border"
                  style={{ background: option.swatch.bg }}
                >
                  {option.swatch.dots.map((dot) => (
                    <span key={dot} className="size-1 rounded-full" style={{ background: dot }} />
                  ))}
                </span>
              )}
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
