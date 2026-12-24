import type { Container } from 'pixi.js';
import type { Viewport } from './Viewport';

export interface GravityNode {
  container: Container;
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
}

export interface CursorGravityOptions {
  radius?: number;
  maxDisplacement?: number;
  ease?: number;
}

const EPSILON = 0.05;

const DEFAULTS: Required<CursorGravityOptions> = {
  radius: 320,
  maxDisplacement: 75,
  ease: 0.08
};

export class CursorGravity {
  private readonly canvas: HTMLCanvasElement;
  private readonly viewport: Viewport;
  private nodes: GravityNode[] = [];
  private pointerScreen: { x: number; y: number } | null = null;
  private opts: Required<CursorGravityOptions>;
  private readonly radiusSq: number;
  private settled = true;
  private lastKey = 'idle';

  constructor(canvas: HTMLCanvasElement, viewport: Viewport, options: CursorGravityOptions = {}) {
    this.canvas = canvas;
    this.viewport = viewport;
    this.opts = { ...DEFAULTS, ...options };
    this.radiusSq = this.opts.radius * this.opts.radius;
    this.attach();
  }

  private attach() {
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
  }

  destroy() {
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
  }

  setNodes(nodes: GravityNode[]) {
    this.nodes = nodes;
    this.settled = false;
  }

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  private onPointerLeave = () => {
    this.pointerScreen = null;
  };

  update() {
    const active = !!this.pointerScreen && !this.viewport.isPanning;

    let key = 'idle';
    let world: { x: number; y: number } | null = null;
    if (active) {
      const p = this.pointerScreen!;
      world = this.viewport.screenToWorld(p.x, p.y);
      key = `${p.x}|${p.y}|${this.viewport.scale}|${world.x.toFixed(2)}|${world.y.toFixed(2)}`;
    }

    if (this.settled && key === this.lastKey) return;
    this.lastKey = key;
    this.settled = false;

    let maxDelta = 0;
    for (const node of this.nodes) {
      let targetX = 0;
      let targetY = 0;

      if (world) {
        const dx = world.x - node.baseX;
        const dy = world.y - node.baseY;
        const distSq = dx * dx + dy * dy;
        if (distSq < this.radiusSq && distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const overviewScale = 0.45;
          const zoomRatio = this.viewport.scale / overviewScale;
          const displacementFactor = Math.max(0.04, Math.min(1, Math.pow(1 / zoomRatio, 1.3)));

          const pull =
            (1 - dist / this.opts.radius) *
            this.opts.maxDisplacement *
            displacementFactor;
          targetX = (dx / dist) * pull;
          targetY = (dy / dist) * pull;
        }
      }

      const deltaX = targetX - node.offsetX;
      const deltaY = targetY - node.offsetY;
      if (Math.abs(deltaX) < EPSILON && Math.abs(deltaY) < EPSILON) {
        if (node.offsetX !== targetX || node.offsetY !== targetY) {
          node.offsetX = targetX;
          node.offsetY = targetY;
          node.container.x = node.baseX + targetX;
          node.container.y = node.baseY + targetY;
        }
        continue;
      }

      node.offsetX += deltaX * this.opts.ease;
      node.offsetY += deltaY * this.opts.ease;
      node.container.x = node.baseX + node.offsetX;
      node.container.y = node.baseY + node.offsetY;
      maxDelta = Math.max(maxDelta, Math.abs(deltaX), Math.abs(deltaY));
    }

    if (maxDelta < EPSILON) this.settled = true;
  }
}
