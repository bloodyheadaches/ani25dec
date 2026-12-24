/**
 * Turns a photo into a small ordered-dithered, posterized texture using a
 * Bayer matrix. This runs once per photo (the result is cached). The
 * per-pixel work itself happens in a Web Worker (see DitherClient.ts), so
 * loading hundreds of photos never freezes the page; PixiJS only ever sees
 * the finished canvas as a normal texture.
 */
import { ditherCanvas } from './DitherClient';

export interface DitherOptions {
  /** Output size in CSS pixels (square-ish; aspect of the source is preserved within this box). */
  targetSize?: number;
  /** Number of quantization levels per color channel. Lower = more retro/blocky. */
  levels?: number;
  /** 0 = no dithering (pure posterize), 1 = full strength ordered dithering. */
  strength?: number;
}

export interface DitheredResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const cache = new Map<string, Promise<DitheredResult>>();

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

async function renderDithered(src: string, opts: Required<DitherOptions>): Promise<DitheredResult> {
  const img = await loadImage(src);
  const aspect = img.naturalWidth / img.naturalHeight || 1;
  const width = aspect >= 1 ? opts.targetSize : Math.round(opts.targetSize * aspect);
  const height = aspect >= 1 ? Math.round(opts.targetSize / aspect) : opts.targetSize;

  const draw = document.createElement('canvas');
  draw.width = width;
  draw.height = height;
  const ctx = draw.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, width, height);

  await ditherCanvas(ctx, width, height, opts.levels, opts.strength);
  return { canvas: draw, width, height };
}

/** Dithers a photo (by URL) and caches the result so it only runs once. */
export function getDitheredTexture(src: string, options: DitherOptions = {}): Promise<DitheredResult> {
  const opts: Required<DitherOptions> = {
    targetSize: options.targetSize ?? 128,
    levels: options.levels ?? 5,
    strength: options.strength ?? 0.85
  };
  const cacheKey = `${src}|${opts.targetSize}|${opts.levels}|${opts.strength}`;
  if (!cache.has(cacheKey)) {
    cache.set(cacheKey, renderDithered(src, opts));
  }
  return cache.get(cacheKey)!;
}
