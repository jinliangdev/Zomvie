import { GRID } from '../config';

/** World units are tiles. `zoom` is CSS pixels per tile. */
export class Camera {
  x = GRID.size / 2;
  y = GRID.size / 2;
  zoom = 30;
  w = 1;
  h = 1;

  get minZoom() { return Math.min(this.w, this.h) / (GRID.size + 5); }
  readonly maxZoom = 90;

  resize(w: number, h: number) { this.w = w; this.h = h; this.clamp(); }

  /** Shows the given square of land with a margin. */
  frame(min: number, max: number, margin = 1.6) {
    const span = max - min + 1 + margin * 2;
    this.x = this.y = (min + max + 1) / 2;
    this.zoom = Math.min(this.w, this.h * 1.02) / span;
    this.clamp();
  }

  clamp() {
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom));
    this.x = Math.max(-1, Math.min(GRID.size + 1, this.x));
    this.y = Math.max(-1, Math.min(GRID.size + 1, this.y));
  }

  toWorld(sx: number, sy: number) {
    return { x: this.x + (sx - this.w / 2) / this.zoom, y: this.y + (sy - this.h / 2) / this.zoom };
  }
  toScreen(x: number, y: number) {
    return { x: (x - this.x) * this.zoom + this.w / 2, y: (y - this.y) * this.zoom + this.h / 2 };
  }

  /** Zooms while keeping the point under the finger or cursor in place. */
  zoomAt(sx: number, sy: number, factor: number) {
    const p = this.toWorld(sx, sy);
    this.zoom *= factor;
    this.clamp();
    const q = this.toWorld(sx, sy);
    this.x += p.x - q.x;
    this.y += p.y - q.y;
    this.clamp();
  }
  pan(dx: number, dy: number) {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }
}
