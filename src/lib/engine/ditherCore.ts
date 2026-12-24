/**
 * Pure, DOM-free ordered (Bayer) dithering over an RGBA buffer. Lives in its
 * own module so the exact same code can run inside a Web Worker (the normal
 * path) or on the main thread (fallback when workers are unavailable).
 */

// 8x8 Bayer threshold matrix, flattened and normalized to -0.5..0.5 so the
// hot loop below does no per-pixel arithmetic beyond a lookup.
const BAYER_8X8 = new Float32Array(
  [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30,
    54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
    61, 29, 53, 21
  ].map((v) => (v + 0.5) / 64 - 0.5)
);

/** Quantizes RGB channels in place (alpha untouched). */
export function ditherRGBA(data: Uint8ClampedArray, width: number, height: number, levels: number, strength: number) {
  const step = 255 / (levels - 1);
  const amp = step * strength;

  for (let y = 0; y < height; y++) {
    const rowBase = (y & 7) << 3;
    for (let x = 0; x < width; x++) {
      const offset = BAYER_8X8[rowBase + (x & 7)] * amp;
      const i = (y * width + x) * 4;
      // Uint8ClampedArray clamps to 0..255 on assignment.
      data[i] = Math.round((data[i] + offset) / step) * step;
      data[i + 1] = Math.round((data[i + 1] + offset) / step) * step;
      data[i + 2] = Math.round((data[i + 2] + offset) / step) * step;
    }
  }
}
