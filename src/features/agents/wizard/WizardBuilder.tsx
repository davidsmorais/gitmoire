import { useEffect, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Shuffle } from 'lucide-react';
import { Button, Input, cn } from '@darkmagicstudios/design-system';
import { WIZARD_COLOR_CHOICES, WIZARD_FALLBACK_COLOR, normalizeHexDraft } from './palette';
import { defaultWizardAvatarFor, randomWizardAvatar, withWizardVariant } from './sanitize';
import { WizardAvatar } from './WizardAvatar';
import {
  EDIT_ORDER,
  PART_IDS,
  PART_LABELS,
  WIZARD_AVATAR_VARIANTS,
  type PartKey,
  type WizardAvatarVariant,
  type WizardAvatar as WizardAvatarData,
} from './types';

export interface WizardBuilderProps {
  value: WizardAvatarData | undefined;
  seed: string;
  name: string;
  onChange: (next: WizardAvatarData | undefined) => void;
}

export function WizardBuilder({ value, seed, name, onChange }: WizardBuilderProps) {
  const [part, setPart] = useState<PartKey>(EDIT_ORDER[0]);
  if (!value) return null;

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div className="flex shrink-0 items-center gap-3 sm:w-28 sm:flex-col sm:items-stretch">
        <div className="flex size-24 shrink-0 items-center justify-center self-center rounded-md border border-border-subtle bg-surface">
          <WizardAvatar avatar={value} size={84} title={`${name} wizard preview`} />
        </div>
        <StyleToggle avatar={value} onChange={onChange} />
        <div className="flex gap-1.5 sm:flex-col">
          <Button variant="secondary" size="sm" onClick={() => onChange(withWizardVariant(randomWizardAvatar(), value.variant ?? 'vector'))}>
            <Shuffle className="size-3.5" /> Randomize
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onChange(withWizardVariant(defaultWizardAvatarFor(seed), value.variant ?? 'vector'))}>
            <RotateCcw className="size-3.5" /> Reset
          </Button>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <PartTabs part={part} avatar={value} onSelect={setPart} />
        <PartEditor part={part} avatar={value} onChange={onChange} />
      </div>
    </div>
  );
}

const STYLE_LABELS: Record<WizardAvatarVariant, string> = { vector: 'Vector', '8bit': '8-bit' };

function StyleToggle({ avatar, onChange }: { avatar: WizardAvatarData; onChange: (next: WizardAvatarData) => void }) {
  const selected = avatar.variant ?? 'vector';
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = WIZARD_AVATAR_VARIANTS.find((id) => id !== selected) ?? 'vector';
    onChange(withWizardVariant(avatar, next));
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-variant="${next}"]`)?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Wizard style" className="flex gap-1" onKeyDown={move}>
      {WIZARD_AVATAR_VARIANTS.map((id) => {
        const active = id === selected;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            data-variant={id}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(withWizardVariant(avatar, id))}
            className={cn(
              'flex-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              active
                ? 'border-primary/60 bg-primary/15 text-foreground'
                : 'border-border-subtle bg-surface text-muted hover:text-foreground',
            )}
          >
            {STYLE_LABELS[id]}
          </button>
        );
      })}
    </div>
  );
}

function withPart(avatar: WizardAvatarData, key: PartKey, patch: { id?: string; color?: string }): WizardAvatarData {
  return { ...avatar, [key]: { ...avatar[key], ...patch } } as WizardAvatarData;
}

function PartTabs({
  part,
  avatar,
  onSelect,
}: {
  part: PartKey;
  avatar: WizardAvatarData;
  onSelect: (part: PartKey) => void;
}) {
  return (
    <div role="tablist" aria-label="Wizard part" className="flex flex-wrap gap-1">
      {EDIT_ORDER.map((key) => {
        const active = key === part;
        const empty = avatar[key].id === 'none';
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(key)}
            className={cn(
              'rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              active
                ? 'border-primary/60 bg-primary/15 text-foreground'
                : 'border-border-subtle bg-surface text-muted hover:text-foreground',
              empty && !active && 'opacity-60',
            )}
          >
            {PART_LABELS[key]}
          </button>
        );
      })}
    </div>
  );
}

function PartEditor({
  part,
  avatar,
  onChange,
}: {
  part: PartKey;
  avatar: WizardAvatarData;
  onChange: (next: WizardAvatarData) => void;
}) {
  const options = part === 'body' ? [...PART_IDS.body] : ['none', ...PART_IDS[part]];
  const current = avatar[part];
  return (
    <div className="flex flex-col gap-2.5">
      <VariantStepper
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

function VariantStepper({
  part,
  options,
  selected,
  avatar,
  onSelect,
}: {
  part: PartKey;
  options: string[];
  selected: string;
  avatar: WizardAvatarData;
  onSelect: (id: string) => void;
}) {
  const index = Math.max(0, options.indexOf(selected));
  const step = (delta: number) => onSelect(options[(index + delta + options.length) % options.length]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') step(1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') step(-1);
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="group"
      aria-label={`${PART_LABELS[part]} style`}
      onKeyDown={onKeyDown}
      className="flex items-center gap-2"
    >
      <Button
        variant="secondary"
        size="icon-sm"
        aria-label={`Previous ${PART_LABELS[part].toLowerCase()}`}
        onClick={() => step(-1)}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <div className="flex h-14 min-w-0 flex-1 items-center justify-center gap-3 rounded-md border border-border-subtle bg-surface px-3">
        <WizardAvatar avatar={withPart(avatar, part, { id: selected })} size={44} title={selected} />
        <div className="leading-tight" aria-live="polite">
          <p className="text-xs capitalize text-foreground">{selected.replace(/[-_]/g, ' ')}</p>
          <p className="font-mono text-[11px] text-faint">
            {index + 1} / {options.length}
          </p>
        </div>
      </div>
      <Button
        variant="secondary"
        size="icon-sm"
        aria-label={`Next ${PART_LABELS[part].toLowerCase()}`}
        onClick={() => step(1)}
      >
        <ChevronRight className="size-4" />
      </Button>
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
