import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { CursorGravity } from './CursorGravity';
import { getDitheredTexture } from './ditherProcessor';
import { generateTreeLayout, type TreeSlot } from './treeShape';
import type { PhotoManifest, PhotoRecord, TreeEngineEvents } from './types';
import { assetUrl } from './url';
import { VideoThumbManager, type VideoThumb } from './VideoThumbs';
import { Viewport } from './Viewport';

const TRUNK_COLOR = 0x5a3b22;
const STAR_COLOR = 0xffd866;
const HIGHLIGHT_COLOR = 0x8cffb0;

interface PhotoNode {
  container: Container;
  sprite: Sprite;
  highlight: Graphics;
  photo: PhotoRecord;
  slot: TreeSlot;
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
}

export class TreeEngine {
  readonly app: Application;
  private readonly world: Container;
  private readonly photosLayer: Container;
  private viewport!: Viewport;
  private cursorGravity!: CursorGravity;
  private videoThumbs!: VideoThumbManager;
  private videoThumbCache = new Map<string, Promise<VideoThumb>>();
  private nodes: PhotoNode[] = [];
  private events: TreeEngineEvents;
  private resizeObserver?: ResizeObserver;

  private constructor(app: Application, events: TreeEngineEvents) {
    this.app = app;
    this.events = events;
    this.world = new Container();
    this.photosLayer = new Container();
    this.world.addChild(this.photosLayer);
    this.app.stage.addChild(this.world);
  }

  static async mount(canvasHost: HTMLElement, events: TreeEngineEvents): Promise<TreeEngine> {
    const app = new Application();
    await app.init({
      resizeTo: canvasHost,
      backgroundAlpha: 0,
      antialias: false, // keep the pixel/dithered look crisp, not smoothed
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true
    });
    canvasHost.appendChild(app.canvas as HTMLCanvasElement);

    const engine = new TreeEngine(app, events);
    engine.viewport = new Viewport(app, engine.world, { minScale: 0.3, maxScale: 5 });
    engine.cursorGravity = new CursorGravity(app.canvas as HTMLCanvasElement, engine.viewport);
    app.ticker.add(() => engine.cursorGravity.update());
    engine.videoThumbs = new VideoThumbManager({
      getScreenSize: () => ({ width: app.screen.width, height: app.screen.height }),
      worldToScreen: (x, y) => engine.viewport.worldToScreen(x, y),
      getScale: () => engine.viewport.scale
    });
    return engine;
  }

  async build(manifest: PhotoManifest, options: { cellSize?: number } = {}) {
    const photos = manifest.photos.length > 0 ? manifest.photos : [];
    const layout = generateTreeLayout({ cellSize: options.cellSize ?? 46 });

    const foliageSlots = layout.slots.filter((s) => s.role === 'foliage');
    const otherSlots = layout.slots.filter((s) => s.role !== 'foliage');

    for (const slot of otherSlots) {
      this.photosLayer.addChild(this.buildDecorativeSlot(slot));
    }

    if (photos.length === 0) {
      for (const slot of foliageSlots) {
        this.photosLayer.addChild(this.buildPlaceholderSlot(slot));
      }
      this.events.onProgress(1, 1);
      this.finishBuild(layout.width, layout.height);
      this.events.onReady();
      return;
    }

    let loaded = 0;
    const total = foliageSlots.length;

    const order = foliageSlots.map((_, i) => i);
    let seed = 99991;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    const BATCH_SIZE = 12;
    for (let start = 0; start < order.length; start += BATCH_SIZE) {
      const batch = order.slice(start, start + BATCH_SIZE);
      await Promise.all(
        batch.map(async (slotIndex) => {
          const slot = foliageSlots[slotIndex];
          const photo = photos[slotIndex % photos.length];
          try {
            const node = await this.buildPhotoNode(slot, photo);
            this.photosLayer.addChild(node.container);
            this.nodes.push(node);
          } finally {
            loaded++;
            this.events.onProgress(loaded, total);
          }
        })
      );
    }

    this.cursorGravity.setNodes(this.nodes);
    this.finishBuild(layout.width, layout.height);
    this.events.onReady();
  }

  private finishBuild(worldWidth: number, worldHeight: number) {
    this.viewport.fit(worldWidth, worldHeight);
    this.app.renderer.on('resize', () => this.viewport.fit(worldWidth, worldHeight));
  }

  private async buildPhotoNode(slot: TreeSlot, photo: PhotoRecord): Promise<PhotoNode> {
    let texture!: Texture;
    let width!: number;
    let height!: number;
    let videoThumb: VideoThumb | undefined;

    if (photo.type === 'video' && photo.previewVideo) {
      try {
        videoThumb = await this.getVideoThumb(photo);
        texture = videoThumb.texture;
        width = videoThumb.width;
        height = videoThumb.height;
      } catch {
        videoThumb = undefined;
      }
    }

    if (!videoThumb) {
      const dithered = await getDitheredTexture(assetUrl(photo.thumb), { targetSize: 160, levels: 5 });
      texture = Texture.from(dithered.canvas);
      width = dithered.width;
      height = dithered.height;
    }

    const container = new Container();
    container.x = slot.x;
    container.y = slot.y;

    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    const aspect = width / height;
    const h = slot.size;
    const w = slot.size * aspect;
    sprite.width = w;
    sprite.height = h;

    const highlight = new Graphics();
    highlight.rect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4).stroke({ width: 1.5, color: HIGHLIGHT_COLOR, alpha: 0.95 });
    highlight.visible = false;

    container.addChild(sprite, highlight);

    if (photo.type === 'video') {
      const badge = buildPlayBadge(Math.min(w, h));
      container.addChild(badge);
      videoThumb?.attach(container, badge);
    }
    container.eventMode = 'static';
    container.cursor = 'pointer';
    container.hitArea = { contains: (x: number, y: number) => Math.abs(x) <= w / 2 && Math.abs(y) <= h / 2 } as any;

    container.on('pointerover', () => {
      highlight.visible = true;
      sprite.alpha = 1;
      this.events.onHover(photo);
    });
    container.on('pointerout', () => {
      highlight.visible = false;
      this.events.onHover(null);
    });
    container.on('pointertap', () => {
      if (this.viewport.wasDragged()) return;
      this.events.onSelect(photo);
    });

    return { container, sprite, highlight, photo, slot, baseX: slot.x, baseY: slot.y, offsetX: 0, offsetY: 0 };
  }

  private getVideoThumb(photo: PhotoRecord): Promise<VideoThumb> {
    let pending = this.videoThumbCache.get(photo.id);
    if (!pending) {
      pending = this.videoThumbs.create(assetUrl(photo.previewVideo!));
      this.videoThumbCache.set(photo.id, pending);
    }
    return pending;
  }


  setSuspended(suspended: boolean) {
    this.videoThumbs.setSuspended(suspended);
    if (suspended) this.app.ticker.stop();
    else this.app.ticker.start();
  }

  private buildDecorativeSlot(slot: TreeSlot): Container {
    const g = new Graphics();
    if (slot.role === 'trunk') {
      g.rect(slot.x - slot.size * 0.35, slot.y - slot.size * 0.5, slot.size * 0.7, slot.size)
        .fill({ color: TRUNK_COLOR });
    } else if (slot.role === 'star') {
      drawStar(g, slot.x, slot.y, slot.size * 0.55);
      g.fill({ color: STAR_COLOR });
    }
    return g;
  }

  private buildPlaceholderSlot(slot: TreeSlot): Graphics {
    const g = new Graphics();
    const alpha = 0.12 + slot.density * 0.18;
    g.rect(slot.x - slot.size / 2, slot.y - slot.size / 2, slot.size * 0.92, slot.size * 0.92).fill({
      color: 0x3ddc84,
      alpha
    });
    return g;
  }

  destroy() {
    this.viewport?.destroy();
    this.cursorGravity?.destroy();
    this.videoThumbs?.destroy();
    this.resizeObserver?.disconnect();
    this.app.destroy(true, { children: true, texture: true });
  }
}

function buildPlayBadge(referenceSize: number): Graphics {
  const r = Math.max(4, referenceSize * 0.22);
  const g = new Graphics();
  g.circle(0, 0, r * 1.15).fill({ color: 0x000000, alpha: 0.45 });
  const points = [-r * 0.45, -r * 0.6, -r * 0.45, r * 0.6, r * 0.7, 0];
  g.poly(points).fill({ color: 0xffffff, alpha: 0.9 });
  return g;
}

function drawStar(g: Graphics, cx: number, cy: number, r: number) {
  const points: number[] = [];
  const spikes = 5;
  const outerR = r;
  const innerR = r * 0.45;
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / spikes) * i - Math.PI / 2;
    points.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  g.poly(points);
}
