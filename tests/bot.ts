import { BUILDINGS, COSTS, TICK, ZOMBIES, type BuildingKind, type PerkId, type ZombieKind } from '../src/config';
import {
  buildCost, canAfford, caps, housing, isTurret, isUnlocked, levelMult, owned, upgradeCost,
  type Building, type GameState,
} from '../src/state';
import { fixAll, fixAllCost, place, placeRefusal, saveBlueprint, upgrade } from '../src/sim/build';
import { callStrike, shotDamage } from '../src/sim/combat';
import { isStaffed, rates } from '../src/sim/economy';
import { buyPerk, canEvacuate, evacuate } from '../src/sim/prestige';
import { autoAssign, freeSlots } from '../src/sim/survivors';
import { tick } from '../src/sim/tick';
import { beginRun, startNight } from '../src/sim/waves';

// A headless player with plain good sense: keep people fed and employed, hold a
// walled ring with one gap, and put scrap where it pays back fastest. It only
// uses the actions a person has, and checks in once a second.

/** Confidence at which it presses "Start night" instead of waiting. */
const SKIP_AT = 3;

const GAP = { x: 11, y: 16 };
const RING: [number, number][] = [];
for (let i = 7; i <= 16; i++) RING.push([i, 16], [i, 7], [7, i], [16, i]);
const WALLS = [...new Map(RING.map((p) => [p.join(), p])).values()]
  .filter(([x, y]) => x !== GAP.x || y !== GAP.y)
  .sort((a, b) => Math.hypot(a[0] - GAP.x, a[1] - GAP.y) - Math.hypot(b[0] - GAP.x, b[1] - GAP.y));
const GUNS: [number, number][] = [[9, 14], [13, 14], [10, 15], [13, 15], [9, 15], [14, 14], [11, 9], [9, 11], [14, 12], [12, 9], [14, 15], [8, 14], [15, 14], [8, 13], [15, 13]];
const SPIKES: [number, number][] = [[11, 15], [11, 14], [11, 17], [12, 14]];
const HOMES: [number, number][] = [];
for (const y of [8, 9, 10, 11]) for (const x of [8, 9, 10, 13, 14, 15, 11, 12]) {
  if ((y < 11 || x < 10 || x > 13) && !GUNS.some((g) => g[0] === x && g[1] === y)) HOMES.push([x, y]);
}

const weight: Partial<Record<BuildingKind, number>> = { flame: 1.6, tesla: 2.5, sniper: 0.9 };
const dps = (s: GameState, b: Building) =>
  b.rubble ? 0 : (shotDamage(s, b) / BUILDINGS[b.kind].turret!.every) * (weight[b.kind] ?? 1);

export function defence(s: GameState): number {
  return s.buildings.reduce((n, b) => n + (BUILDINGS[b.kind].turret ? dps(s, b) : 0), 0);
}
export function threat(s: GameState): number {
  let hp = 0;
  for (const [k, n] of Object.entries(s.horde.counts)) hp += ZOMBIES[k as ZombieKind].hp * n! * s.horde.hpMult;
  return hp;
}
/** Around 1 means the turrets need the whole approach to clear the horde. */
export const safety = (s: GameState) => (defence(s) * 22) / threat(s);

const put = (s: GameState, kind: BuildingKind, spots: [number, number][]) => {
  for (const [x, y] of spots) if (!placeRefusal(s, kind, x, y)) return !!place(s, kind, x, y);
  return false;
};
const freeSpot = (s: GameState, spots: [number, number][]) => spots.some(([x, y]) => !s.buildings.some((b) => b.x === x && b.y === y));

interface Option { value: number; scrap: number; parts: number; go: () => boolean }

/** Picks the next purchase, saving up for it if it is close. */
function shop(s: GameState) {
  const r = rates(s, false, false);
  const people = s.survivors.length;
  const slots = s.buildings.reduce((n, b) => n + (BUILDINGS[b.kind].output ? BUILDINGS[b.kind].slots : 0), 0);
  const options: Option[] = [];
  const add = (value: number, c: { scrap: number; parts: number }, go: () => boolean) => options.push({ value, ...c, go });
  const build = (kind: BuildingKind, value: number, spots = HOMES) => {
    if (isUnlocked(s, kind) && freeSpot(s, spots)) add(value, buildCost(s, kind), () => put(s, kind, spots));
  };
  const up = (b: Building, value: number) => {
    if (!b.rubble && b.level < COSTS.maxLevel) add(value, upgradeCost(b), () => upgrade(s, b));
  };
  const safe = safety(s);
  // Defence is worth more the further behind it is.
  const fear = safe < 0.7 ? 8 : safe < 1.2 ? 4 : safe < 1.8 ? 1.5 : 0.3;

  if (!owned(s, 'scrapyard')) build('scrapyard', 1000);
  if (!owned(s, 'farm')) build('farm', 900);
  if (!owned(s, 'gun')) build('gun', 800, GUNS);
  if (r.food < 0.02) {
    if (slots < people) build('farm', 700);
    for (const b of s.buildings) if (b.kind === 'farm') up(b, 600 / upgradeCost(b).scrap);
  }
  if (housing(s) <= people) build('bunkhouse', s.owed ? 500 : 0.012);
  if (slots < people) build('scrapyard', 1.2 / buildCost(s, 'scrapyard').scrap);
  for (const b of s.buildings) {
    if (b.kind === 'scrapyard') {
      const crew = 2 - freeSlots(s, b);
      up(b, (2 * crew * 0.55 * levelMult(b.level) * 0.35) / upgradeCost(b).scrap);
    }
    if (isTurret(b.kind)) {
      const c = upgradeCost(b);
      up(b, (fear * 0.25 * dps(s, b) * 0.35) / (c.scrap + c.parts * 2));
    }
    if (b.kind === 'wall' && s.night >= 7 && b.level < s.night / 5) up(b, 0.004 * fear);
  }
  const turret = (kind: BuildingKind) => {
    const w = BUILDINGS[kind].turret!;
    const c = buildCost(s, kind);
    build(kind, (fear * 0.25 * (w.damage / w.every) * (weight[kind] ?? 1)) / (c.scrap + c.parts * 2), GUNS);
  };
  turret('gun'); turret('flame'); turret('sniper'); turret('tesla');
  if (s.night >= 3) build('wall', 0.012 * fear, WALLS);
  build('spikes', 0.008 * fear, SPIKES);
  if (!owned(s, 'workshop') && r.scrap > 3) build('workshop', 0.05);
  if (!owned(s, 'clinic') && s.night >= 8) build('clinic', 0.004);
  if (!owned(s, 'radio')) build('radio', 0.006);
  const dearest = Math.min(...options.map((o) => o.scrap));
  if (isUnlocked(s, 'sniper') && !owned(s, 'sniper')) build('sniper', 0.05, GUNS);
  if (caps(s).scrap < dearest * 1.5 || (caps(s).scrap < r.scrap * 80 && owned(s, 'storehouse') < 4) || s.res.scrap > caps(s).scrap * 0.9) build('storehouse', 0.05);

  options.sort((a, b) => b.value - a.value);
  for (const o of options) {
    if (canAfford(s, o)) return o.go();
    // Worth waiting for unless storage or parts make it unreachable today.
    if (o.scrap <= caps(s).scrap && s.res.parts >= o.parts && o.scrap - s.res.scrap < Math.max(0.5, r.scrap) * 45) return false;
  }
  return false;
}

function strikeBest(s: GameState) {
  let best = 0;
  let spot = { x: 0, y: 0 };
  for (const z of s.zombies) {
    let v = 0;
    for (const o of s.zombies) if (Math.hypot(o.x - z.x, o.y - z.y) < 1.8) v += Math.min(o.hp, 150 * s.horde.hpMult);
    if (v > best) { best = v; spot = z; }
  }
  const hq = s.buildings[0];
  if (best > 150 * s.horde.hpMult * 0.6 || (hq.hp < 250 && best > 0)) callStrike(s, spot.x, spot.y);
}

const PERK_PLAN: PerkId[] = ['ballistics', 'headStart', 'reinforced', 'veterans', 'headStart', 'ballistics', 'skipAhead', 'secondStrike', 'reinforced'];

export interface RunLog {
  cleared: Record<number, number>; // night -> seconds into the run
  firstLoss: number | null;
  losses: number;
  longestWait: number; // longest stretch in the first 20 minutes with nothing affordable
  end: number;
  trail: string[]; // one line per dawn, for tuning
}

export function playRun(s: GameState, until: number, maxSeconds = 3 * 3600): RunLog {
  const log: RunLog = { cleared: {}, firstLoss: null, losses: 0, longestWait: 0, end: 0, trail: [] };
  let lastAfford = 0;
  let step = 0;
  let people = -1;
  while (s.time < maxSeconds) {
    if (step++ % 20 === 0) {
      const hurt = s.survivors.filter((p) => p.injured > 0).length;
      const key = s.survivors.length * 1000 + s.buildings.length * 10 + hurt;
      if (s.phase === 'day') {
        if (key !== people || (step % 600 === 1)) { autoAssign(s); people = key; }
        fixAll(s);
        if (fixAllCost(s) === 0) for (let i = 0; i < 6 && shop(s); i++);
        const ready = s.clock < 90 - 15 && s.losses === 0 && s.night > 1 && safety(s) > SKIP_AT;
        if (ready) { log.trail.push('early ' + describe(s)); startNight(s); }
      } else {
        strikeBest(s);
        const hq = s.buildings[0];
        if (hq.hp < 300) fixAll(s);
      }
      if (somethingAffordable(s)) lastAfford = s.time;
      if (s.time < 1200) log.longestWait = Math.max(log.longestWait, s.time - lastAfford);
    }
    const phase = s.phase;
    const before = phase === 'day' && s.clock <= 0.06 ? describe(s) : '';
    const night = s.night;
    const losses = s.losses;
    tick(s, TICK);
    if (before && s.phase === 'night') log.trail.push(before);
    if (s.night > night) {
      log.cleared[night] = s.time;
      if (night >= until) break;
    }
    if (s.losses > losses) { log.losses++; log.firstLoss ??= night; }
  }
  log.end = s.time;
  return log;
}

function describe(s: GameState) {
  const kinds: Record<string, number[]> = {};
  for (const b of s.buildings) if (!b.rubble) (kinds[b.kind] ??= []).push(b.level);
  const r = rates(s, false, false);
  return `n${s.night} ${Math.round(s.time)}s loss${s.losses} safe${safety(s).toFixed(2)} scrap${Math.round(s.res.scrap)}/${caps(s).scrap} +${r.scrap.toFixed(1)} food+${r.food.toFixed(2)} parts${Math.round(s.res.parts)} ppl${s.survivors.length}/${housing(s)} `
    + Object.entries(kinds).map(([k, l]) => `${k}:${k === 'wall' ? `${l.length}xL${Math.max(...l)}` : l.join('')}`).join(' ');
}

function somethingAffordable(s: GameState) {
  const kinds = Object.keys(BUILDINGS) as BuildingKind[];
  return kinds.some((k) => k !== 'wall' && isUnlocked(s, k) && canAfford(s, buildCost(s, k)))
    || s.buildings.some((b) => b.level < COSTS.maxLevel && canAfford(s, upgradeCost(b)));
}

export function playTwoRuns(seed: number, minutes = 120) {
  let s = beginRun(seed);
  const first = playRun(s, 15, minutes * 60);
  let second: RunLog | null = null;
  if (canEvacuate(s)) {
    saveBlueprint(s);
    const best = [...s.survivors].sort((a, b) => b.skills.combat + b.skills.labour - a.skills.combat - a.skills.labour)[0];
    s = evacuate(s, [best.id]);
    // Perks are chosen before the new run starts, as on the evacuation screen.
    for (const id of PERK_PLAN) buyPerk(s, id);
    s = beginRun(s.seed, s.meta, s.settings, s.survivors.slice(0, s.carried));
    second = playRun(s, 15, minutes * 60);
  }
  return { seed, first, second, staffedRadio: isStaffed(s, 'radio') };
}
