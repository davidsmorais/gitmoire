import { useLayoutEffect, useRef } from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import type { ReplayModel } from '@darkmagicstudios/core';
import type { StatsCard } from '@/features/stats/exportFiles';
import type { ScheduledCaption } from '@/features/replay/captions';
import { drawReplayFrame, type ReplayPalette } from './draw';

export interface ReplayProps extends Record<string, unknown> {
  model: ReplayModel;
  palette: ReplayPalette;
  title: string;
  logo?: HTMLImageElement | null;
  slides?: StatsCard[];
  captions?: ScheduledCaption[];
  avatars?: Record<string, CanvasImageSource>;
  focusAuthors?: string[];
  sourceLogos?: Record<number, CanvasImageSource>;
}

export const ReplayComposition = ({ model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos }: ReplayProps) => {
  const frame = useCurrentFrame();
  const { width, height, fps, durationInFrames } = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) drawReplayFrame(ctx, { model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos, frame, fps, durationInFrames, width, height });
  }, [model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos, frame, fps, durationInFrames, width, height]);

  return (
    <AbsoluteFill>
      <canvas ref={canvas} width={width} height={height} style={{ width: '100%', height: '100%' }} data-testid="replay-canvas" />
    </AbsoluteFill>
  );
};
