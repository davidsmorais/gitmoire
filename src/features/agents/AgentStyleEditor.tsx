import { useEffect, useState } from 'react';
import { Input, cn } from '@darkmagicstudios/design-system';
import { AGENT_COLOR_CHOICES, AGENT_ICON_CHOICES, isBrandIcon } from './agentStyle';
import { WizardBuilder } from './wizard/WizardBuilder';
import { defaultWizardAvatarFor } from './wizard/sanitize';
import type { WizardAvatar } from './wizard/types';

export interface AgentStylePatch {
  color?: string;
  icon?: string;
  avatar?: WizardAvatar | undefined;
}

export interface AgentStyleEditorProps {
  seed: string;
  name: string;
  color: string;
  icon: string;
  avatar: WizardAvatar | undefined;
  brandIcon?: boolean;
  onChange: (patch: AgentStylePatch) => void;
}

type Mode = 'brand' | 'wizard' | 'emoji';

export function AgentStyleEditor({
  seed,
  name,
  color,
  icon,
  avatar,
  brandIcon = false,
  onChange,
}: AgentStyleEditorProps) {
  const mode: Mode = avatar ? 'wizard' : isBrandIcon(icon) ? 'brand' : 'emoji';

  const pick = (next: Mode) => {
    if (next === mode) return;
    if (next === 'wizard') onChange({ avatar: defaultWizardAvatarFor(seed), icon: '' });
    else if (next === 'brand') onChange({ avatar: undefined, icon: '' });
    else onChange({ avatar: undefined, icon: isBrandIcon(icon) ? AGENT_ICON_CHOICES[0] : icon || AGENT_ICON_CHOICES[0] });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ModeToggle mode={mode} brandIcon={brandIcon} onPick={pick} />
        <TintPicker color={color} onChange={(next) => onChange({ color: next })} />
      </div>
      {mode === 'brand' ? (
        <p className="text-[11px] leading-relaxed text-muted">
          Using the built-in brand icon. Pick Emoji or Wizard to override it.
        </p>
      ) : mode === 'wizard' ? (
        <WizardBuilder
          value={avatar}
          seed={seed}
          name={name}
          onChange={(next) => onChange({ avatar: next })}
        />
      ) : (
        <EmojiGrid icon={icon} onPick={(next) => onChange({ icon: next })} />
      )}
    </div>
  );
}

function ModeToggle({
  mode,
  brandIcon,
  onPick,
}: {
  mode: Mode;
  brandIcon: boolean;
  onPick: (mode: Mode) => void;
}) {
  const options: Array<{ id: Mode; label: string }> = [
    ...(brandIcon ? [{ id: 'brand' as const, label: 'Brand' }] : []),
    { id: 'wizard', label: 'Wizard' },
    { id: 'emoji', label: 'Emoji' },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Avatar style"
      className="inline-flex rounded-md border border-border-subtle bg-surface p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={mode === option.id}
          onClick={() => onPick(option.id)}
          className={cn(
            'rounded-[5px] px-3 py-1 text-[11px] font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
            mode === option.id ? 'bg-primary/15 text-foreground' : 'text-muted hover:text-foreground',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function TintPicker({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const [draft, setDraft] = useState(color);

  useEffect(() => {
    setDraft(color);
  }, [color]);

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Agent color">
      {AGENT_COLOR_CHOICES.map((choice) => {
        const active = choice.toUpperCase() === color.toUpperCase();
        return (
          <button
            key={choice}
            type="button"
            title={choice}
            aria-label={`Use color ${choice}`}
            aria-pressed={active}
            onClick={() => onChange(choice)}
            className={cn(
              'size-4 rounded-full border transition-transform hover:scale-110',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              active ? 'border-foreground ring-2 ring-foreground/30' : 'border-border-subtle',
            )}
            style={{ backgroundColor: choice }}
          />
        );
      })}
      <Input
        value={draft}
        aria-label="Agent hex color"
        spellCheck={false}
        placeholder="#8C15F9"
        onChange={(event) => {
          setDraft(event.target.value);
          if (/^#[0-9a-fA-F]{6}$/.test(event.target.value.trim())) onChange(event.target.value.trim());
        }}
        onBlur={() => setDraft(color)}
        className="h-6 w-20 font-mono text-[11px]"
      />
    </div>
  );
}

function EmojiGrid({ icon, onPick }: { icon: string; onPick: (icon: string) => void }) {
  return (
    <div role="group" aria-label="Agent emoji" className="flex flex-wrap gap-0.5">
      {AGENT_ICON_CHOICES.map((choice) => (
        <button
          key={choice}
          type="button"
          title={choice}
          aria-label={`Use icon ${choice}`}
          aria-pressed={icon === choice}
          onClick={() => onPick(choice)}
          className={cn(
            'flex size-7 items-center justify-center rounded-md text-sm leading-none transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
            icon === choice ? 'bg-primary/15 ring-1 ring-primary/40' : 'hover:bg-surface-raised',
          )}
        >
          {choice}
        </button>
      ))}
    </div>
  );
}
