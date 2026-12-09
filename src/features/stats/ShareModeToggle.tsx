import { Button } from '@darkmagicstudios/design-system';

export type ShareMode = 'repo' | 'global';

interface ShareModeToggleProps {
  value: ShareMode;
  onChange: (mode: ShareMode) => void;
  repoDisabled?: boolean;
  disabled?: boolean;
}

export function ShareModeToggle({ value, onChange, repoDisabled, disabled }: ShareModeToggleProps) {
  return (
    <fieldset className="flex flex-col gap-1" aria-label="Scope">
      <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Scope</legend>
      <div className="flex gap-1">
        {(['repo', 'global'] as const).map((mode) => (
          <Button
            key={mode}
            size="sm"
            variant={value === mode ? 'default' : 'secondary'}
            aria-pressed={value === mode}
            disabled={disabled || (mode === 'repo' && repoDisabled)}
            onClick={() => onChange(mode)}
          >
            {mode === 'repo' ? 'This repo' : 'Global'}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}
