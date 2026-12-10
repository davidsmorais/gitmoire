import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo } from 'mediabunny';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { drawReplayFrame } from './draw';
import type { ReplayProps } from './ReplayComposition';

export type ReplayFormat = 'gif' | 'mp4';

export interface ReplayRenderOptions extends ReplayProps {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export const GIF_FPS = 15;

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const abortIfNeeded = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
};

function frameCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return { canvas, ctx };
}

export async function canExportMp4(width: number, height: number): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    return await canEncodeVideo('avc', { width, height, bitrate: QUALITY_HIGH });
  } catch {
    return false;
  }
}

export async function renderReplayMp4(options: ReplayRenderOptions): Promise<Blob> {
  const { width, height, fps, durationInFrames, signal, onProgress, model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos } = options;
  const { canvas, ctx } = frameCanvas(width, height);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  try {
    for (let frame = 0; frame < durationInFrames; frame++) {
      abortIfNeeded(signal);
      drawReplayFrame(ctx, { model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos, frame, fps, durationInFrames, width, height });
      await source.add(frame / fps, 1 / fps);
      onProgress?.((frame + 1) / durationInFrames);
      if (frame % 10 === 0) await yieldToUi();
    }
    await output.finalize();
  } catch (error) {
    await output.cancel();
    throw error;
  }
  const buffer = output.target.buffer;
  if (!buffer) throw new Error('MP4 encoder produced no data');
  return new Blob([buffer], { type: 'video/mp4' });
}

export const gifDelay = (frame: number): number =>
  Math.round(((frame + 1) * 100) / GIF_FPS) * 10 - Math.round((frame * 100) / GIF_FPS) * 10;

export async function renderReplayGif(options: ReplayRenderOptions): Promise<Blob> {
  const { width, height, fps, durationInFrames, signal, onProgress, model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos } = options;
  const { ctx } = frameCanvas(width, height);
  const gif = GIFEncoder();
  const step = fps / GIF_FPS;
  const count = Math.max(1, Math.floor(durationInFrames / step));
  for (let k = 0; k < count; k++) {
    abortIfNeeded(signal);
    const frame = Math.min(durationInFrames - 1, Math.round(k * step));
    drawReplayFrame(ctx, { model, palette, title, logo, slides, captions, avatars, focusAuthors, sourceLogos, frame, fps, durationInFrames, width, height });
    const { data } = ctx.getImageData(0, 0, width, height);
    const colors = quantize(data, 256);
    gif.writeFrame(applyPalette(data, colors), width, height, { palette: colors, delay: gifDelay(k), repeat: 0 });
    onProgress?.((k + 1) / count);
    await yieldToUi();
  }
  gif.finish();
  return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
}
