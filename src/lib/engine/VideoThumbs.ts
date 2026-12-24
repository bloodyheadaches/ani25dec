import { Texture, type Container, type Graphics } from 'pixi.js';
import { ditherImageData } from './DitherClient';

export interface VideoThumbOptions {
  targetSize?: number;
  levels?: number;
  strength?: number;
}

export interface VideoThumb {
  texture: Texture;
  width: number;
  height: number;
  /**
   * The same video can appear in many tree slots; they all share this one
   * player and texture. Each slot registers its container (for visibility
   * culling) and its play-badge (hidden while the video animates).
   */
  attach: (container: Container, badge: Graphics) => void;
}

interface Entry extends VideoThumb {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  blobUrl: string | null;
  containers: Container[];
  badges: Graphics[];
  busy: boolean;
  lastTime: number;
  active: boolean;
}

export interface VideoThumbManagerConfig {
  /** Returns the canvas size in CSS pixels. */
  getScreenSize: () => { width: number; height: number };
  /** Converts a world-space point to canvas pixels. */
  worldToScreen: (x: number, y: number) => { x: number; y: number };
  /** Current world scale (zoom). */
  getScale: () => number;
}

/** Max videos animating at once. The rest keep their last frame. */
const MAX_ACTIVE = 10;
/** Scheduler period. ~10 ticks/s is plenty for a decorative loop and keeps CPU flat. */
const TICK_MS = 100;
/** Don't bother animating thumbnails that are rendered smaller than this (screen px). */
const MIN_ON_SCREEN_PX = 10;
const OFFSCREEN_MARGIN = 40;

/**
 * Owns every video thumbnail on the tree.
 *
 * Why a manager instead of one timer per video: with dozens of videos, the
 * cost isn't dithering one thumbnail — it's decoding dozens of <video>
 * streams at once. So only a handful (the visible ones closest to the center
 * of the screen) are ever playing; everything else is paused on its last
 * frame. One shared timer drives all of it, dithering is done in a worker,
 * and a frame is skipped if the previous one for that video is still in
 * flight, so slow machines degrade by dropping frames instead of piling up.
 */
export class VideoThumbManager {
  private entries: Entry[] = [];
  private timer: number | null = null;
  private suspended = false;
  private readonly config: VideoThumbManagerConfig;
  private readonly opts: Required<VideoThumbOptions>;

  constructor(config: VideoThumbManagerConfig, options: VideoThumbOptions = {}) {
    this.config = config;
    this.opts = { targetSize: options.targetSize ?? 112, levels: options.levels ?? 5, strength: options.strength ?? 0.85 };
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  /**
   * Loads a preview clip and returns a texture that stays updated while the
   * manager considers the thumb active. Rejects if the clip can't be played,
   * so the caller can fall back to a static thumbnail.
   */
  async create(src: string): Promise<VideoThumb> {
    // Preview clips are tiny (tens of KB), so we fetch them whole and play
    // from a blob: URL. That sidesteps dev/static servers without Range
    // support, where seeking back to 0 to loop silently fails and the video
    // just stops at the end.
    let blobUrl: string | null = null;
    let videoSrc = src;
    try {
      const res = await fetch(src);
      if (res.ok) {
        blobUrl = URL.createObjectURL(await res.blob());
        videoSrc = blobUrl;
      }
    } catch {
      // fall back to the direct URL
    }

    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('muted', '');
    // Kept in the DOM but off-screen: fully detached or display:none videos
    // can get their rendering throttled by the browser.
    Object.assign(video.style, {
      position: 'fixed',
      left: '-10000px',
      top: '0',
      width: '16px',
      height: '16px',
      opacity: '0',
      pointerEvents: 'none'
    });
    document.body.appendChild(video);
    video.src = videoSrc;

    await new Promise<void>((resolve, reject) => {
      if (video.readyState >= 2) return resolve();
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error(`video failed: ${src}`)), { once: true });
    });

    const aspect = video.videoWidth / video.videoHeight || 1;
    const width = aspect >= 1 ? this.opts.targetSize : Math.round(this.opts.targetSize * aspect);
    const height = aspect >= 1 ? Math.round(this.opts.targetSize / aspect) : this.opts.targetSize;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    const entry: Entry = {
      texture: Texture.from(canvas),
      width,
      height,
      containers: [],
      badges: [],
      attach: (container, badge) => {
        entry.containers.push(container);
        entry.badges.push(badge);
        badge.visible = !entry.active;
      },
      video,
      canvas,
      ctx,
      blobUrl,
      busy: false,
      lastTime: -1,
      active: false
    };

    // Belt and braces for looping: `loop` should be enough, but if anything
    // ever lets the clip end or stall, jump back to the start and resume.
    video.addEventListener('ended', () => {
      video.currentTime = 0;
      if (entry.active && !this.suspended) void video.play().catch(() => undefined);
    });

    // Paint the first frame so even paused thumbnails show real content.
    await this.renderFrame(entry);
    this.entries.push(entry);
    return entry;
  }

  setSuspended(suspended: boolean) {
    this.suspended = suspended;
    if (suspended) {
      for (const e of this.entries) this.setActive(e, false);
    }
  }

  private setActive(e: Entry, active: boolean) {
    e.active = active;
    if (active) {
      if (e.video.paused || e.video.ended) void e.video.play().catch(() => undefined);
    } else if (!e.video.paused) {
      e.video.pause();
    }
    for (const b of e.badges) b.visible = !active;
  }

  private async renderFrame(e: Entry) {
    if (e.busy) return;
    e.busy = true;
    try {
      e.ctx.drawImage(e.video, 0, 0, e.width, e.height);
      const out = await ditherImageData(e.ctx.getImageData(0, 0, e.width, e.height), this.opts.levels, this.opts.strength);
      e.ctx.putImageData(out, 0, 0);
      e.texture.source.update();
    } catch {
      // Dropping one frame is fine; the next tick tries again.
    } finally {
      e.busy = false;
    }
  }

  private tick() {
    if (this.suspended || this.entries.length === 0) return;

    const { width: sw, height: sh } = this.config.getScreenSize();
    const scale = this.config.getScale();
    const cx = sw / 2;
    const cy = sh / 2;

    const candidates: { entry: Entry; dist: number }[] = [];
    for (const e of this.entries) {
      // A video is worth animating if ANY of its slots is on screen; rank it
      // by its closest on-screen slot.
      let best = Infinity;
      for (const c of e.containers) {
        const p = this.config.worldToScreen(c.x, c.y);
        const size = Math.max(e.width, e.height) * 0.4 * scale; // rough on-screen footprint
        const visible =
          size >= MIN_ON_SCREEN_PX &&
          p.x > -OFFSCREEN_MARGIN &&
          p.y > -OFFSCREEN_MARGIN &&
          p.x < sw + OFFSCREEN_MARGIN &&
          p.y < sh + OFFSCREEN_MARGIN;
        if (visible) best = Math.min(best, Math.hypot(p.x - cx, p.y - cy));
      }
      if (best < Infinity) candidates.push({ entry: e, dist: best });
    }

    candidates.sort((a, b) => a.dist - b.dist);
    const winners = new Set(candidates.slice(0, MAX_ACTIVE).map((c) => c.entry));

    for (const e of this.entries) {
      const shouldPlay = winners.has(e);
      if (shouldPlay !== e.active || (shouldPlay && (e.video.paused || e.video.ended))) {
        this.setActive(e, shouldPlay);
      }
      // Only spend CPU re-dithering when the video actually advanced.
      if (shouldPlay && e.video.currentTime !== e.lastTime) {
        e.lastTime = e.video.currentTime;
        void this.renderFrame(e);
      }
    }
  }

  destroy() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    for (const e of this.entries) {
      e.video.pause();
      e.video.removeAttribute('src');
      e.video.load();
      e.video.remove();
      if (e.blobUrl) URL.revokeObjectURL(e.blobUrl);
      e.texture.destroy(true);
    }
    this.entries = [];
  }
}
