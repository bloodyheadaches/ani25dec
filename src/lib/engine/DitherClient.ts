import { ditherRGBA } from './ditherCore';

interface Pending {
  resolve: (data: Uint8ClampedArray) => void;
  reject: (err: unknown) => void;
}

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<number, Pending>();

function failWorker(reason: unknown) {
  workerFailed = true;
  worker?.terminate();
  worker = null;
  for (const p of pending.values()) p.reject(reason);
  pending.clear();
}

function getWorker(): Worker | null {
  if (workerFailed) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./dither.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
      const entry = pending.get(e.data.id);
      if (!entry) return;
      pending.delete(e.data.id);
      entry.resolve(new Uint8ClampedArray(e.data.buffer));
    };
    worker.onerror = (e) => failWorker(e);
    return worker;
  } catch (err) {
    failWorker(err);
    return null;
  }
}

/**
 * Dithers an ImageData off the main thread. The pixel buffer is *transferred*
 * (zero-copy) to the worker and back, so the heavy per-pixel loop never
 * blocks rendering or input. If workers aren't available it silently falls
 * back to doing the same work synchronously.
 */
export async function ditherImageData(imageData: ImageData, levels: number, strength: number): Promise<ImageData> {
  const w = getWorker();
  const { width, height } = imageData;

  if (!w) {
    ditherRGBA(imageData.data, width, height, levels, strength);
    return imageData;
  }

  const id = nextId++;
  const buffer = imageData.data.buffer as ArrayBuffer;
  const result = await new Promise<Uint8ClampedArray>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, buffer, width, height, levels, strength }, [buffer]);
  });
  return new ImageData(result as Uint8ClampedArray<ArrayBuffer>, width, height);
}

/** Reads a canvas, dithers it off-thread, and writes it back. */
export async function ditherCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  levels: number,
  strength: number
): Promise<void> {
  try {
    const out = await ditherImageData(ctx.getImageData(0, 0, width, height), levels, strength);
    ctx.putImageData(out, 0, 0);
  } catch {
    // Worker died mid-flight (its buffer was already transferred away), so
    // redo this one synchronously from the untouched canvas pixels.
    const data = ctx.getImageData(0, 0, width, height);
    ditherRGBA(data.data, width, height, levels, strength);
    ctx.putImageData(data, 0, 0);
  }
}
