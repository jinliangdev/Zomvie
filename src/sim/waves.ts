import { BOSS, BOSSES, BUILDINGS, BUILD_ORDER, HORDE, LOSS, REWARD, ZOMBIES, type BuildingKind, type ZombieKind } from '../config';
import { caps, gain, maxHp, newGame, newTally, rand, strikesPerNight, type GameState, type Horde, type Report, type Side } from '../state';
import { DAY } from '../config';
import { checkAchievements } from './prestige';
import { emit } from './events';
import { arrivals, heal } from './survivors';
import { touch } from './grid';
import { rates } from './economy';

const COMMON: ZombieKind[] = ['walker', 'runner', 'brute', 'spitter', 'bloater'];

/** The horde for a night depends only on seed and night, so a retry meets the same one. */
export function composeHorde(seed: number, night: number): Horde {
  const r = { rng: (seed ^ Math.imul(night, 0x9e3779b1)) | 0 };
  rand(r);
  const wanted = HORDE.base + HORDE.perNight * night;
  const total = Math.min(HORDE.cap, wanted);
  const kinds = COMMON.filter((k) => night >= ZOMBIES[k].from);
  const weights = kinds.reduce((a, k) => a + ZOMBIES[k].weight, 0);
  const counts: Horde['counts'] = {};
  let left = total;
  for (const k of kinds) {
    if (k === 'walker') continue;
    // A new kind always shows up on its first night.
    const n = Math.max(night === ZOMBIES[k].from ? 1 : 0, Math.round((total * ZOMBIES[k].weight * (0.75 + rand(r) * 0.5)) / weights));
    counts[k] = Math.min(n, left);
    left -= counts[k]!;
  }
  counts.walker = left;
  const isBoss = night % BOSS.every === 0;
  if (isBoss) counts.boss = 1;
  const all: Side[] = ['n', 'e', 's', 'w'];
  const nSides = night >= HORDE.sidesFour ? 4 : night >= HORDE.sidesTwo ? 2 : 1;
  for (let i = 3; i > 0; i--) {
    const j = Math.floor(rand(r) * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const growth = Math.pow(HORDE.growth, night - 1);
  return {
    night, counts, sides: all.slice(0, nSides),
    boss: isBoss ? (night / BOSS.every - 1) % BOSSES.length : -1,
    hpMult: growth * Math.max(1, wanted / total), dmgMult: growth,
  };
}

export function startDay(s: GameState) {
  s.phase = 'day';
  s.clock = DAY.length;
  s.horde = composeHorde(s.seed, s.night);
  s.horde.hpMult *= Math.max(LOSS.mercyFloor, 1 - LOSS.mercy * s.losses);
  s.strikes = strikesPerNight(s);
  s.zombies = [];
  s.spawns = [];
  s.pendingStrikes = [];
  for (const b of s.buildings) { b.stun = 0; b.cd = 0; }
  touch(s);
}

/** A fresh run, ready to play. */
export function beginRun(...args: Parameters<typeof newGame>): GameState {
  const s = newGame(...args);
  startDay(s);
  return s;
}

export function startNight(s: GameState) {
  if (s.phase !== 'day') return;
  if (s.clock > 0) {
    // Skipping ahead pays part of what the rest of the day would have made.
    const r = rates(s);
    const cap = caps(s);
    gain(s, 'scrap', Math.max(0, r.scrap) * s.clock * DAY.skipBonus, cap.scrap);
    gain(s, 'parts', Math.max(0, r.parts) * s.clock * DAY.skipBonus, cap.parts);
  }
  s.phase = 'night';
  s.clock = 0;
  s.report = null;
  s.tally = newTally(s.res.food);
  const over = Math.min(HORDE.spawnMax, HORDE.spawnBase + HORDE.spawnPerNight * s.night);
  const queue: ZombieKind[] = [];
  for (const k of COMMON) for (let i = 0; i < (s.horde.counts[k] ?? 0); i++) queue.push(k);
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(rand(s) * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  const { sides } = s.horde;
  s.spawns = queue.map((kind, i) => ({ t: (over * i) / queue.length, kind, side: sides[i % sides.length] }));
  if (s.horde.counts.boss) s.spawns.push({ t: over * 0.5, kind: 'boss', side: sides[0] });
  s.spawns.sort((a, b) => a.t - b.t);
  touch(s);
  emit(s, { t: 'nightStart' });
}

function baseReport(s: GameState, won: boolean): Report {
  return {
    night: s.night, won, kills: s.tally.kills, scrap: 0, food: 0, parts: s.tally.parts, arrivals: [], noBeds: false,
    injured: s.tally.injured, destroyed: Object.values(s.tally.lost).reduce((a, b) => a + b, 0),
    damaged: s.buildings.filter((b) => !b.rubble && b.hp < maxHp(s, b) - 1).length, tip: null, unlocked: [],
  };
}

const restoreHq = (s: GameState) => {
  const hq = s.buildings.find((b) => b.kind === 'hq')!;
  hq.hp = maxHp(s, hq);
};

export const nightReward = (night: number) => Math.round(REWARD.scrapBase * Math.pow(REWARD.scrapGrowth, night));

export function winNight(s: GameState) {
  const rep = baseReport(s, true);
  const cap = caps(s);
  rep.scrap = nightReward(s.night);
  gain(s, 'scrap', rep.scrap, cap.scrap);
  if (s.night >= REWARD.partsFrom) {
    const p = Math.round(REWARD.partsBase + REWARD.partsPerNight * s.night);
    rep.parts += p;
    gain(s, 'parts', p, cap.parts);
  }
  s.best = Math.max(s.best, s.night);
  s.meta.bestEver = Math.max(s.meta.bestEver, s.best);
  s.losses = 0;
  heal(s);
  const came = arrivals(s, s.night);
  rep.arrivals = came.names;
  rep.noBeds = came.noBeds;
  s.night++;
  rep.unlocked = BUILD_ORDER.filter((k) => BUILDINGS[k].unlock === s.night);
  restoreHq(s);
  s.report = rep;
  startDay(s);
  checkAchievements(s);
  emit(s, { t: 'nightEnd', won: true });
}

/** After a loss one of each vital workplace is put back up for free. */
function reopen(s: GameState, kind: BuildingKind) {
  const all = s.buildings.filter((b) => b.kind === kind);
  if (!all.length || all.some((b) => !b.rubble)) return;
  const b = all.sort((a, c) => c.level - a.level)[0];
  b.rubble = false;
  b.hp = maxHp(s, b);
}

export function loseNight(s: GameState) {
  s.losses++;
  const rep = baseReport(s, false);
  rep.scrap = -Math.round(s.res.scrap * LOSS.resourceShare);
  rep.food = -Math.round(s.res.food * LOSS.resourceShare);
  rep.parts = -Math.round(s.res.parts * LOSS.resourceShare);
  for (const r of ['scrap', 'food', 'parts'] as const) s.res[r] *= 1 - LOSS.resourceShare;
  // What was brought down can still be picked over, so a loss moves you forward too.
  const size = Object.values(s.horde.counts).reduce((a, b) => a + b, 0);
  const salvage = Math.round(nightReward(s.night) * REWARD.lossShare * Math.min(1, s.tally.kills / size));
  gain(s, 'scrap', salvage, caps(s).scrap);
  rep.scrap += salvage;
  if (s.losses >= LOSS.tipAfter) rep.tip = lossTip(s);
  heal(s);
  restoreHq(s);
  reopen(s, 'scrapyard');
  reopen(s, 'farm');
  s.report = rep;
  startDay(s);
  emit(s, { t: 'nightEnd', won: false });
}

const top = <K extends string>(r: Partial<Record<K, number>>): [K, number] | null => {
  const e = Object.entries(r) as [K, number][];
  e.sort((a, b) => b[1] - a[1]);
  return e[0] ?? null;
};
const SIDE_NAME: Record<Side, string> = { n: 'north', e: 'east', s: 'south', w: 'west' };

/** One concrete suggestion drawn from what actually went wrong. */
export function lossTip(s: GameState): string {
  const { lost, hqDamage } = s.tally;
  const worst = top(hqDamage)?.[0];
  const broke = top(lost);
  const side = s.horde.sides.map((d) => SIDE_NAME[d]).join(' and ');
  const guns = s.buildings.filter((b) => BUILDINGS[b.kind].turret && b.kind !== 'hq');
  const has = (k: BuildingKind) => s.buildings.some((b) => b.kind === k);
  const unmanned = guns.filter((g) => !s.survivors.some((p) => p.job === g.id)).length;
  if (!guns.length) return 'You have no turrets. Two gun turrets near your HQ stop most early hordes.';
  if (worst === 'boss') return 'The boss got through. Save your airstrike for it and make its walk longer with walls; it is very slow.';
  if (worst === 'runner') return 'Runners reached your HQ. A gun turret right next to it, or spikes on the last few tiles, will catch them.';
  if (worst === 'spitter' || (broke && broke[0] !== 'wall' && s.horde.counts.spitter && broke[1] > 2)) {
    return s.night >= BUILDINGS.sniper.unlock && !has('sniper')
      ? 'Spitters outranged you. A sniper tower reaches 8 tiles and hits them first.'
      : 'Spitters attack from 3 tiles away. Move turrets a tile or two back from the path so they fire first.';
  }
  if (worst === 'bloater') return 'Bloaters burst among your buildings. Kill them further out: put a turret near the edge they come from.';
  if (broke?.[0] === 'wall' && broke[1] >= 2) {
    return `The horde broke ${broke[1]} walls. Leave a one-tile gap in the wall so they walk round past your turrets instead of chewing through.`;
  }
  if (broke && BUILDINGS[broke[0]].turret) return `You lost ${broke[1]} of your ${BUILDINGS[broke[0]].name.toLowerCase()}s. Put a wall between them and the path; zombies only grab what they brush past.`;
  if (unmanned > guns.length / 2) return `${unmanned} of your turrets had no guard. A guard adds at least 10% damage, more with Combat skill.`;
  return `The horde came from the ${side}. Move turrets to that side (moving is free by day) and add walls to make them walk further.`;
}
