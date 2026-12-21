import { BUILDINGS, GRID } from '../config';
import type { Building, GameState } from '../state';

// Lookup tables derived from the building list. They are never saved: any code
// that adds, moves, removes or wrecks a building calls `touch`.

export const N = GRID.size + GRID.pad * 2;
export const cellOf = (x: number, y: number) => (y + GRID.pad) * N + (x + GRID.pad);
export const cellX = (c: number) => (c % N) - GRID.pad;
export const cellY = (c: number) => Math.floor(c / N) - GRID.pad;

export interface Lookup {
  rev: number;
  byId: Map<number, Building>;
  at: (Building | null)[];
}

const lookups = new WeakMap<GameState, Lookup>();
const revs = new WeakMap<GameState, number>();

export const revOf = (s: GameState) => revs.get(s) ?? 0;
export const touch = (s: GameState) => void revs.set(s, revOf(s) + 1);

export function lookup(s: GameState): Lookup {
  const rev = revOf(s);
  let l = lookups.get(s);
  if (l && l.rev === rev) return l;
  l = { rev, byId: new Map(), at: new Array(N * N).fill(null) };
  for (const b of s.buildings) {
    l.byId.set(b.id, b);
    const size = BUILDINGS[b.kind].size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) l.at[cellOf(b.x + i, b.y + j)] = b;
  }
  lookups.set(s, l);
  return l;
}

export function buildingAt(s: GameState, x: number, y: number): Building | null {
  if (x < 0 || y < 0 || x >= GRID.size || y >= GRID.size) return null;
  return lookup(s).at[cellOf(x, y)];
}

export const isSolid = (b: Building | null) => !!b && !b.rubble && !BUILDINGS[b.kind].walkable;

/** Inclusive tile bounds of the land that can be built on. */
export function land(s: GameState): { min: number; max: number } {
  const half = GRID.startUnlocked / 2 + s.ring;
  const mid = GRID.size / 2;
  return { min: mid - half, max: mid + half - 1 };
}
export const onLand = (s: GameState, x: number, y: number) => {
  const { min, max } = land(s);
  return x >= min && x <= max && y >= min && y <= max;
};
export const centre = (b: Building) => {
  const h = BUILDINGS[b.kind].size / 2;
  return { x: b.x + h, y: b.y + h };
};
