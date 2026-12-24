import type { Container, Application } from 'pixi.js';

export interface ViewportOptions {
  minScale?: number;
  maxScale?: number;
}

/**
 * Minimal, dependency-free pan & zoom controller. Deliberately not a
 * third-party viewport plugin: the needs here are simple (drag to pan,
 * wheel/pinch to zoom toward the cursor, clamped scale) and keeping it local
 * means the rendering engine has zero coupling to anything beyond PixiJS.
 */
export class Viewport {
  private readonly app: Application;
  private readonly world: Container;
  private readonly minScale: number;
  private readonly maxScale: number;

  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private pointerMoved = false;
  /** Fit scale and centered origin define the non-zoomed, locked tree view. */
  private fitScale = 1;
  private fitX = 0;
  private fitY = 0;

  constructor(app: Application, world: Container, options: ViewportOptions = {}) {
    this.app = app;
    this.world = world;
    this.minScale = options.minScale ?? 0.25;
    this.maxScale = options.maxScale ?? 4;

    this.attach();
  }

  private attach() {
    const canvas = this.app.canvas as HTMLCanvasElement;

    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  destroy() {
    const canvas = this.app.canvas as HTMLCanvasElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
  }

  /** True if the last gesture was a drag rather than a click — lets callers suppress click-selection after panning. */
  wasDragged(): boolean {
    return this.pointerMoved;
  }

  /** True while the user is actively panning (pointer down + dragging). Used to pause other cursor-driven effects so they don't fight with panning. */
  get isPanning(): boolean {
    return this.dragging;
  }

  /** Current zoom level of the world container. */
  get scale(): number {
    return this.world.scale.x;
  }

  /** Converts a world-space point into canvas/stage pixels. */
  worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    return {
      x: worldX * this.world.scale.x + this.world.x,
      y: worldY * this.world.scale.y + this.world.y
    };
  }

  /** Converts a point in canvas/stage pixel space into the world container's local coordinate space. */
  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: (screenX - this.world.x) / this.world.scale.x,
      y: (screenY - this.world.y) / this.world.scale.y
    };
  }

  private onPointerDown = (e: PointerEvent) => {
    this.dragging = true;
    this.pointerMoved = false;
    this.lastPointer = { x: e.clientX, y: e.clientY };
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.pointerMoved = true;
    // At the overview scale the tree stays anchored in the middle of the
    // viewport. Panning becomes available only after the user zooms in.
    if (this.world.scale.x > this.fitScale + 0.001) {
      this.world.x += dx;
      this.world.y += dy;
    }
    this.lastPointer = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = () => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const canvas = this.app.canvas as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const cursor = { x: e.clientX - rect.left, y: e.clientY - rect.top };

    const zoomFactor = Math.exp(-e.deltaY * 0.0015);
    const oldScale = this.world.scale.x;
    const newScale = Math.min(this.maxScale, Math.max(this.minScale, oldScale * zoomFactor));
    const ratio = newScale / oldScale;

    // Zoom toward the cursor position.
    this.world.x = cursor.x - (cursor.x - this.world.x) * ratio;
    this.world.y = cursor.y - (cursor.y - this.world.y) * ratio;
    this.world.scale.set(newScale);
    this.clampOverview();
  };

  /** Centers and scales the world so the whole composition fits the current canvas. */
  fit(worldWidth: number, worldHeight: number, padding = 0.9) {
    const screenW = this.app.screen.width;
    const screenH = this.app.screen.height;
    const scale = Math.min(screenW / worldWidth, screenH / worldHeight) * padding;
    const clamped = Math.min(this.maxScale, Math.max(this.minScale, scale));
    this.fitScale = clamped;
    // Tree layout X coordinates are already centered around zero (-width/2..width/2).
    // Only translate the origin to the screen center; subtracting half the width
    // here would shift the entire tree left by half its rendered width.
    this.fitX = screenW / 2;
    this.fitY = screenH / 2 - (worldHeight / 2) * clamped;
    this.world.scale.set(clamped);
    this.world.x = this.fitX;
    this.world.y = this.fitY;
  }

  /** Restore the exact centered overview whenever zoom returns to fit level. */
  private clampOverview() {
    if (this.world.scale.x <= this.fitScale + 0.001) {
      this.world.scale.set(this.fitScale);
      this.world.x = this.fitX;
      this.world.y = this.fitY;
    }
  }
}
