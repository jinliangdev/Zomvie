import {
  ACHIEVEMENT_BONUS, BUILDINGS, COSTS, GRID, HOUSING, PERKS, PERK_FX, PRESTIGE, START, STORAGE, STRIKE, TRAITS,
  type BuildingKind, type PerkId, type Res, type Skill, type TraitId, type ZombieKind,
} from './config';

export type Side = 'n' | 'e' | 's' | 'w';
export type Phase = 'day' | 'night';

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  level: number;
  hp: number;
  spentScrap: number;
  spentParts: number;
  rubble: boolean;
  cd: number; // seconds until the weapon can fire again
  aim: number; // radians, where the weapon points
  stun: number;
}

export interface Survivor {
  id: number;
  name: string;
  trait: TraitId;
  look: number; // seed for the portrait
  skills: Record<Skill, number>;
  xp: Record<Skill, number>;
  job: number | null; // building id
  injured: number; // dawns left before they can work
}

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  ox: number; // personal offset inside a tile, so a queue looks like a crowd
  oy: number;
  aggro: boolean;
  wallsLeft: number;
  boss: number; // index into BOSSES, -1 for the rest
  special: number; // seconds to the next boss move
  charge: number; // seconds of charge left
}

export interface Horde {
  night: number;
  sides: Side[];
  counts: Partial<Record<ZombieKind, number>>;
  boss: number;
  hpMult: number;
  dmgMult: number;
}

export interface Report {
  night: number;
  won: boolean;
  kills: number;
  scrap: number;
  food: number;
  parts: number;
  arrivals: string[];
  noBeds: boolean;
  injured: string[];
  destroyed: number;
  damaged: number;
  tip: string | null;
  unlocked: BuildingKind[];
}

export interface Plan { kind: BuildingKind; x: number; y: number }

export interface Meta {
  legacy: number;
  earned: number;
  perks: Partial<Record<PerkId, number>>;
  achievements: string[];
  blueprint: Plan[];
  runs: number; // evacuations so far
  bestEver: number;
  kills: number;
}

export interface Settings {
  mute: boolean;
  speed: 1 | 2 | 3;
  autoNight: boolean;
  autopilot: boolean;
}

export interface GameState {
  seed: number;
  rng: number;
  time: number; // simulated seconds this run
  phase: Phase;
  clock: number; // day: seconds left, night: seconds elapsed
  night: number; // the night being prepared for or fought
  best: number; // nights cleared this run
  res: Record<Res, number>;
  ring: number;
  buildings: Building[];
  survivors: Survivor[];
  zombies: Zombie[];
  spawns: { t: number; kind: ZombieKind; side: Side }[];
  horde: Horde;
  strikes: number;
  pendingStrikes: { x: number; y: number; t: number }[];
  nextId: number;
  carried: number; // how many of the first survivors came from the last base
  owed: number; // guaranteed newcomers who found no bed yet
  losses: number; // in a row
  tally: Tally;
  report: Report | null;
  ghosts: Plan[];
  tutorial: number; // -1 once finished or skipped
  autopilotT: number;
  meta: Meta;
  settings: Settings;
}

/** What happened during the current night, for the report and the tip. */
export interface Tally {
  kills: number;
  lost: Partial<Record<BuildingKind, number>>;
  hqDamage: Partial<Record<ZombieKind, number>>;
  injured: string[];
  food0: number;
  parts: number;
}

export const newTally = (food = 0): Tally => ({ kills: 0, lost: {}, hqDamage: {}, injured: [], food0: food, parts: 0 });

// ---- randomness -----------------------------------------------------------

/** One mulberry32 step; the generator's state is part of the save. */
export function rand(s: { rng: number }): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randInt = (s: { rng: number }, n: number) => Math.floor(rand(s) * n);

// ---- survivors ------------------------------------------------------------

const FIRST = ('Ada Bea Cole Dario Edie Finn Gus Hana Ivo June Kofi Lena Milo Nadia Otis Pia Quinn Rosa Sami Tess ' +
  'Umar Vera Wes Xenia Yusuf Zoe Amir Bruna Chidi Dot Elio Freya Goran Hetty Imani Jonas Kei Lupe Mads Noor').split(' ');
const LAST = ('Marsh Okoro Vance Pike Lindqvist Reyes Tanaka Bright Holloway Novak Duarte Finch Mbeki Sorel Kade ' +
  'Whitlock Aziz Brandt Costa Dunne Ekberg Farrow Grubb Hale Ito Jarvis Kowal Lund Moss Nash').split(' ');

export function newSurvivor(s: GameState): Survivor {
  const hasLeader = s.survivors.some((p) => p.trait === 'leader');
  const pool = (Object.keys(TRAITS) as TraitId[]).filter((t) => t !== 'leader' || !hasLeader);
  let roll = rand(s) * pool.reduce((a, t) => a + TRAITS[t].weight, 0);
  const trait = pool.find((t) => (roll -= TRAITS[t].weight) < 0) ?? pool[0];
  let name = '';
  do name = `${FIRST[randInt(s, FIRST.length)]} ${LAST[randInt(s, LAST.length)]}`;
  while (s.survivors.some((p) => p.name === name));
  const skills = { labour: 1 + randInt(s, 2), combat: 1 + randInt(s, 2), tech: 1 + randInt(s, 2) };
  const strong = (['labour', 'combat', 'tech'] as Skill[])[randInt(s, 3)];
  skills[strong] += 1 + randInt(s, 2);
  return {
    id: s.nextId++, name, trait, look: randInt(s, 1e6), skills,
    xp: { labour: 0, combat: 0, tech: 0 }, job: null, injured: 0,
  };
}

// ---- new game -------------------------------------------------------------

export const newMeta = (): Meta => ({
  legacy: 0, earned: 0, perks: {}, achievements: [], blueprint: [], runs: 0, bestEver: 0, kills: 0,
});
export const newSettings = (): Settings => ({ mute: false, speed: 1, autoNight: false, autopilot: true });

export const perk = (s: GameState, id: PerkId) => s.meta.perks[id] ?? 0;

export function makeBuilding(s: GameState, kind: BuildingKind, x: number, y: number): Building {
  const b: Building = {
    id: s.nextId++, kind, x, y, level: 1, hp: 0, spentScrap: 0, spentParts: 0,
    rubble: false, cd: 0, aim: -Math.PI / 2, stun: 0,
  };
  b.hp = maxHp(s, b);
  return b;
}

/** Starts a run. `carried` are the survivors brought along by an evacuation. */
export function newGame(seed: number, meta = newMeta(), settings = newSettings(), carried: Survivor[] = []): GameState {
  const s: GameState = {
    seed, rng: seed | 0, time: 0, phase: 'day', clock: 0, night: 1, best: 0,
    res: { scrap: START.scrap, food: START.food, parts: START.parts },
    ring: 0, buildings: [], survivors: [], zombies: [], spawns: [],
    horde: { night: 0, sides: [], counts: {}, boss: -1, hpMult: 1, dmgMult: 1 },
    strikes: 1, pendingStrikes: [], nextId: 1, carried: carried.length, owed: 0, losses: 0, tally: newTally(), report: null,
    ghosts: [], tutorial: meta.runs > 0 ? -1 : 0, autopilotT: 0, meta, settings,
  };
  s.buildings.push(makeBuilding(s, 'hq', GRID.hqX, GRID.hqY));
  for (const c of carried) s.survivors.push({ ...c, id: s.nextId++, job: null, injured: 0 });
  let people = START.survivors + perk(s, 'veterans');
  s.res.scrap += PERK_FX.headStart * perk(s, 'headStart');
  if (perk(s, 'skipAhead')) {
    s.night = PERK_FX.skipNight;
    s.best = PERK_FX.skipNight - 1;
    s.res.scrap += PERK_FX.skipScrap;
    s.res.food += PERK_FX.skipFood;
    s.res.parts += PERK_FX.skipParts;
    people += PERK_FX.skipSurvivors;
  }
  for (let i = 0; i < people; i++) s.survivors.push(newSurvivor(s));
  if (perk(s, 'blueprint')) s.ghosts = meta.blueprint.map((p) => ({ ...p }));
  return s;
}

// ---- derived stats --------------------------------------------------------

export const levelMult = (level: number) => Math.pow(COSTS.statPerLevel, level - 1);
export const isTurret = (kind: BuildingKind) => !!BUILDINGS[kind].turret && kind !== 'hq';

export function maxHp(s: GameState, b: { kind: BuildingKind; level: number }): number {
  const wall = b.kind === 'wall' ? 1 + PERK_FX.reinforced * perk(s, 'reinforced') : 1;
  return BUILDINGS[b.kind].hp * levelMult(b.level) * wall;
}

export const owned = (s: GameState, kind: BuildingKind) => s.buildings.reduce((n, b) => n + (b.kind === kind ? 1 : 0), 0);

export interface Cost { scrap: number; parts: number }

export function buildCost(s: GameState, kind: BuildingKind): Cost {
  const d = BUILDINGS[kind];
  const k = d.flat ? 1 : Math.pow(COSTS.copyGrowth, owned(s, kind));
  return { scrap: Math.round(d.scrap * k), parts: Math.round(d.parts * k) };
}

export function upgradeCost(b: { kind: BuildingKind; level: number }): Cost {
  const d = BUILDINGS[b.kind];
  const next = b.level + 1;
  const parts = isTurret(b.kind) && next >= COSTS.partsFromLevel
    ? Math.round((COSTS.turretPartsBase + d.parts * 0.25) * Math.pow(COSTS.turretPartsGrowth, next - COSTS.partsFromLevel))
    : 0;
  return { scrap: Math.round(d.scrap * Math.pow(COSTS.levelGrowth, b.level)), parts };
}

export const unlockNight = (kind: BuildingKind) => BUILDINGS[kind].unlock;
export const isUnlocked = (s: GameState, kind: BuildingKind) => kind !== 'hq' && s.night >= unlockNight(kind);

/** Storage limit. Never lower than the cheapest useful purchase or the first copy of anything unlocked. */
export function caps(s: GameState): Record<Res, number> {
  let base = 0;
  let nextScrap = Infinity;
  let nextParts = Infinity;
  let firstScrap = 0;
  let firstParts = 0;
  for (const b of s.buildings) {
    if (b.kind === 'hq') base += STORAGE.hq * levelMult(b.level);
    if (b.kind === 'storehouse' && !b.rubble) base += STORAGE.storehouse * levelMult(b.level);
    // Rubble must always be affordable to rebuild, however much was sunk into it.
    if (b.rubble) firstScrap = Math.max(firstScrap, b.spentScrap * COSTS.rubbleShare);
    if (b.level < COSTS.maxLevel && b.kind !== 'wall') {
      const c = upgradeCost(b);
      nextScrap = Math.min(nextScrap, c.scrap);
      if (c.parts) nextParts = Math.min(nextParts, c.parts);
    }
  }
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    if (!isUnlocked(s, kind)) continue;
    firstScrap = Math.max(firstScrap, BUILDINGS[kind].scrap);
    firstParts = Math.max(firstParts, BUILDINGS[kind].parts);
    if (kind !== 'wall') nextScrap = Math.min(nextScrap, buildCost(s, kind).scrap);
  }
  if (!isFinite(nextScrap)) nextScrap = 0;
  if (!isFinite(nextParts)) nextParts = 0;
  const k = STORAGE.headroom;
  return {
    scrap: Math.floor(Math.max(base, nextScrap * k, firstScrap * k)),
    food: Math.floor(base),
    parts: Math.floor(Math.max(base, nextParts * k, firstParts * k)),
  };
}

export const housing = (s: GameState) => s.buildings.reduce((n, b) => {
  if (b.kind === 'hq') return n + HOUSING.hq + (b.level - 1);
  if (b.kind === 'bunkhouse' && !b.rubble) return n + HOUSING.bunkhouse + (b.level - 1);
  return n;
}, 0);

export const legacyMult = (s: GameState) =>
  (1 + PRESTIGE.perLegacy * s.meta.earned) * (1 + ACHIEVEMENT_BONUS * s.meta.achievements.length);

export const strikesPerNight = (s: GameState) => 1 + perk(s, 'secondStrike');
export const strikeDamage = (s: GameState) => STRIKE.damage * s.horde.hpMult;
export const perkCost = (s: GameState, id: PerkId): number | null => PERKS[id].costs[perk(s, id)] ?? null;

export const canAfford = (s: GameState, c: Cost) => s.res.scrap >= c.scrap && s.res.parts >= c.parts;
export function pay(s: GameState, c: Cost) {
  s.res.scrap -= c.scrap;
  s.res.parts -= c.parts;
}

/** Adds up to the cap; an amount already above it (offline rewards) is kept. */
export function gain(s: GameState, r: Res, amount: number, cap: number) {
  if (amount > 0) s.res[r] = Math.max(s.res[r], Math.min(cap, s.res[r] + amount));
  else s.res[r] = Math.max(0, s.res[r] + amount);
}
