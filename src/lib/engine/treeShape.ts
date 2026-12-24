/**
 * Generates the Christmas tree silhouette and samples a grid of "slots"
 * (positions + sizes) that fall inside it. Photos are later assigned to
 * these slots — the tree shape *emerges* from where the photos sit, rather
 * than being drawn and having photos placed on top of it.
 */

export interface TreeSlot {
  /** Center position in the composition's local coordinate space. */
  x: number;
  y: number;
  /** Suggested cell size (square) before per-photo aspect adjustment. */
  size: number;
  /** 0 (edge / sparse foliage) .. 1 (dense core) — used for subtle depth cues. */
  density: number;
  /** true for the handful of slots reserved for the trunk / star, not foliage. */
  role: 'foliage' | 'trunk' | 'star' | 'ornament';
}

export interface TreeLayout {
  width: number;
  height: number;
  slots: TreeSlot[];
}

interface GenerateOptions {
  /** Overall composition size in local units. */
  width?: number;
  height?: number;
  /** Base grid cell size — smaller = more, smaller photos. */
  cellSize?: number;
  /** Deterministic seed so the layout is stable across reloads. */
  seed?: number;
}

/** Small deterministic PRNG (mulberry32) so the tree shape is stable. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns a 0..1 "inside-ness" value for the tree silhouette at normalized
 * coordinates (nx: -1..1 across the width, ny: 0..1 from top to bottom).
 * Built from a few stacked triangular foliage tiers plus a trunk, so the
 * mask can be sampled analytically (fast, resolution-independent) instead
 * of rasterizing to a canvas.
 */
function treeMaskValue(nx: number, ny: number): { inside: boolean; role: TreeSlot['role']; depth: number } {
  const ax = Math.abs(nx);

  // Trunk: a narrow rectangle at the base.
  if (ny > 0.88 && ny <= 1.0 && ax < 0.065) {
    return { inside: true, role: 'trunk', depth: 0.3 };
  }

  // Star at the very top.
  if (ny < 0.035 && ax < 0.05) {
    return { inside: true, role: 'star', depth: 1 };
  }

  // Foliage: four jagged triangular tiers, each wider toward the bottom,
  // overlapping slightly so the silhouette reads as one continuous tree
  // rather than stacked cones.
  const tiers = [
    { top: 0.03, bottom: 0.32, widthAtBottom: 0.38 },
    { top: 0.22, bottom: 0.52, widthAtBottom: 0.58 },
    { top: 0.44, bottom: 0.72, widthAtBottom: 0.78 },
    { top: 0.64, bottom: 0.9, widthAtBottom: 1.0 }
  ];

  for (const tier of tiers) {
    if (ny >= tier.top && ny <= tier.bottom) {
      const localT = (ny - tier.top) / (tier.bottom - tier.top); // 0 at tip, 1 at base of this tier
      // Jagged edge: base width modulated by a low-frequency wave so the
      // silhouette isn't a perfectly straight triangle.
      const jag = 1 + 0.06 * Math.sin(localT * 14 + tier.top * 37);
      const maxWidth = tier.widthAtBottom * localT * jag;
      if (ax <= maxWidth) {
        // depth: 1 at the trunk line (center), fading toward the branch tips
        const depth = 1 - ax / Math.max(maxWidth, 0.001);
        return { inside: true, role: 'foliage', depth: Math.max(0, Math.min(1, depth)) };
      }
    }
  }

  return { inside: false, role: 'foliage', depth: 0 };
}

export function generateTreeLayout(opts: GenerateOptions = {}): TreeLayout {
  const width = opts.width ?? 1600;
  const height = opts.height ?? 1800;
  const cellSize = opts.cellSize ?? 46;
  const rand = mulberry32(opts.seed ?? 20261225);

  const slots: TreeSlot[] = [];
  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // Offset every other row slightly for a less mechanical, more organic
      // "needle cluster" feel (like a brick/hex pattern).
      const rowOffset = row % 2 === 0 ? 0 : cellSize * 0.5;
      const px = col * cellSize + rowOffset - width / 2 + cellSize / 2;
      const py = row * cellSize + cellSize / 2;

      const nx = px / (width / 2);
      const ny = py / height;
      if (ny < 0 || ny > 1) continue;

      const { inside, role, depth } = treeMaskValue(nx, ny);
      if (!inside) continue;

      // Thin out slots probabilistically toward the edges so branch tips
      // look organically sparse rather than hard-clipped.
      const keepProbability = role === 'foliage' ? 0.55 + depth * 0.45 : 1;
      if (rand() > keepProbability) continue;

      // Small jitter so photos don't look like a rigid grid.
      const jitterX = (rand() - 0.5) * cellSize * 0.35;
      const jitterY = (rand() - 0.5) * cellSize * 0.35;
      const sizeJitter = 0.82 + rand() * 0.36;

      slots.push({
        x: px + jitterX,
        y: py + jitterY,
        size: cellSize * sizeJitter,
        density: depth,
        role
      });
    }
  }

  return { width, height, slots };
}
