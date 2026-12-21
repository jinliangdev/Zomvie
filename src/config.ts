// Every tunable number in the game lives here. After changing something, run
// `npm run balance` to see how it moves the pacing.

export type Res = 'scrap' | 'food' | 'parts';
export type Skill = 'labour' | 'combat' | 'tech';
export type BuildingKind =
  | 'hq' | 'scrapyard' | 'farm' | 'bunkhouse' | 'wall' | 'gun' | 'storehouse' | 'spikes'
  | 'workshop' | 'clinic' | 'flame' | 'radio' | 'sniper' | 'tesla';
export type ZombieKind = 'walker' | 'runner' | 'brute' | 'spitter' | 'bloater' | 'boss';
export type TraitId =
  | 'hardWorker' | 'lightEater' | 'sharpshooter' | 'tinkerer' | 'fastLearner'
  | 'nightOwl' | 'tough' | 'clumsy' | 'leader';
export type PerkId =
  | 'headStart' | 'veterans' | 'reinforced' | 'ballistics' | 'blueprint'
  | 'autopilot' | 'longHaul' | 'secondStrike' | 'skipAhead' | 'carryTwo';

export const TICK = 1 / 20;

export const GRID = {
  size: 24,
  pad: 2, // ring of open ground outside the map where zombies appear
  hqX: 11,
  hqY: 11,
  startUnlocked: 12,
  ringCosts: [200, 600, 1800, 5400, 16000, 48000],
};

export const START = { scrap: 100, food: 50, parts: 0, survivors: 3 };

export const DAY = {
  length: 90,
  /** Share of a day's production paid out for time skipped with "Start night". */
  skipBonus: 0.35,
  nightProduction: 0.5,
  autoNightFrom: 5,
};

export const COSTS = {
  copyGrowth: 1.15,
  levelGrowth: 1.6,
  statPerLevel: 1.35, // compounding: output, HP and damage are x1.35 per level
  maxLevel: 10,
  sellRefund: 0.75,
  repairShare: 0.15, // repairing from 0 to full HP costs this share of what was spent
  rubbleShare: 0.3,
  partsFromLevel: 3,
  turretPartsBase: 4,
  turretPartsGrowth: 1.45,
};

export interface WeaponDef {
  damage: number;
  every: number; // seconds between shots
  range: number;
  cone?: number; // half-angle in radians
  chain?: number;
  chainRange?: number;
}

export interface BuildingDef {
  name: string;
  scrap: number;
  parts: number;
  unlock: number; // first night it is available before
  hp: number;
  size: number;
  slots: number;
  skill?: Skill;
  output?: number; // per worker per second
  flat?: boolean; // cost does not grow with copies owned
  walkable?: boolean;
  turret?: WeaponDef;
  text: string;
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  hq: { name: 'HQ', scrap: 150, parts: 0, unlock: 0, hp: 600, size: 2, slots: 0,
    turret: { damage: 3, every: 0.6, range: 4.5 },
    text: 'Houses 4 and stores supplies. If it falls, the night is lost.' },
  scrapyard: { name: 'Scrapyard', scrap: 40, parts: 0, unlock: 1, hp: 150, size: 1, slots: 2, skill: 'labour', output: 0.6,
    text: 'Two workers sort scrap, the stuff everything is built from.' },
  farm: { name: 'Farm', scrap: 40, parts: 0, unlock: 1, hp: 120, size: 1, slots: 2, skill: 'labour', output: 0.4,
    text: 'Two workers grow food. With none left, all work slows to half.' },
  bunkhouse: { name: 'Bunkhouse', scrap: 60, parts: 0, unlock: 1, hp: 180, size: 1, slots: 0,
    text: 'Three more beds. Newcomers only stay if there is a bed.' },
  wall: { name: 'Wall', scrap: 8, parts: 0, unlock: 1, hp: 300, size: 1, slots: 0, flat: true,
    text: 'Steers the horde. Leave a gap and they walk the long way round.' },
  gun: { name: 'Gun turret', scrap: 75, parts: 0, unlock: 1, hp: 160, size: 1, slots: 1, skill: 'combat',
    turret: { damage: 4, every: 0.5, range: 4 },
    text: 'Steady fire at whoever is closest to your HQ.' },
  storehouse: { name: 'Storehouse', scrap: 100, parts: 0, unlock: 2, hp: 180, size: 1, slots: 0,
    text: 'Room for 500 more of each supply.' },
  spikes: { name: 'Spike trap', scrap: 30, parts: 0, unlock: 3, hp: 100, size: 1, slots: 0, walkable: true,
    text: 'Hurts everything that walks over it. Put it where they queue.' },
  workshop: { name: 'Workshop', scrap: 200, parts: 0, unlock: 4, hp: 180, size: 1, slots: 1, skill: 'tech', output: 0.1,
    text: 'One worker turns scrap into parts for better turrets.' },
  clinic: { name: 'Clinic', scrap: 250, parts: 0, unlock: 5, hp: 180, size: 1, slots: 1, skill: 'tech',
    text: 'With a medic on duty, injuries heal in half the time.' },
  flame: { name: 'Flame tower', scrap: 300, parts: 20, unlock: 7, hp: 260, size: 1, slots: 1, skill: 'combat',
    turret: { damage: 2.8, every: 0.2, range: 2.5, cone: 0.6 },
    text: 'Short reach, but burns everyone in front of it.' },
  radio: { name: 'Radio mast', scrap: 400, parts: 20, unlock: 8, hp: 150, size: 1, slots: 1, skill: 'tech',
    text: 'With an operator, newcomers are twice as likely.' },
  sniper: { name: 'Sniper tower', scrap: 500, parts: 40, unlock: 12, hp: 180, size: 1, slots: 1, skill: 'combat',
    turret: { damage: 60, every: 2.5, range: 8 },
    text: 'One big shot at the toughest target in a long range.' },
  tesla: { name: 'Tesla coil', scrap: 1500, parts: 120, unlock: 18, hp: 260, size: 1, slots: 1, skill: 'combat',
    turret: { damage: 12.5, every: 0.5, range: 3.5, chain: 4, chainRange: 2.2 },
    text: 'Lightning that jumps between four of them.' },
};

export const BUILD_ORDER: BuildingKind[] = [
  'scrapyard', 'farm', 'bunkhouse', 'wall', 'gun', 'storehouse', 'spikes',
  'workshop', 'clinic', 'flame', 'radio', 'sniper', 'tesla',
];

export const SPIKE_DPS = 10;
export const WORKSHOP_SCRAP = 1; // scrap/s used per worker at base output

export const STORAGE = {
  hq: 500,
  storehouse: 500,
  /** Caps are lifted to at least this multiple of the cheapest useful purchase. */
  headroom: 1.1,
};

export const HOUSING = { hq: 4, bunkhouse: 3 };

export const SURVIVORS = {
  eat: 0.05,
  skillBonus: 0.05,
  guardBonus: 0.05,
  maxSkill: 20,
  xpBase: 45, // seconds of work for level 1 -> 2
  xpGrowth: 1.22,
  guardDayXp: 0.3,
  arrivalChance: 0.35,
  guaranteedNights: [1, 2, 4],
  injuryDays: 2,
  starveFactor: 0.5,
  scavenge: 0.15, // scrap/s from each healthy person without a job, so nobody is ever stuck at zero
};

export const TRAITS: Record<TraitId, { name: string; text: string; weight: number }> = {
  hardWorker: { name: 'Hard Worker', text: '+25% output', weight: 3 },
  lightEater: { name: 'Light Eater', text: 'Eats half as much', weight: 3 },
  sharpshooter: { name: 'Sharpshooter', text: '+30% turret damage as guard', weight: 3 },
  tinkerer: { name: 'Tinkerer', text: '+30% in the workshop', weight: 3 },
  fastLearner: { name: 'Fast Learner', text: 'Learns 50% faster', weight: 3 },
  nightOwl: { name: 'Night Owl', text: 'Works at full speed at night', weight: 3 },
  tough: { name: 'Tough', text: 'Never gets injured', weight: 3 },
  clumsy: { name: 'Clumsy', text: '-15% output, learns 50% faster', weight: 2 },
  leader: { name: 'Leader', text: '+5% output for everyone', weight: 1 },
};
export const TRAIT_FX = {
  hardWorker: 1.25, clumsy: 0.85, tinkerer: 1.3, sharpshooter: 0.3, learn: 1.5, lightEater: 0.5, leader: 0.05,
};

export interface ZombieDef {
  name: string; hp: number; speed: number; dps: number; from: number; radius: number;
  weight: number; range?: number; text: string;
}
export const ZOMBIES: Record<ZombieKind, ZombieDef> = {
  walker: { name: 'Walker', hp: 20, speed: 0.8, dps: 5, from: 1, radius: 0.26, weight: 10, text: 'Slow and steady.' },
  runner: { name: 'Runner', hp: 12, speed: 1.8, dps: 4, from: 4, radius: 0.22, weight: 4, text: 'Fast but fragile.' },
  brute: { name: 'Brute', hp: 120, speed: 0.55, dps: 20, from: 7, radius: 0.4, weight: 1.3, text: 'Goes for walls first.' },
  spitter: { name: 'Spitter', hp: 30, speed: 0.75, dps: 8, from: 11, radius: 0.27, weight: 2.2, range: 3, text: 'Attacks from three tiles away.' },
  bloater: { name: 'Bloater', hp: 60, speed: 0.6, dps: 0, from: 15, radius: 0.38, weight: 1.2, text: 'Bursts and wrecks what is nearby.' },
  boss: { name: 'Boss', hp: 800, speed: 0.5, dps: 40, from: 10, radius: 0.62, weight: 0, text: 'Comes every tenth night.' },
};

export const BLOATER = { damage: 80, radius: 1.5 };

export type BossMove = 'summon' | 'charge' | 'quake' | 'mend';
export const BOSSES: { name: string; move: BossMove; every: number; text: string }[] = [
  { name: 'The Caller', move: 'summon', every: 8, text: 'calls in more walkers' },
  { name: 'The Ram', move: 'charge', every: 7, text: 'charges at three times its speed' },
  { name: 'The Quake', move: 'quake', every: 8, text: 'stomps and stuns nearby turrets' },
  { name: 'The Mender', move: 'mend', every: 7, text: 'heals the horde around it' },
];
export const BOSS = {
  every: 10, summonCount: 4, chargeTime: 1.6, chargeSpeed: 3,
  quakeRadius: 3, quakeStun: 2.5, quakeDamage: 40, mendRadius: 3, mendShare: 0.15,
  partsBase: 25, partsPerNight: 2,
};

export const HORDE = {
  base: 5,
  perNight: 2,
  cap: 150,
  growth: 1.16,
  sidesTwo: 8,
  sidesFour: 20,
  spawnBase: 14,
  spawnPerNight: 0.8,
  spawnMax: 40,
  /** Share of zombies that stop to attack a building they brush past. */
  aggro: 0.75,
  grabReach: 0.8, // tiles; a wall in between keeps a building out of reach
  bruteWalls: 1, // walls a brute breaks before turning to the HQ
  /** After this long the horde grows restless, so repairs cannot stall a night forever. */
  restlessAfter: 150,
  restlessGrowth: 0.03, // extra damage per second past that point
  separation: 0.42,
  knockback: 0.06,
};

export const PATH = {
  solidBase: 18, // extra tiles a zombie will walk to avoid any building
  hpPerTile: 8, // each this much HP (at current zombie strength) is worth one more tile
  solidMax: 60,
  refresh: 1.5, // seconds between recomputes while buildings are being damaged
};

export const STRIKE = { damage: 150, radius: 1.8, delay: 0.7 };

export const REWARD = {
  scrapBase: 45, scrapGrowth: 1.15,
  lossShare: 0.6, // of the scrap reward, for the part of the horde stopped on a lost night
  partsFrom: 4, partsBase: 4, partsPerNight: 1.5,
};
export const LOSS = {
  resourceShare: 0.25,
  tipAfter: 2,
  /** Each straight loss weakens the retried horde by this much, down to the floor. */
  mercy: 0.1,
  mercyFloor: 0.5,
};

export const PRESTIGE = {
  unlockNight: 15, divisor: 3.7, power: 1.5, perLegacy: 0.05,
};

export const PERKS: Record<PerkId, { name: string; costs: number[]; text: string }> = {
  headStart: { name: 'Head Start', costs: [1, 2, 4], text: 'Begin each run with 300 more scrap.' },
  veterans: { name: 'Veterans', costs: [2, 4, 8], text: 'Begin each run with one more survivor.' },
  reinforced: { name: 'Reinforced', costs: [1, 2, 4, 8], text: 'Walls have 25% more HP.' },
  ballistics: { name: 'Ballistics', costs: [2, 3, 5, 8, 13], text: 'Turrets do 15% more damage.' },
  blueprint: { name: 'Blueprint', costs: [5], text: 'Save your layout and rebuild it with one tap.' },
  autopilot: { name: 'Autopilot', costs: [6], text: 'Upgrades your cheapest building for you.' },
  longHaul: { name: 'Long Haul', costs: [2, 4, 6], text: 'Earn for 4 more hours while away.' },
  secondStrike: { name: 'Second Strike', costs: [4], text: 'One more airstrike every night.' },
  skipAhead: { name: 'Skip Ahead', costs: [8], text: 'Begin at night 5 with the supplies to match.' },
  carryTwo: { name: 'Carry Two', costs: [12], text: 'Take a second survivor when you evacuate.' },
};
export const PERK_FX = {
  headStart: 300, reinforced: 0.25, ballistics: 0.15, longHaulHours: 4,
  skipNight: 5, skipScrap: 900, skipFood: 150, skipParts: 15, skipSurvivors: 3,
};

export const OFFLINE = { rate: 0.5, hours: 8, capMult: 3, minSeconds: 10, cardSeconds: 60 };

export const ACHIEVEMENT_BONUS = 0.01; // production per achievement

export const AUTOPILOT = { every: 2 };

export const SAVE = { every: 10 };
