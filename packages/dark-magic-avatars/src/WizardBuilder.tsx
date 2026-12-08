import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { WIZARD_COLOR_CHOICES, WIZARD_FALLBACK_COLOR, normalizeHexDraft } from './palette.js';
import { randomWizardAvatar, seededWizardAvatar, withWizardVariant } from './avatar.js';
import { WizardAvatar } from './WizardAvatar.js';
import {
  EDIT_ORDER,
  PART_IDS,
  PART_LABELS,
  WIZARD_AVATAR_VARIANTS,
  type PartKey,
  type WizardAvatarVariant,
  type WizardAvatar as WizardAvatarData,
} from './types.js';

export interface WizardBuilderProps {
  value: WizardAvatarData;
  onChange: (next: WizardAvatarData) => void;
  /** Seed for the Reset button (defaults to `'wizard'`). */
  seed?: string;
  /** Accent color used by Reset for hat and cape. */
  accent?: string;
  /** Swatches offered for every part. */
  colors?: readonly string[];
  /** Size in px of the large preview; 0 hides it. */
  previewSize?: number;
  /** Accessible name for the preview. */
  name?: string;
  /** Forces one art style for every drawing and hides the Style row. Leave unset to let users pick. */
  variant?: WizardAvatarVariant;
  className?: string;
}

/**
 * Unstyled-by-default avatar editor. Import `@dsmorais/dark-magic-avatars/builder.css`
 * for the default look, or target the `wa-*` class names yourself.
 */
export function WizardBuilder({
  value,
  onChange,
  seed = 'wizard',
  accent,
  colors = WIZARD_COLOR_CHOICES,
  previewSize = 112,
  name = 'Wizard',
  variant,
  className,
}: WizardBuilderProps) {
  return (
    <div className={className ? `wa-builder ${className}` : 'wa-builder'}>
      <div className="wa-header">
        {previewSize > 0 && (
          <div className="wa-preview">
            <WizardAvatar avatar={value} size={previewSize} title={`${name} preview`} variant={variant} />
          </div>
        )}
        <div className="wa-actions">
          <button type="button" className="wa-button" onClick={() => onChange(keepVariant(randomWizardAvatar(), value))}>
            Randomize
          </button>
          <button
            type="button"
            className="wa-button wa-button-ghost"
            onClick={() => onChange(keepVariant(seededWizardAvatar(seed, accent), value))}
          >
            Reset
          </button>
        </div>
      </div>
      {!variant && <StylePicker avatar={value} onChange={onChange} />}
      {EDIT_ORDER.map((key) => (
        <PartRow key={key} part={key} avatar={value} colors={colors} variant={variant} onChange={onChange} />
      ))}
    </div>
  );
}

const STYLE_LABELS: Record<WizardAvatarVariant, string> = { vector: 'Vector', '8bit': '8-bit' };

function keepVariant(next: WizardAvatarData, current: WizardAvatarData): WizardAvatarData {
  return withWizardVariant(next, current.variant ?? 'vector');
}

function StylePicker({ avatar, onChange }: { avatar: WizardAvatarData; onChange: (next: WizardAvatarData) => void }) {
  const labelId = useId();
  const selected = avatar.variant ?? 'vector';
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const select = (index: number) => {
    const next = WIZARD_AVATAR_VARIANTS[(index + WIZARD_AVATAR_VARIANTS.length) % WIZARD_AVATAR_VARIANTS.length];
    onChange(withWizardVariant(avatar, next));
    refs.current[WIZARD_AVATAR_VARIANTS.indexOf(next)]?.focus();
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = WIZARD_AVATAR_VARIANTS.indexOf(selected);
    const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (event.key in step) select(current + step[event.key]);
    else if (event.key === 'Home') select(0);
    else if (event.key === 'End') select(WIZARD_AVATAR_VARIANTS.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="wa-part" data-part="style">
      <span id={labelId} className="wa-part-label">
        Style
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="wa-variants" onKeyDown={move}>
        {WIZARD_AVATAR_VARIANTS.map((id, index) => {
          const checked = id === selected;
          return (
            <button
              key={id}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`Style: ${STYLE_LABELS[id]}`}
              title={STYLE_LABELS[id]}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(withWizardVariant(avatar, id))}
              className="wa-variant"
            >
              <WizardAvatar avatar={avatar} size={32} title={STYLE_LABELS[id]} variant={id} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function withPart(avatar: WizardAvatarData, key: PartKey, patch: { id?: string; color?: string }): WizardAvatarData {
  return { ...avatar, [key]: { ...avatar[key], ...patch } } as WizardAvatarData;
}

function PartRow({
  part,
  avatar,
  colors,
  variant,
  onChange,
}: {
  part: PartKey;
  avatar: WizardAvatarData;
  colors: readonly string[];
  variant?: WizardAvatarVariant;
  onChange: (next: WizardAvatarData) => void;
}) {
  const labelId = useId();
  const options = part === 'body' ? [...PART_IDS.body] : ['none', ...PART_IDS[part]];
  const current = avatar[part];
  return (
    <div className="wa-part" data-part={part}>
      <span id={labelId} className="wa-part-label">
        {PART_LABELS[part]}
      </span>
      <VariantPicker
        labelId={labelId}
        part={part}
        options={options}
        selected={current.id}
        avatar={avatar}
        variant={variant}
        onSelect={(id) => onChange(withPart(avatar, part, { id }))}
      />
      <ColorPicker
        label={PART_LABELS[part]}
        color={current.color}
        colors={colors}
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
  variant,
  onSelect,
}: {
  labelId: string;
  part: PartKey;
  options: string[];
  selected: string;
  avatar: WizardAvatarData;
  variant?: WizardAvatarVariant;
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
    <div role="radiogroup" aria-labelledby={labelId} className="wa-variants" onKeyDown={move}>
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
            className="wa-variant"
          >
            <WizardAvatar avatar={withPart(avatar, part, { id })} size={32} title={id} variant={variant} />
          </button>
        );
      })}
    </div>
  );
}

function ColorPicker({
  label,
  color,
  colors,
  disabled,
  onChange,
}: {
  label: string;
  color: string;
  colors: readonly string[];
  disabled: boolean;
  onChange: (color: string) => void;
}) {
  return (
    <div className="wa-colors" aria-disabled={disabled || undefined}>
      {colors.map((choice) => {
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
            className="wa-swatch"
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
    <input
      className="wa-hex"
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
    />
  );
}
