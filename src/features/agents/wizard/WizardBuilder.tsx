import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { RotateCcw, Shuffle } from 'lucide-react';
import { Button, Input, Switch, cn } from '@darkmagicstudios/design-system';
import { WIZARD_COLOR_CHOICES, WIZARD_FALLBACK_COLOR, normalizeHexDraft } from './palette';
import { defaultWizardAvatarFor, randomWizardAvatar } from './sanitize';
import { WizardAvatar } from './WizardAvatar';
import { EDIT_ORDER, PART_IDS, PART_LABELS, type PartKey, type WizardAvatar as WizardAvatarData } from './types';

export interface WizardBuilderProps {
  value: WizardAvatarData | undefined;
  seed: string;
  name: string;
  onChange: (next: WizardAvatarData | undefined) => void;
}

export function WizardBuilder({ value, seed, name, onChange }: WizardBuilderProps) {
  const switchId = useId();
  const useEmoji = !value;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="flex size-32 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface">
          {value ? (
            <WizardAvatar avatar={value} size={112} title={`${name} wizard preview`} />
          ) : (
            <span className="px-2 text-center text-[11px] text-faint">Emoji icon in use</span>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2.5 pt-1">
          <div className="flex items-center gap-2">
            <Switch
              id={switchId}
              checked={useEmoji}
              onCheckedChange={(checked) => onChange(checked ? undefined : defaultWizardAvatarFor(seed))}
            />
            <label htmlFor={switchId} className="text-xs text-muted">
              Use emoji instead
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => onChange(randomWizardAvatar())}>
              <Shuffle className="size-3.5" /> Randomize
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onChange(defaultWizardAvatarFor(seed))}>
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          </div>
        </div>
      </div>
      {value && (
        <div className="flex flex-col gap-2.5">
          {EDIT_ORDER.map((key) => (
            <PartRow key={key} part={key} avatar={value} onChange={onChange} />
          ))}
        </div>
      )}
    </div>
  );
}

function withPart(avatar: WizardAvatarData, key: PartKey, patch: { id?: string; color?: string }): WizardAvatarData {
  return { ...avatar, [key]: { ...avatar[key], ...patch } } as WizardAvatarData;
}

function PartRow({
  part,
  avatar,
  onChange,
}: {
  part: PartKey;
  avatar: WizardAvatarData;
  onChange: (next: WizardAvatarData) => void;
}) {
  const labelId = useId();
  const options = part === 'body' ? [...PART_IDS.body] : ['none', ...PART_IDS[part]];
  const current = avatar[part];
  return (
    <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-2.5">
      <span id={labelId} className="text-[11px] font-medium text-muted">
        {PART_LABELS[part]}
      </span>
      <VariantPicker
        labelId={labelId}
        part={part}
        options={options}
        selected={current.id}
        avatar={avatar}
        onSelect={(id) => onChange(withPart(avatar, part, { id }))}
      />
      <ColorPicker
        label={PART_LABELS[part]}
        color={current.color}
        disabled={current.id === 'none'}
        onChange={(color) => onChange(withPart(avatar, part, { color }))}
      />
    </div>
  );
}

function VariantPicker({
  labelId,
  part,
  options,
  selected,
  avatar,
  onSelect,
}: {
  labelId: string;
  part: PartKey;
  options: string[];
  selected: string;
  avatar: WizardAvatarData;
  onSelect: (id: string) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, options.indexOf(selected));

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let next: number | null = null;
    if (event.key in step) next = (selectedIndex + step[event.key] + options.length) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    onSelect(options[next]);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-1" onKeyDown={move}>
      {options.map((id, index) => {
        const checked = index === selectedIndex;
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={`${PART_LABELS[part]}: ${id}`}
            title={id}
            tabIndex={checked ? 0 : -1}
            onClick={() => onSelect(id)}
            className={cn(
              'flex size-10 items-center justify-center rounded-md border transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              checked
                ? 'border-primary/60 bg-primary/15'
                : 'border-border-subtle bg-surface hover:bg-surface-raised',
            )}
          >
            <WizardAvatar avatar={withPart(avatar, part, { id })} size={32} title={id} />
          </button>
        );
      })}
    </div>
  );
}

function ColorPicker({
  label,
  color,
  disabled,
  onChange,
}: {
  label: string;
  color: string;
  disabled: boolean;
  onChange: (color: string) => void;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', disabled && 'opacity-50')}>
      {WIZARD_COLOR_CHOICES.map((choice) => {
        const active = choice.toUpperCase() === color.toUpperCase();
        return (
          <button
            key={choice}
            type="button"
            title={choice}
            disabled={disabled}
            aria-label={`${label} color ${choice}`}
            aria-pressed={active}
            onClick={() => onChange(choice)}
            className={cn(
              'size-5 rounded-full border transition-transform hover:scale-110',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              active ? 'border-foreground ring-2 ring-foreground/30' : 'border-border-subtle',
            )}
            style={{ backgroundColor: choice }}
          />
        );
      })}
      <HexInput label={label} color={color} disabled={disabled} onChange={onChange} />
    </div>
  );
}

function HexInput({
  label,
  color,
  disabled,
  onChange,
}: {
  label: string;
  color: string;
  disabled: boolean;
  onChange: (color: string) => void;
}) {
  const [draft, setDraft] = useState(color);

  useEffect(() => {
    setDraft(color);
  }, [color]);

  return (
    <Input
      value={draft}
      disabled={disabled}
      aria-label={`${label} hex color`}
      spellCheck={false}
      placeholder={WIZARD_FALLBACK_COLOR}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = normalizeHexDraft(event.target.value);
        if (next) onChange(next);
      }}
      onBlur={() => setDraft(color)}
      className="h-6 w-20 font-mono text-[11px]"
    />
  );
}
