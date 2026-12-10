import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { drawReplayFrame, type ReplayPalette } from './draw';
import type { ReplayModel } from '@darkmagicstudios/core';
import type { StatsCard } from '@/features/stats/exportFiles';
import type { ScheduledCaption } from './captions';

export type ReplayPlayerEventType = 'frameupdate' | 'play' | 'pause' | 'ended';

export interface ReplayPlayerEvent {
  type: ReplayPlayerEventType;
  detail: { frame: number };
}

export type ReplayPlayerListener = (event: ReplayPlayerEvent) => void;

export interface ReplayPlayerRef {
  addEventListener(type: ReplayPlayerEventType, listener: ReplayPlayerListener): void;
  removeEventListener(type: ReplayPlayerEventType, listener: ReplayPlayerListener): void;
  pause(): void;
  toggle(): void;
  seekTo(frame: number): void;
}

export interface ReplayPlayerProps {
  model: ReplayModel;
  palette: ReplayPalette;
  title: string;
  logo?: CanvasImageSource | null;
  slides?: StatsCard[];
  captions?: ScheduledCaption[];
  avatars?: Record<string, CanvasImageSource>;
  focusAuthors?: string[];
  sourceLogos?: Record<number, CanvasImageSource>;
  width: number;
  height: number;
  durationInFrames: number;
  fps: number;
  playbackRate?: number;
  initialFrame?: number;
  clickToPlay?: boolean;
  style?: CSSProperties;
  className?: string;
}

const clampFrame = (frame: number, durationInFrames: number): number => {
  const last = Math.max(0, durationInFrames - 1);
  if (!Number.isFinite(frame)) return 0;
  return Math.min(last, Math.max(0, Math.floor(frame)));
};

const positive = (value: number, fallback: number): number => (Number.isFinite(value) && value > 0 ? value : fallback);

export const ReplayPlayer = forwardRef<ReplayPlayerRef, ReplayPlayerProps>(function ReplayPlayer(
  {
    model,
    palette,
    title,
    logo,
    slides,
    captions,
    avatars,
    focusAuthors,
    sourceLogos,
    width,
    height,
    durationInFrames,
    fps,
    playbackRate = 1,
    initialFrame = 0,
    clickToPlay = false,
    style,
    className,
  },
  ref,
) {
  const duration = Math.max(1, Math.floor(positive(durationInFrames, 1)));
  const safeFps = positive(fps, 30);
  const safeWidth = positive(width, 1);
  const safeHeight = positive(height, 1);
  const safeRate = positive(playbackRate, 1);
  const [frame, setFrame] = useState(() => clampFrame(initialFrame, duration));
  const canvas = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(frame);
  const positionRef = useRef(frame);
  const playingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const listeners = useRef(new Map<ReplayPlayerEventType, Set<ReplayPlayerListener>>());
  const durationRef = useRef(duration);
  const fpsRef = useRef(safeFps);
  const rateRef = useRef(safeRate);
  durationRef.current = duration;
  fpsRef.current = safeFps;
  rateRef.current = safeRate;

  const emit = useCallback((type: ReplayPlayerEventType) => {
    const event = { type, detail: { frame: frameRef.current } };
    for (const listener of listeners.current.get(type) ?? []) listener(event);
  }, []);

  const showFrame = useCallback(
    (next: number) => {
      const clamped = clampFrame(next, durationRef.current);
      if (frameRef.current === clamped) return;
      frameRef.current = clamped;
      setFrame(clamped);
      emit('frameupdate');
    },
    [emit],
  );

  const cancelRaf = useCallback(() => {
    if (rafRef.current === null) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const pause = useCallback(() => {
    if (!playingRef.current) return;
    playingRef.current = false;
    cancelRaf();
    positionRef.current = frameRef.current;
    emit('pause');
  }, [cancelRaf, emit]);

  const finish = useCallback(() => {
    cancelRaf();
    playingRef.current = false;
    positionRef.current = durationRef.current - 1;
    showFrame(durationRef.current - 1);
    emit('pause');
    emit('ended');
  }, [cancelRaf, emit, showFrame]);

  const play = useCallback(() => {
    if (playingRef.current) return;
    if (frameRef.current >= durationRef.current - 1) {
      frameRef.current = 0;
      positionRef.current = 0;
      setFrame(0);
      emit('frameupdate');
    } else {
      positionRef.current = frameRef.current;
    }
    playingRef.current = true;
    emit('play');
    let lastTime = performance.now();
    const tick = (timestamp: number) => {
      if (!playingRef.current) return;
      const elapsed = Math.max(0, (timestamp - lastTime) / 1000);
      lastTime = timestamp;
      positionRef.current += elapsed * fpsRef.current * rateRef.current;
      if (positionRef.current >= durationRef.current - 1) {
        showFrame(durationRef.current - 1);
        finish();
        return;
      }
      showFrame(Math.floor(positionRef.current));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [emit, finish, showFrame]);

  const toggle = useCallback(() => {
    if (playingRef.current) pause();
    else play();
  }, [pause, play]);

  const seekTo = useCallback(
    (nextFrame: number) => {
      const clamped = clampFrame(nextFrame, durationRef.current);
      positionRef.current = clamped;
      frameRef.current = clamped;
      setFrame(clamped);
      emit('frameupdate');
    },
    [emit],
  );

  useImperativeHandle(
    ref,
    () => ({
      pause,
      toggle,
      seekTo,
      addEventListener(type, listener) {
        const group = listeners.current.get(type) ?? new Set<ReplayPlayerListener>();
        group.add(listener);
        listeners.current.set(type, group);
      },
      removeEventListener(type, listener) {
        listeners.current.get(type)?.delete(listener);
      },
    }),
    [pause, seekTo, toggle],
  );

  useEffect(() => {
    const clamped = clampFrame(frameRef.current, duration);
    frameRef.current = clamped;
    positionRef.current = clamped;
    setFrame(clamped);
  }, [duration]);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    drawReplayFrame(ctx, {
      model,
      palette,
      title,
      logo,
      slides,
      captions,
      avatars,
      focusAuthors,
      sourceLogos,
      frame,
      fps: safeFps,
      durationInFrames: duration,
      width: safeWidth,
      height: safeHeight,
    });
  }, [model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos, frame, safeFps, duration, safeWidth, safeHeight]);

  useEffect(() => {
    const current = listeners;
    return () => {
      playingRef.current = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      current.current.clear();
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      className={className}
      width={safeWidth}
      height={safeHeight}
      style={{ width: '100%', height: '100%', ...style }}
      data-testid="replay-canvas"
      onClick={clickToPlay ? toggle : undefined}
    />
  );
});
