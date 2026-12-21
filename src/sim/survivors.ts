import { BUILDINGS, SURVIVORS, TRAIT_FX, type BuildingKind } from '../config';
import { housing, isTurret, newSurvivor, rand, type Building, type GameState, type Survivor } from '../state';
import { eats, isStaffed, jobOf, rates, workRate } from './economy';
import { lookup } from './grid';

export const freeSlots = (s: GameState, b: Building) =>
  b.rubble ? 0 : BUILDINGS[b.kind].slots - s.survivors.filter((p) => p.job === b.id).length;

/** Moves someone to a building, or to rest with `null`. Returns false if it is full. */
export function assign(s: GameState, personId: number, buildingId: number | null): boolean {
  const p = s.survivors.find((q) => q.id === personId);
  if (!p) return false;
  if (buildingId === null) { p.job = null; return true; }
  const b = lookup(s).byId.get(buildingId);
  if (!b || (p.job !== buildingId && freeSlots(s, b) <= 0)) return false;
  p.job = buildingId;
  return true;
}

export const guardMult = (p: Survivor) =>
  1 + SURVIVORS.guardBonus * p.skills.combat + (p.trait === 'sharpshooter' ? TRAIT_FX.sharpshooter : 0);

/** Output multiplier of a person in a job; comparable between people for one job. */
export const fitness = (p: Survivor, kind: BuildingKind) => (isTurret(kind) ? guardMult(p) : workRate(p, { kind }));

const JOBS: BuildingKind[] = ['scrapyard', 'workshop', 'gun'];
/** Prefers people who are good here and would not be missed elsewhere. */
function suitability(p: Survivor, kind: BuildingKind): number {
  let other = 0;
  for (const k of JOBS) if (BUILDINGS[k].skill !== BUILDINGS[kind].skill) other = Math.max(other, fitness(p, k));
  return fitness(p, kind) - other * 0.6;
}

/** "Best for this job": puts the most capable available person into a free slot. */
export function assignBest(s: GameState, b: Building): Survivor | null {
  if (freeSlots(s, b) <= 0) return null;
  const pool = s.survivors.filter((p) => p.injured <= 0 && p.job !== b.id && !jobOf(s, p));
  // Nobody idle: take the best person from the same kind of work or a guard post.
  const from = pool.length ? pool : s.survivors.filter((p) => p.injured <= 0 && p.job !== b.id);
  const best = from.sort((a, c) => suitability(c, b.kind) - suitability(a, b.kind))[0];
  if (!best) return null;
  best.job = b.id;
  return best;
}

/** Redistributes everyone: enough farmers first, then scrap, parts, support and guards. */
export function autoAssign(s: GameState) {
  for (const p of s.survivors) p.job = null;
  const idle = () => s.survivors.filter((p) => p.job === null && p.injured <= 0);
  const open = (kind: BuildingKind) => s.buildings
    .filter((b) => b.kind === kind && freeSlots(s, b) > 0)
    .sort((a, b) => b.level - a.level);
  const put = (kind: BuildingKind): boolean => {
    const b = open(kind)[0];
    const people = idle();
    if (!b || !people.length) return false;
    people.sort((a, c) => suitability(c, kind) - suitability(a, kind));
    people[0].job = b.id;
    return true;
  };
  const wanted = s.survivors.reduce((n, p) => n + eats(p), 0) * 0.1;
  // Nights only grow half the food, so aim for a daytime surplus.
  while (rates(s, false, false).food < wanted && put('farm'));
  put('scrapyard');
  put('scrapyard');
  const turrets = s.buildings.filter((b) => isTurret(b.kind) && !b.rubble).length;
  const goal = Math.min(turrets, Math.floor(s.survivors.length / 4));
  const guard = () => {
    const kinds = [...new Set(s.buildings.filter((b) => isTurret(b.kind)).map((b) => b.kind))];
    kinds.sort((a, b) => BUILDINGS[b].scrap - BUILDINGS[a].scrap);
    return kinds.some((k) => put(k));
  };
  // Parts are only worth the scrap while there is a use for them.
  const wantParts = s.res.parts < Math.max(30, s.night * 10);
  if (wantParts && rates(s, false, false).scrap > 2) put('workshop');
  for (let i = 0; i < goal; i++) if (!guard()) break;
  put('radio');
  if (s.survivors.some((p) => p.injured > 0)) put('clinic');
  while (put('scrapyard'));
  while (wantParts && rates(s, false, false).scrap > 5 && put('workshop'));
  while (guard());
  while (put('clinic') || put('radio') || put('workshop') || put('farm'));
}

/** Idle people walk over to a workplace that has just opened. */
export function fillFromIdle(s: GameState, b: Building) {
  while (freeSlots(s, b) > 0) {
    const idle = s.survivors.filter((p) => p.injured <= 0 && !jobOf(s, p));
    if (!idle.length) return;
    idle.sort((a, c) => suitability(c, b.kind) - suitability(a, b.kind));
    idle[0].job = b.id;
  }
}

/** Someone may arrive after a night won. Guaranteed ones who find no bed come back later. */
export function arrivals(s: GameState, night: number): { names: string[]; noBeds: boolean } {
  const names: string[] = [];
  const guaranteed = SURVIVORS.guaranteedNights.includes(night);
  const chance = SURVIVORS.arrivalChance * (isStaffed(s, 'radio') ? 2 : 1);
  const firm = s.owed + (guaranteed ? 1 : 0);
  const coming = firm + (!guaranteed && rand(s) < chance ? 1 : 0);
  s.owed = 0;
  let noBeds = false;
  for (let i = 0; i < coming; i++) {
    if (s.survivors.length < housing(s)) {
      const p = newSurvivor(s);
      s.survivors.push(p);
      names.push(p.name);
    } else {
      noBeds = true;
      if (i < firm) s.owed++;
    }
  }
  return { names, noBeds };
}

export function injure(s: GameState, b: Building): string[] {
  const hurt: string[] = [];
  for (const p of s.survivors) {
    if (p.job !== b.id) continue;
    p.job = null;
    if (p.trait === 'tough') continue;
    p.injured = SURVIVORS.injuryDays;
    hurt.push(p.name);
  }
  return hurt;
}

/** Runs at dawn. A staffed clinic heals two days' worth at once. */
export function heal(s: GameState) {
  const step = isStaffed(s, 'clinic') ? 2 : 1;
  for (const p of s.survivors) if (p.injured > 0) p.injured = Math.max(0, p.injured - step);
}
