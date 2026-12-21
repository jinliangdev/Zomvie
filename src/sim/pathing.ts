import { BUILDINGS, GRID, PATH } from '../config';
import type { GameState } from '../state';
import { N, cellOf, cellX, cellY, isSolid, lookup, revOf } from './grid';

/** `next[c]` is the neighbouring cell to walk to; -1 at a goal. */
export interface Field { dist: Float32Array; next: Int16Array }

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Tiles' worth of detour a zombie accepts before chewing through instead. */
export function solidCost(hp: number, dmgMult: number): number {
  return Math.min(PATH.solidMax, PATH.solidBase + hp / (PATH.hpPerTile * dmgMult));
}

/** Dijkstra outwards from the goal cells over the whole grid. */
export function computeField(enter: Float32Array, goals: number[]): Field {
  const size = N * N;
  const dist = new Float32Array(size).fill(Infinity);
  const next = new Int16Array(size).fill(-1);
  // Binary heap of [priority, cell], stale entries skipped on pop.
  const hp: number[] = [];
  const hc: number[] = [];
  const push = (p: number, c: number) => {
    let i = hp.length;
    hp.push(p); hc.push(c);
    while (i > 0) {
      const u = (i - 1) >> 1;
      if (hp[u] <= p) break;
      hp[i] = hp[u]; hc[i] = hc[u]; i = u;
    }
    hp[i] = p; hc[i] = c;
  };
  for (const g of goals) { dist[g] = 0; push(0, g); }
  while (hp.length) {
    const p = hp[0];
    const c = hc[0];
    const lp = hp.pop()!;
    const lc = hc.pop()!;
    if (hp.length) {
      let i = 0;
      for (;;) {
        let k = i * 2 + 1;
        if (k >= hp.length) break;
        if (k + 1 < hp.length && hp[k + 1] < hp[k]) k++;
        if (hp[k] >= lp) break;
        hp[i] = hp[k]; hc[i] = hc[k]; i = k;
      }
      hp[i] = lp; hc[i] = lc;
    }
    if (p > dist[c]) continue;
    const cx = c % N;
    const cy = (c - cx) / N;
    const leave = enter[c]; // price of stepping into c from a neighbour
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS[d][0];
      const ny = cy + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = ny * N + nx;
      if (d >= 4) {
        // No cutting corners, and no diagonal steps in or out of a building.
        if (enter[c] > 0 || enter[n] > 0 || enter[cy * N + nx] > 0 || enter[ny * N + cx] > 0) continue;
      }
      const nd = p + (d < 4 ? 1 : Math.SQRT2) + leave;
      if (nd < dist[n] - 1e-4) { dist[n] = nd; next[n] = c; push(nd, n); }
    }
  }
  return { dist, next };
}

interface Cached { rev: number; t: number; hpDirty: boolean; main: Field; walls: Field | null; hasWalls: boolean }
const cache = new WeakMap<GameState, Cached>();

function enterCosts(s: GameState): Float32Array {
  const enter = new Float32Array(N * N);
  for (const b of s.buildings) {
    if (!isSolid(b)) continue;
    const c = solidCost(b.hp, s.horde.dmgMult);
    const size = BUILDINGS[b.kind].size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) enter[cellOf(b.x + i, b.y + j)] = c;
  }
  return enter;
}

/** Marks that damage changed how attractive breaking through is. */
export function damagePaths(s: GameState) {
  const c = cache.get(s);
  if (c) c.hpDirty = true;
}

function fields(s: GameState): Cached {
  const rev = revOf(s);
  let c = cache.get(s);
  if (c && c.rev === rev && !(c.hpDirty && s.time - c.t > PATH.refresh)) return c;
  const enter = enterCosts(s);
  const hq: number[] = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) hq.push(cellOf(GRID.hqX + i, GRID.hqY + j));
  for (const g of hq) enter[g] = 0;
  const main = computeField(enter, hq);
  const walls = s.buildings.filter((b) => b.kind === 'wall' && !b.rubble).map((b) => cellOf(b.x, b.y));
  let wallField: Field | null = null;
  if (walls.length && s.zombies.some((z) => z.kind === 'brute' && z.wallsLeft > 0)) {
    const e2 = enter.slice();
    for (const w of walls) e2[w] = 0;
    wallField = computeField(e2, walls);
  }
  c = { rev, t: s.time, hpDirty: false, main, walls: wallField, hasWalls: walls.length > 0 };
  cache.set(s, c);
  return c;
}

/** Shared route to the HQ. */
export const mainField = (s: GameState) => fields(s).main;

/** Shared route to the nearest wall for brutes, or the main one if there is none. */
export function bruteField(s: GameState): Field {
  let c = fields(s);
  if (!c.walls && c.hasWalls) {
    cache.delete(s);
    c = fields(s);
  }
  return c.walls ?? c.main;
}

/** The tiles a zombie entering at (x, y) would walk, for previews and tests. */
export function trace(s: GameState, x: number, y: number): { x: number; y: number }[] {
  const { next } = mainField(s);
  const out: { x: number; y: number }[] = [];
  let c = cellOf(x, y);
  for (let i = 0; i < N * N && c >= 0; i++) {
    out.push({ x: cellX(c), y: cellY(c) });
    c = next[c];
  }
  return out;
}

export const solidAt = (s: GameState, cell: number) => isSolid(lookup(s).at[cell]);
