import { memo } from 'react';
import { BODY_ANCHORS, PARTS } from './parts.js';
import { partColors } from './palette.js';
import { describeWizardAvatar } from './avatar.js';
import { PIXEL_GRID } from './pixel.js';
import { drawPixelWizard } from './pixelParts.js';
import { DRAW_ORDER, type WizardAvatarVariant, type WizardAvatar as WizardAvatarData } from './types.js';

export interface WizardAvatarProps {
  avatar: WizardAvatarData;
  size?: number | string;
  title?: string;
  className?: string;
  /** Overrides the avatar's own `variant`. */
  variant?: WizardAvatarVariant;
}

function WizardAvatarImpl({ avatar, size = 64, title, className, variant }: WizardAvatarProps) {
  const label = title ?? describeWizardAvatar(avatar);
  const pixel = (variant ?? avatar.variant) === '8bit';
  return (
    <svg
      viewBox={pixel ? `0 0 ${PIXEL_GRID} ${PIXEL_GRID}` : '0 0 64 64'}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={className}
      shapeRendering={pixel ? 'crispEdges' : undefined}
      xmlns="http://www.w3.org/2000/svg"
    >
      {title && <title>{title}</title>}
      {pixel ? <PixelLayers avatar={avatar} /> : <VectorLayers avatar={avatar} />}
    </svg>
  );
}

const VectorLayers = ({ avatar }: { avatar: WizardAvatarData }) => {
  const anchor = BODY_ANCHORS[avatar.body.id] ?? BODY_ANCHORS.round;
  return (
    <>
      {DRAW_ORDER.map((key) => {
        const part = avatar[key];
        if (!part || part.id === 'none') return null;
        const render = PARTS[key][part.id];
        if (!render) return null;
        return <g key={key}>{render(partColors(part.color), anchor)}</g>;
      })}
    </>
  );
};

const PixelLayers = ({ avatar }: { avatar: WizardAvatarData }) => (
  <>
    {drawPixelWizard(avatar)
      .toPaths()
      .map(({ color, d }) => (
        <path key={color} d={d} fill={color} />
      ))}
  </>
);

/** The avatar data shape; same name as the component so one import covers both. */
export type WizardAvatar = WizardAvatarData;

export const WizardAvatar = memo(WizardAvatarImpl);
