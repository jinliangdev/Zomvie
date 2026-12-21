import { OFFLINE, PERK_FX, PRESTIGE } from '../config';
import { caps, owned, perk, perkCost, type GameState, type Meta } from '../state';
import { rates } from './economy';
import { emit } from './events';
import { beginRun } from './waves';

export const payout = (best: number) => Math.floor(Math.pow(best / PRESTIGE.divisor, PRESTIGE.power));
export const canEvacuate = (s: GameState) => s.best >= PRESTIGE.unlockNight && s.phase === 'day';
export const carrySlots = (s: GameState) => 1 + perk(s, 'carryTwo');

/** Ends the run and returns the next one. The old state is left untouched. */
export function evacuate(s: GameState, keepIds: number[]): GameState {
  const pay = payout(s.best);
  const meta: Meta = {
    ...s.meta, perks: { ...s.meta.perks }, achievements: [...s.meta.achievements],
    legacy: s.meta.legacy + pay, earned: s.meta.earned + pay, runs: s.meta.runs + 1,
  };
  const keep = s.survivors.filter((p) => keepIds.includes(p.id)).slice(0, carrySlots(s));
  const next = beginRun((Math.imul(s.seed, 48271) + 11) | 0, meta, { ...s.settings }, keep);
  checkAchievements(next);
  return next;
}

export function buyPerk(s: GameState, id: Parameters<typeof perk>[1]): boolean {
  const c = perkCost(s, id);
  if (c === null || s.meta.legacy < c) return false;
  s.meta.legacy -= c;
  s.meta.perks[id] = perk(s, id) + 1;
  return true;
}

// ---- achievements ---------------------------------------------------------

export const ACHIEVEMENTS: { id: string; name: string; text: string; done: (s: GameState) => boolean }[] = [
  { id: 'n1', name: 'First light', text: 'Clear night 1', done: (s) => s.meta.bestEver >= 1 },
  { id: 'n5', name: 'Holding on', text: 'Clear night 5', done: (s) => s.meta.bestEver >= 5 },
  { id: 'n10', name: 'Hung up on The Caller', text: 'Clear night 10', done: (s) => s.meta.bestEver >= 10 },
  { id: 'n15', name: 'The long road', text: 'Clear night 15', done: (s) => s.meta.bestEver >= 15 },
  { id: 'n20', name: 'All four sides', text: 'Clear night 20', done: (s) => s.meta.bestEver >= 20 },
  { id: 'n30', name: 'Last block standing', text: 'Clear night 30', done: (s) => s.meta.bestEver >= 30 },
  { id: 'k500', name: 'Pest control', text: 'Stop 500 zombies', done: (s) => s.meta.kills >= 500 },
  { id: 'k5000', name: 'Quiet streets', text: 'Stop 5,000 zombies', done: (s) => s.meta.kills >= 5000 },
  { id: 'p10', name: 'Full table', text: 'Have 10 survivors', done: (s) => s.survivors.length >= 10 },
  { id: 'p20', name: 'Neighbourhood', text: 'Have 20 survivors', done: (s) => s.survivors.length >= 20 },
  { id: 'maze', name: 'City planner', text: 'Own 40 walls', done: (s) => owned(s, 'wall') >= 40 },
  { id: 'l10', name: 'Top of the line', text: 'Upgrade a building to level 10', done: (s) => s.buildings.some((b) => b.level >= 10) },
  { id: 'evac', name: 'Moving day', text: 'Evacuate once', done: (s) => s.meta.runs >= 1 },
];

export function checkAchievements(s: GameState) {
  for (const a of ACHIEVEMENTS) {
    if (s.meta.achievements.includes(a.id) || !a.done(s)) continue;
    s.meta.achievements.push(a.id);
    emit(s, { t: 'achievement', id: a.id });
  }
}

// ---- time away ------------------------------------------------------------

export interface OfflineGain { seconds: number; counted: number; scrap: number; food: number; parts: number }

/** Closed form: half of day production, up to the hour limit and triple storage. Only ever adds. */
export function offlineGain(s: GameState, seconds: number): OfflineGain {
  const away = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const limit = (OFFLINE.hours + PERK_FX.longHaulHours * perk(s, 'longHaul')) * 3600;
  const counted = Math.min(away, limit);
  const r = rates(s, false);
  if (r.scrap < 0) {
    // Workshops would run out of scrap, so they only work as fast as it comes in.
    const gross = rates({ ...s, survivors: s.survivors.filter((p) => !isShop(s, p.job)) }, false);
    r.parts *= Math.max(0, gross.scrap) / Math.max(1e-6, gross.scrap - r.scrap);
    r.scrap = 0;
  }
  const cap = caps(s);
  const earn = (k: 'scrap' | 'food' | 'parts') => {
    const room = Math.max(0, cap[k] * OFFLINE.capMult - s.res[k]);
    return Math.floor(Math.min(room, Math.max(0, r[k]) * OFFLINE.rate * counted));
  };
  return { seconds: away, counted, scrap: earn('scrap'), food: earn('food'), parts: earn('parts') };
}
const isShop = (s: GameState, job: number | null) => s.buildings.some((b) => b.id === job && b.kind === 'workshop');

export function applyOffline(s: GameState, seconds: number): OfflineGain {
  const g = offlineGain(s, seconds);
  s.res.scrap += g.scrap;
  s.res.food += g.food;
  s.res.parts += g.parts;
  return g;
}
