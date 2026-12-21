import { BUILDINGS, COSTS, GRID, HOUSING, type BuildingKind } from '../config';
import {
  buildCost, canAfford, housing, isUnlocked, makeBuilding, maxHp, pay, upgradeCost, type Building, type Cost, type GameState,
} from '../state';
import { emit } from './events';
import { buildingAt, centre, land, onLand, touch } from './grid';
import { fillFromIdle } from './survivors';

/** `null` means allowed; otherwise the reason, ready to show to the player. */
export type Refusal = string | null;

const LOCKED = 'Building is locked at night';
const short = (s: GameState, c: Cost): Refusal => {
  if (s.res.scrap < c.scrap) return `Needs ${Math.ceil(c.scrap - s.res.scrap)} more scrap`;
  if (s.res.parts < c.parts) return `Needs ${Math.ceil(c.parts - s.res.parts)} more parts`;
  return null;
};

function spotRefusal(s: GameState, x: number, y: number, ignore?: Building): Refusal {
  if (x < 0 || y < 0 || x >= GRID.size || y >= GRID.size) return 'Outside the map';
  if (!onLand(s, x, y)) return 'Expand your land first';
  const there = buildingAt(s, x, y);
  if (there && there !== ignore) return there.rubble ? 'Rubble in the way' : 'Something is already here';
  return null;
}

export function placeRefusal(s: GameState, kind: BuildingKind, x: number, y: number): Refusal {
  if (s.phase === 'night') return LOCKED;
  if (!isUnlocked(s, kind)) return `Opens on night ${BUILDINGS[kind].unlock}`;
  return spotRefusal(s, x, y) ?? short(s, buildCost(s, kind));
}

export function place(s: GameState, kind: BuildingKind, x: number, y: number): Building | null {
  if (placeRefusal(s, kind, x, y)) return null;
  const c = buildCost(s, kind);
  pay(s, c);
  const b = makeBuilding(s, kind, x, y);
  b.spentScrap = c.scrap;
  b.spentParts = c.parts;
  s.buildings.push(b);
  s.ghosts = s.ghosts.filter((g) => g.x !== x || g.y !== y);
  touch(s);
  // Production jobs fill themselves; guarding is a choice.
  if (BUILDINGS[kind].output) fillFromIdle(s, b);
  emit(s, { t: 'built', kind, x: x + 0.5, y: y + 0.5 });
  return b;
}

export function upgradeRefusal(s: GameState, b: Building): Refusal {
  if (s.phase === 'night') return LOCKED;
  if (b.rubble) return 'Rebuild it first';
  if (b.level >= COSTS.maxLevel) return 'Already at the top level';
  return short(s, upgradeCost(b));
}

export function upgrade(s: GameState, b: Building): boolean {
  if (upgradeRefusal(s, b)) return false;
  const c = upgradeCost(b);
  const share = b.hp / maxHp(s, b);
  pay(s, c);
  b.spentScrap += c.scrap;
  b.spentParts += c.parts;
  b.level++;
  b.hp = maxHp(s, b) * share;
  touch(s);
  const m = centre(b);
  emit(s, { t: 'upgraded', x: m.x, y: m.y, level: b.level });
  return true;
}

export function moveRefusal(s: GameState, b: Building, x: number, y: number): Refusal {
  if (s.phase === 'night') return LOCKED;
  if (b.kind === 'hq') return 'The HQ stays where it is';
  if (b.rubble) return 'Rebuild it first';
  return spotRefusal(s, x, y, b);
}

export function move(s: GameState, b: Building, x: number, y: number): boolean {
  if (moveRefusal(s, b, x, y)) return false;
  b.x = x;
  b.y = y;
  touch(s);
  emit(s, { t: 'built', kind: b.kind, x: x + 0.5, y: y + 0.5 });
  return true;
}

export const refund = (b: Building): Cost => {
  const k = COSTS.sellRefund * (b.rubble ? 1 - COSTS.rubbleShare : 1);
  return { scrap: Math.floor(b.spentScrap * k), parts: Math.floor(b.spentParts * k) };
};

export function sellRefusal(s: GameState, b: Building): Refusal {
  if (s.phase === 'night') return LOCKED;
  if (b.kind === 'hq') return 'You cannot sell the HQ';
  if (b.kind === 'bunkhouse' && !b.rubble && housing(s) - HOUSING.bunkhouse - (b.level - 1) < s.survivors.length) {
    return 'People sleep here';
  }
  return null;
}

export function sell(s: GameState, b: Building): boolean {
  if (sellRefusal(s, b)) return false;
  const r = refund(b);
  // Refunds may go over the storage limit; selling never throws scrap away.
  s.res.scrap += r.scrap;
  s.res.parts += r.parts;
  s.buildings.splice(s.buildings.indexOf(b), 1);
  for (const p of s.survivors) if (p.job === b.id) p.job = null;
  touch(s);
  emit(s, { t: 'gain', res: 'scrap', amount: r.scrap, x: b.x + 0.5, y: b.y + 0.5 });
  return true;
}

// ---- repairs --------------------------------------------------------------

/** Scrap to bring one building back to full health, or to rebuild its rubble. */
export function fixCost(s: GameState, b: Building): number {
  const worth = Math.max(b.spentScrap, BUILDINGS[b.kind].scrap);
  if (b.rubble) return Math.ceil(worth * COSTS.rubbleShare);
  const missing = 1 - b.hp / maxHp(s, b);
  return missing < 0.005 ? 0 : Math.ceil(worth * COSTS.repairShare * missing);
}

export function fixRefusal(s: GameState, b: Building): Refusal {
  const c = fixCost(s, b);
  if (!c) return 'Nothing to repair';
  if (b.rubble && s.phase === 'night') return 'Rebuild by day';
  return short(s, { scrap: c, parts: 0 });
}

export function fix(s: GameState, b: Building): boolean {
  if (fixRefusal(s, b)) return false;
  s.res.scrap -= fixCost(s, b);
  b.rubble = false;
  b.hp = maxHp(s, b);
  touch(s);
  emit(s, { t: 'built', kind: b.kind, x: centre(b).x, y: centre(b).y });
  return true;
}

export const fixable = (s: GameState) => s.buildings.filter((b) => fixCost(s, b) > 0 && !(b.rubble && s.phase === 'night'));
export const fixAllCost = (s: GameState) => fixable(s).reduce((n, b) => n + fixCost(s, b), 0);

/** Repairs as much as the scrap allows, turrets first. Returns how many were fixed. */
export function fixAll(s: GameState): number {
  const order = fixable(s).sort((a, b) => Number(!!BUILDINGS[b.kind].turret) - Number(!!BUILDINGS[a.kind].turret));
  return order.reduce((n, b) => n + (fix(s, b) ? 1 : 0), 0);
}

// ---- land -----------------------------------------------------------------

export const expandCost = (s: GameState): number | null => GRID.ringCosts[s.ring] ?? null;
export function expandRefusal(s: GameState): Refusal {
  const c = expandCost(s);
  if (c === null) return 'You hold the whole block';
  if (s.phase === 'night') return LOCKED;
  return short(s, { scrap: c, parts: 0 });
}
export function expand(s: GameState): boolean {
  if (expandRefusal(s)) return false;
  s.res.scrap -= expandCost(s)!;
  s.ring++;
  const { min, max } = land(s);
  emit(s, { t: 'built', kind: 'hq', x: (min + max + 1) / 2, y: (min + max + 1) / 2 });
  return true;
}

// ---- blueprint and autopilot ----------------------------------------------

/** Buys planned buildings in order for as long as the scrap lasts. */
export function buildGhosts(s: GameState): number {
  let n = 0;
  for (const g of [...s.ghosts]) {
    const there = buildingAt(s, g.x, g.y);
    if (there) { s.ghosts = s.ghosts.filter((q) => q !== g); continue; }
    if (place(s, g.kind, g.x, g.y)) n++;
  }
  return n;
}

export function saveBlueprint(s: GameState) {
  s.meta.blueprint = s.buildings.filter((b) => b.kind !== 'hq').map(({ kind, x, y }) => ({ kind, x, y }));
}

export function autopilot(s: GameState): boolean {
  let best: Building | null = null;
  for (const b of s.buildings) {
    if (b.rubble || b.level >= COSTS.maxLevel || !canAfford(s, upgradeCost(b))) continue;
    if (!best || upgradeCost(b).scrap < upgradeCost(best).scrap) best = b;
  }
  return !!best && upgrade(s, best);
}
