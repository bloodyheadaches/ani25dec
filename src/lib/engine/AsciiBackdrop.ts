const CHARSET = ['.', '.', '.', ':', ';', '+', '*', '=', '%', '#'] as const; // weighted toward sparse/light
const CELL_SIZE = 15;
const FONT = `${CELL_SIZE - 6}px 'JetBrains Mono', ui-monospace, monospace`;
const GLYPH_COLOR = '61, 220, 132';
const BASE_ALPHA_MIN = 0.025;
const BASE_ALPHA_MAX = 0.20;
const GLOW_RADIUS = 150;
const GLOW_ALPHA_MAX = 0.85;

interface Cell {
  char: string;
  baseAlpha: number;
}

interface Box {
  colStart: number;
  colEnd: number;
  rowStart: number;
  rowEnd: number;
}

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

export class AsciiBackdrop {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private cells: Cell[] = [];
  private cols = 0;
  private rows = 0;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  private pointer: { x: number; y: number } | null = null;
  private lastGlowBox: Box | null = null;
  private lastRenderedPointer: { x: number; y: number } | null = null;
  private rafId = 0;
  private frameScheduled = false;
  private resizeObserver: ResizeObserver;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);

    window.addEventListener('pointermove', this.onPointerMove);
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
    document.addEventListener('mouseleave', this.onPointerLeave);

    this.resize();
  }

  private resize() {
    const parent = this.canvas.parentElement;
    const width = parent?.clientWidth ?? window.innerWidth;
    const height = parent?.clientHeight ?? window.innerHeight;

    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.cols = Math.ceil(width / CELL_SIZE) + 1;
    this.rows = Math.ceil(height / CELL_SIZE) + 1;

    const rand = mulberry32(1225);
    this.cells = new Array(this.cols * this.rows);
    for (let i = 0; i < this.cells.length; i++) {
      this.cells[i] = {
        char: CHARSET[Math.floor(rand() * CHARSET.length)],
        baseAlpha: BASE_ALPHA_MIN + rand() * (BASE_ALPHA_MAX - BASE_ALPHA_MIN)
      };
    }

    this.ctx.font = FONT;
    this.ctx.textBaseline = 'middle';
    this.ctx.textAlign = 'center';
    this.drawAll();
    this.lastGlowBox = null;
    this.lastRenderedPointer = null;
    this.schedule();
  }

  private cellAt(col: number, row: number): Cell | undefined {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return undefined;
    return this.cells[row * this.cols + col];
  }

  private drawCell(col: number, row: number, alpha: number) {
    const cell = this.cellAt(col, row);
    if (!cell) return;
    const x = col * CELL_SIZE + CELL_SIZE / 2;
    const y = row * CELL_SIZE + CELL_SIZE / 2;
    this.ctx.clearRect(col * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE);
    this.ctx.fillStyle = `rgba(${GLYPH_COLOR}, ${alpha.toFixed(3)})`;
    this.ctx.fillText(cell.char, x, y);
  }

  private drawAll() {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        this.drawCell(col, row, this.cellAt(col, row)!.baseAlpha);
      }
    }
  }

  private resetBox(box: Box) {
    for (let row = box.rowStart; row <= box.rowEnd; row++) {
      for (let col = box.colStart; col <= box.colEnd; col++) {
        const cell = this.cellAt(col, row);
        if (cell) this.drawCell(col, row, cell.baseAlpha);
      }
    }
  }

  private boxAroundPointer(x: number, y: number): Box {
    return {
      colStart: Math.max(0, Math.floor((x - GLOW_RADIUS) / CELL_SIZE)),
      colEnd: Math.min(this.cols - 1, Math.ceil((x + GLOW_RADIUS) / CELL_SIZE)),
      rowStart: Math.max(0, Math.floor((y - GLOW_RADIUS) / CELL_SIZE)),
      rowEnd: Math.min(this.rows - 1, Math.ceil((y + GLOW_RADIUS) / CELL_SIZE))
    };
  }

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.schedule();
  };

  private onPointerLeave = () => {
    this.pointer = null;
    this.schedule();
  };

  private schedule() {
    if (this.frameScheduled) return;
    this.frameScheduled = true;
    this.rafId = requestAnimationFrame(() => {
      this.frameScheduled = false;
      this.render();
    });
  }

  private render() {
    if (!this.pointer) {
      this.lastRenderedPointer = null;
      if (this.lastGlowBox) {
        this.resetBox(this.lastGlowBox);
        this.lastGlowBox = null;
      }
      return;
    }

    const { x, y } = this.pointer;

    const last = this.lastRenderedPointer;
    if (last && Math.abs(last.x - x) < 0.5 && Math.abs(last.y - y) < 0.5) return;
    this.lastRenderedPointer = { x, y };

    const box = this.boxAroundPointer(x, y);

    if (this.lastGlowBox) this.resetBox(this.lastGlowBox);

    for (let row = box.rowStart; row <= box.rowEnd; row++) {
      for (let col = box.colStart; col <= box.colEnd; col++) {
        const cell = this.cellAt(col, row);
        if (!cell) continue;
        const cx = col * CELL_SIZE + CELL_SIZE / 2;
        const cy = row * CELL_SIZE + CELL_SIZE / 2;
        const dist = Math.hypot(cx - x, cy - y);
        if (dist > GLOW_RADIUS) {
          this.drawCell(col, row, cell.baseAlpha);
          continue;
        }
        const glow = (1 - dist / GLOW_RADIUS) * GLOW_ALPHA_MAX;
        this.drawCell(col, row, Math.max(cell.baseAlpha, glow));
      }
    }

    this.lastGlowBox = box;
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    window.removeEventListener('pointermove', this.onPointerMove);
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
    document.removeEventListener('mouseleave', this.onPointerLeave);
  }
}
