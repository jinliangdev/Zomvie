import {
  BUILDINGS, DAY, SURVIVORS, TRAIT_FX, WORKSHOP_SCRAP, type Res, type Skill,
} from '../config';
import { caps, gain, legacyMult, levelMult, type Building, type GameState, type Survivor } from '../state';
import { emit } from './events';
import { lookup } from './grid';

export const eats = (p: Survivor) => SURVIVORS.eat * (p.trait === 'lightEater' ? TRAIT_FX.lightEater : 1);

/** How well a survivor does a production job, before building level and global bonuses. */
export function workRate(p: Survivor, b: Pick<Building, 'kind'>): number {
  const skill = BUILDINGS[b.kind].skill;
  if (!skill) return 0;
  let k = 1 + SURVIVORS.skillBonus * p.skills[skill];
  if (p.trait === 'hardWorker') k *= TRAIT_FX.hardWorker;
  if (p.trait === 'clumsy') k *= TRAIT_FX.clumsy;
  if (p.trait === 'tinkerer' && b.kind === 'workshop') k *= TRAIT_FX.tinkerer;
  return k;
}

export function jobOf(s: GameState, p: Survivor): Building | null {
  if (p.job === null || p.injured > 0) return null;
  const b = lookup(s).byId.get(p.job);
  return b && !b.rubble ? b : null;
}

export const crew = (s: GameState, b: Building) => s.survivors.filter((p) => p.job === b.id);
export const isStaffed = (s: GameState, kind: Building['kind']) =>
  s.survivors.some((p) => jobOf(s, p)?.kind === kind);

export interface Rates { scrap: number; food: number; parts: number; eaten: number; starving: boolean }

/** Net change per second. `night` applies the night penalty, `starved` the empty-larder one. */
export function rates(s: GameState, night = s.phase === 'night', starved = s.res.food <= 0): Rates {
  let mult = legacyMult(s);
  if (s.survivors.some((p) => p.trait === 'leader' && p.injured <= 0)) mult *= 1 + TRAIT_FX.leader;
  let scrap = 0;
  let food = 0;
  let parts = 0;
  let eaten = 0;
  for (const p of s.survivors) {
    eaten += eats(p);
    const b = jobOf(s, p);
    if (!b) {
      if (p.injured <= 0) scrap += SURVIVORS.scavenge * mult * (night && p.trait !== 'nightOwl' ? DAY.nightProduction : 1);
      continue;
    }
    const out = BUILDINGS[b.kind].output;
    if (!out) continue;
    const time = night && p.trait !== 'nightOwl' ? DAY.nightProduction : 1;
    const amount = out * workRate(p, b) * levelMult(b.level) * mult * time;
    if (b.kind === 'scrapyard') scrap += amount;
    else if (b.kind === 'farm') food += amount;
    else if (b.kind === 'workshop') {
      parts += amount;
      scrap -= WORKSHOP_SCRAP * time * levelMult(b.level);
    }
  }
  const starving = starved && food < eaten;
  if (starving) {
    // Half of everything made. Food made is still eaten first.
    food *= SURVIVORS.starveFactor;
    scrap *= SURVIVORS.starveFactor;
    parts *= SURVIVORS.starveFactor;
  }
  return { scrap, food: food - eaten, parts, eaten, starving };
}

/** What one workplace makes per second right now, for its panel and the floating numbers. */
export function buildingRate(s: GameState, b: Building): number {
  const with_ = rates(s);
  const without = rates({ ...s, survivors: s.survivors.map((p) => (p.job === b.id ? { ...p, job: null, injured: 1 } : p)) });
  const key = b.kind === 'farm' ? 'food' : b.kind === 'workshop' ? 'parts' : 'scrap';
  return with_[key] - without[key];
}

export function tickEconomy(s: GameState, dt: number) {
  const r = rates(s);
  const cap = caps(s);
  // A workshop with no scrap to feed it, or nowhere to put parts, simply waits.
  const idleShop = r.parts > 0 && (s.res.parts >= cap.parts || (r.scrap < 0 && s.res.scrap <= 0));
  if (idleShop) {
    let used = 0;
    for (const p of s.survivors) {
      const b = jobOf(s, p);
      if (b?.kind !== 'workshop') continue;
      const time = s.phase === 'night' && p.trait !== 'nightOwl' ? DAY.nightProduction : 1;
      used += WORKSHOP_SCRAP * time * levelMult(b.level) * (r.starving ? SURVIVORS.starveFactor : 1);
    }
    r.scrap += used;
    r.parts = 0;
  }
  gain(s, 'scrap', r.scrap * dt, cap.scrap);
  gain(s, 'food', r.food * dt, cap.food);
  gain(s, 'parts', r.parts * dt, cap.parts);
  for (const p of s.survivors) {
    const b = jobOf(s, p);
    if (b) train(s, p, BUILDINGS[b.kind].skill!, dt * (BUILDINGS[b.kind].turret && s.phase === 'day' ? SURVIVORS.guardDayXp : 1));
  }
}

export const xpNeeded = (level: number) => SURVIVORS.xpBase * Math.pow(SURVIVORS.xpGrowth, level - 1);

export function train(s: GameState, p: Survivor, skill: Skill, seconds: number) {
  if (p.skills[skill] >= SURVIVORS.maxSkill) return;
  const k = p.trait === 'fastLearner' || p.trait === 'clumsy' ? TRAIT_FX.learn : 1;
  p.xp[skill] += seconds * k;
  const need = xpNeeded(p.skills[skill]);
  if (p.xp[skill] >= need) {
    p.xp[skill] -= need;
    p.skills[skill]++;
    emit(s, { t: 'levelUp', name: p.name, skill, level: p.skills[skill] });
  }
}

export function award(s: GameState, r: Res, amount: number, x: number, y: number) {
  gain(s, r, amount, caps(s)[r]);
  emit(s, { t: 'gain', res: r, amount, x, y });
}
