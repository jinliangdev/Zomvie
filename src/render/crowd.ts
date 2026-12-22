import { GRID } from '../config';
import { isTurret, type GameState, type Survivor } from '../state';
import { jobOf } from '../sim/economy';
import { buildingAt, centre, isSolid } from '../sim/grid';

export interface Walker { x: number; y: number; path: { x: number; y: number }[]; wait: number; left: boolean; step: number; onPost: boolean }

const free = (s: GameState, x: number, y: number) =>
  x >= 0 && y >= 0 && x < GRID.size && y < GRID.size && !isSolid(buildingAt(s, x, y));

/** Breadth-first walk between two open tiles; empty if there is no way. */
function route(s: GameState, from: { x: number; y: number }, to: { x: number; y: number }) {
  const n = GRID.size;
  const start = Math.floor(from.y) * n + Math.floor(from.x);
  const goal = Math.floor(to.y) * n + Math.floor(to.x);
  const prev = new Int16Array(n * n).fill(-1);
  prev[start] = start;
  const queue = [start];
  for (let q = 0; q < queue.length && prev[goal] < 0; q++) {
    const c = queue[q];
    const x = c % n;
    const y = (c - x) / n;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (y + dy) * n + x + dx;
      if (!free(s, x + dx, y + dy) || prev[k] >= 0) continue;
      prev[k] = c;
      queue.push(k);
    }
  }
  if (prev[goal] < 0) return [];
  const out: { x: number; y: number }[] = [];
  for (let c = goal; c !== start; c = prev[c]) out.push({ x: (c % n) + 0.3 + Math.random() * 0.4, y: Math.floor(c / n) + 0.3 + Math.random() * 0.4 });
  return out.reverse();
}

/** Where survivors appear on the map. Purely for show, so it is neither simulated nor saved. */
export class Crowd {
  walkers = new Map<number, Walker>();

  private besides(s: GameState, x: number, y: number, size: number): { x: number; y: number } | null {
    const spots: { x: number; y: number }[] = [];
    for (let j = -1; j <= size; j++) for (let i = -1; i <= size; i++) {
      if (free(s, x + i, y + j)) spots.push({ x: x + i + 0.5, y: y + j + 0.5 });
    }
    return spots.length ? spots[Math.floor(Math.random() * spots.length)] : null;
  }

  update(s: GameState, dt: number) {
    const hq = s.buildings[0];
    for (const id of this.walkers.keys()) if (!s.survivors.some((p) => p.id === id)) this.walkers.delete(id);
    for (const p of s.survivors) {
      let w = this.walkers.get(p.id);
      if (!w) {
        const at = this.besides(s, hq.x, hq.y, 2) ?? { x: hq.x + 1, y: hq.y + 2.2 };
        w = { ...at, path: [], wait: Math.random() * 2, left: false, step: 0, onPost: false };
        this.walkers.set(p.id, w);
      }
      const job = jobOf(s, p);
      w.onPost = s.phase === 'night' && !!job && isTurret(job.kind);
      if (w.onPost) {
        const c = centre(job!);
        w.x = c.x; w.y = c.y - 0.1; w.path = [];
        continue;
      }
      if (!free(s, Math.floor(w.x), Math.floor(w.y))) {
        // A building went up on top of them, or they just left a turret.
        const out = this.besides(s, Math.floor(w.x), Math.floor(w.y), 1) ?? this.besides(s, hq.x, hq.y, 2);
        if (out) { w.x = out.x; w.y = out.y; }
        w.path = [];
      }
      if (w.path.length) {
        const t = w.path[0];
        const dx = t.x - w.x;
        const dy = t.y - w.y;
        const d = Math.hypot(dx, dy);
        const v = (s.phase === 'night' ? 1.8 : 1.1) * dt;
        w.step += v * 5;
        if (Math.abs(dx) > 0.05) w.left = dx < 0;
        if (d <= v) { w.x = t.x; w.y = t.y; w.path.shift(); }
        else { w.x += (dx / d) * v; w.y += (dy / d) * v; }
        if (w.path.length && !free(s, Math.floor(w.path[0].x), Math.floor(w.path[0].y))) w.path = [];
        continue;
      }
      w.step = 0;
      w.wait -= dt;
      if (w.wait > 0) continue;
      const goal = this.pick(s, p);
      w.wait = goal ? 1.5 + Math.random() * 4 : 3;
      if (goal) w.path = route(s, w, goal);
    }
  }

  private pick(s: GameState, p: Survivor) {
    const job = jobOf(s, p);
    const hq = s.buildings[0];
    if (s.phase === 'night' || p.injured > 0 || !job || Math.random() < 0.25) return this.besides(s, hq.x, hq.y, 2);
    return this.besides(s, job.x, job.y, 1);
  }
}
