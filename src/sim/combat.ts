import {
  BLOATER, BOSS, BOSSES, BUILDINGS, GRID, HORDE, PERK_FX, SPIKE_DPS, STRIKE, ZOMBIES, type WeaponDef, type ZombieKind,
} from '../config';
import {
  gain, caps, levelMult, perk, rand, strikeDamage, type Building, type GameState, type Side, type Zombie,
} from '../state';
import { emit } from './events';
import { N, buildingAt, cellOf, cellX, cellY, centre, isSolid, lookup, touch } from './grid';
import { bruteField, damagePaths, mainField } from './pathing';
import { guardMult, injure } from './survivors';
import { jobOf } from './economy';

// ---- spawning -------------------------------------------------------------

export function spawn(s: GameState, kind: ZombieKind, x: number, y: number): Zombie {
  const d = ZOMBIES[kind];
  const hp = d.hp * s.horde.hpMult;
  const z: Zombie = {
    id: s.nextId++, kind, x, y, hp, maxHp: hp,
    ox: (rand(s) - 0.5) * 0.5, oy: (rand(s) - 0.5) * 0.5,
    aggro: rand(s) < HORDE.aggro, wallsLeft: kind === 'brute' ? HORDE.bruteWalls : 0,
    boss: kind === 'boss' ? Math.max(0, s.horde.boss) : -1,
    special: kind === 'boss' ? BOSSES[Math.max(0, s.horde.boss)].every : 0, charge: 0,
  };
  s.zombies.push(z);
  return z;
}

function spawnAtSide(s: GameState, kind: ZombieKind, side: Side) {
  const along = 2 + rand(s) * (GRID.size - 4);
  const out = 0.4 + rand(s) * 1.2;
  const far = GRID.size + out;
  if (side === 'n') spawn(s, kind, along, -out);
  else if (side === 's') spawn(s, kind, along, far);
  else if (side === 'w') spawn(s, kind, -out, along);
  else spawn(s, kind, far, along);
}

// ---- damage ---------------------------------------------------------------

function hurtBuilding(s: GameState, b: Building, amount: number, by: ZombieKind) {
  if (b.rubble) return;
  if (b.kind === 'hq') s.tally.hqDamage[by] = (s.tally.hqDamage[by] ?? 0) + Math.min(amount, Math.max(0, b.hp));
  b.hp -= amount;
  damagePaths(s);
  if (b.hp > 0) return;
  b.hp = 0;
  if (b.kind === 'hq') return; // tick() sees this and ends the night
  b.rubble = true;
  s.tally.lost[b.kind] = (s.tally.lost[b.kind] ?? 0) + 1;
  const c = centre(b);
  if (BUILDINGS[b.kind].turret) {
    for (const name of injure(s, b)) {
      s.tally.injured.push(name);
      emit(s, { t: 'injured', name });
    }
  }
  touch(s);
  emit(s, { t: 'destroyed', kind: b.kind, x: c.x, y: c.y });
}

/** Marks a zombie dead; `sweep` removes it at the end of the tick. */
function hurtZombie(s: GameState, z: Zombie, amount: number) {
  if (z.hp <= 0) return;
  z.hp -= amount;
  if (z.hp > 0) return;
  s.tally.kills++;
  s.meta.kills++;
  emit(s, { t: 'kill', kind: z.kind, x: z.x, y: z.y });
  if (z.kind === 'bloater') burst(s, z);
  if (z.kind === 'boss') {
    const parts = BOSS.partsBase + BOSS.partsPerNight * s.night;
    s.tally.parts += parts;
    gain(s, 'parts', parts, caps(s).parts);
    emit(s, { t: 'gain', res: 'parts', amount: parts, x: z.x, y: z.y });
  }
}

function burst(s: GameState, z: Zombie) {
  emit(s, { t: 'blast', x: z.x, y: z.y, r: BLOATER.radius, big: true });
  for (const b of [...s.buildings]) {
    const h = BUILDINGS[b.kind].size / 2;
    const dx = Math.max(0, Math.abs(z.x - b.x - h) - h);
    const dy = Math.max(0, Math.abs(z.y - b.y - h) - h);
    if (dx * dx + dy * dy <= BLOATER.radius ** 2) hurtBuilding(s, b, BLOATER.damage * s.horde.dmgMult, 'bloater');
  }
}

// ---- zombies --------------------------------------------------------------

const edgeDist = (z: Zombie, b: Building) => {
  const h = BUILDINGS[b.kind].size / 2;
  return Math.hypot(Math.max(0, Math.abs(z.x - b.x - h) - h), Math.max(0, Math.abs(z.y - b.y - h) - h));
};

function solidCell(s: GameState, x: number, y: number) {
  return isSolid(buildingAt(s, Math.floor(x), Math.floor(y)));
}

/** Moves without ever entering a standing building or leaving the padded map. */
function shift(s: GameState, z: Zombie, dx: number, dy: number) {
  const lo = 0.1 - GRID.pad;
  const hi = GRID.size + GRID.pad - 0.1;
  const nx = Math.min(hi, Math.max(lo, z.x + dx));
  const ny = Math.min(hi, Math.max(lo, z.y + dy));
  if (!solidCell(s, nx, ny)) { z.x = nx; z.y = ny; }
  else if (!solidCell(s, nx, z.y)) z.x = nx;
  else if (!solidCell(s, z.x, ny)) z.y = ny;
}

function separate(s: GameState) {
  const cells = new Map<number, Zombie[]>();
  for (const z of s.zombies) {
    const c = cellOf(Math.floor(z.x), Math.floor(z.y));
    const list = cells.get(c);
    if (list) list.push(z); else cells.set(c, [z]);
  }
  const near = [0, 1, N - 1, N, N + 1];
  for (const [c, list] of cells) {
    for (const off of near) {
      const other = cells.get(c + off);
      if (!other) continue;
      for (let i = 0; i < list.length; i++) {
        for (let j = off === 0 ? i + 1 : 0; j < other.length; j++) {
          const a = list[i];
          const b = other[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const min = (ZOMBIES[a.kind].radius + ZOMBIES[b.kind].radius) * HORDE.separation * 1.6;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2) || 0.01;
          const push = Math.min(0.03, (min - d) * 0.25);
          const ux = d2 ? dx / d : 1;
          const uy = d2 ? dy / d : 0;
          shift(s, a, -ux * push, -uy * push);
          shift(s, b, ux * push, uy * push);
        }
      }
    }
  }
}

function moveZombies(s: GameState, dt: number) {
  const at = lookup(s).at;
  const main = mainField(s);
  const rage = s.horde.dmgMult * (1 + HORDE.restlessGrowth * Math.max(0, s.clock - HORDE.restlessAfter));
  // Spitters shoot over walls at anything worth hitting.
  const prey = s.buildings.filter((b) => b.kind !== 'wall' && !b.rubble && !BUILDINGS[b.kind].walkable);
  for (const z of s.zombies) {
    if (z.hp <= 0) continue;
    const d = ZOMBIES[z.kind];
    if (z.kind === 'boss') bossMove(s, z, dt);
    const tx = Math.floor(z.x);
    const ty = Math.floor(z.y);
    const c = cellOf(tx, ty);

    const floor = at[c];
    if (floor && floor.kind === 'spikes' && !floor.rubble) {
      hurtZombie(s, z, SPIKE_DPS * levelMult(floor.level) * dt);
      if (z.hp <= 0) continue;
    }

    let victim: Building | null = null;
    if (d.range) {
      let bestD = d.range;
      for (const b of prey) {
        const e = b.rubble ? Infinity : edgeDist(z, b);
        if (e <= bestD) { bestD = e; victim = b; }
      }
      if (victim) {
        const before = Math.floor(z.special);
        z.special += dt;
        if (Math.floor(z.special) !== before) {
          const m = centre(victim);
          emit(s, { t: 'spit', x: z.x, y: z.y, tx: m.x, ty: m.y });
        }
      }
    } else if (z.aggro && z.kind !== 'boss') {
      let near = HORDE.grabReach;
      for (let ay = -1; ay <= 1; ay++) for (let ax = -1; ax <= 1; ax++) {
        const b = buildingAt(s, tx + ax, ty + ay);
        if (!b || b.kind === 'wall' || !isSolid(b)) continue;
        const e = edgeDist(z, b);
        if (e < near) { near = e; victim = b; }
      }
    }

    if (!victim) {
      const field = z.wallsLeft > 0 ? bruteField(s) : main;
      const n = field.next[c];
      if (n < 0) continue;
      const b = at[n];
      if (b && isSolid(b)) {
        if (edgeDist(z, b) <= d.radius + 0.12) victim = b;
        else {
          const speed = d.speed * dt;
          const m = centre(b);
          const len = Math.hypot(m.x - z.x, m.y - z.y) || 1;
          shift(s, z, ((m.x - z.x) / len) * speed, ((m.y - z.y) / len) * speed);
        }
      } else {
        const gx = cellX(n) + 0.5 + z.ox;
        const gy = cellY(n) + 0.5 + z.oy;
        const dx = gx - z.x;
        const dy = gy - z.y;
        const len = Math.hypot(dx, dy) || 1;
        const speed = Math.min(len, d.speed * (z.charge > 0 ? BOSS.chargeSpeed : 1) * dt);
        shift(s, z, (dx / len) * speed, (dy / len) * speed);
      }
    }
    if (victim) {
      if (z.kind === 'bloater') { hurtZombie(s, z, z.hp); continue; }
      hurtBuilding(s, victim, d.dps * rage * dt, z.kind);
      if (victim.rubble && victim.kind === 'wall' && z.wallsLeft > 0) z.wallsLeft--;
    }
  }
  separate(s);
}

function bossMove(s: GameState, z: Zombie, dt: number) {
  if (z.charge > 0) z.charge -= dt;
  z.special -= dt;
  if (z.special > 0) return;
  const def = BOSSES[z.boss];
  z.special = def.every;
  emit(s, { t: 'bossMove', name: def.name, move: def.move, x: z.x, y: z.y });
  if (def.move === 'summon') {
    for (let i = 0; i < BOSS.summonCount && s.zombies.length < HORDE.cap; i++) {
      const w = spawn(s, 'walker', z.x, z.y);
      shift(s, w, w.ox * 2, w.oy * 2);
    }
  } else if (def.move === 'charge') z.charge = BOSS.chargeTime;
  else if (def.move === 'quake') {
    for (const b of [...s.buildings]) {
      if (b.rubble || edgeDist(z, b) > BOSS.quakeRadius) continue;
      b.stun = BOSS.quakeStun;
      hurtBuilding(s, b, BOSS.quakeDamage * s.horde.dmgMult, 'boss');
    }
    emit(s, { t: 'blast', x: z.x, y: z.y, r: BOSS.quakeRadius, big: true });
  } else {
    for (const o of s.zombies) {
      if (o.hp > 0 && Math.hypot(o.x - z.x, o.y - z.y) <= BOSS.mendRadius) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * BOSS.mendShare);
    }
  }
}

// ---- turrets --------------------------------------------------------------

/** Damage of one shot, with level, perk and guard. Shared with the info panel. */
export function shotDamage(s: GameState, b: Building): number {
  const w = BUILDINGS[b.kind].turret!;
  let k = levelMult(b.level) * (1 + PERK_FX.ballistics * perk(s, 'ballistics'));
  for (const p of s.survivors) if (p.job === b.id && jobOf(s, p)) k *= guardMult(p);
  return w.damage * k;
}

function pickTarget(s: GameState, b: Building, w: WeaponDef, dist: Float64Array): Zombie | null {
  const m = centre(b);
  const r2 = w.range * w.range;
  let best: Zombie | null = null;
  let score = -Infinity;
  for (const z of s.zombies) {
    if (z.hp <= 0) continue;
    const d2 = (z.x - m.x) ** 2 + (z.y - m.y) ** 2;
    if (d2 > r2) continue;
    // Snipers go for the toughest, flames for the nearest, the rest for whoever is furthest along.
    const v = b.kind === 'sniper' ? z.hp : w.cone ? -d2 : -dist[cellOf(Math.floor(z.x), Math.floor(z.y))];
    if (v > score) { score = v; best = z; }
  }
  return best;
}

function fireTurrets(s: GameState, dt: number) {
  if (!s.zombies.length) return;
  const { dist } = mainField(s);
  for (const b of s.buildings) {
    const w = BUILDINGS[b.kind].turret;
    if (!w || b.rubble) continue;
    if (b.stun > 0) { b.stun -= dt; continue; }
    b.cd -= dt;
    if (b.cd > 0) continue;
    const z = pickTarget(s, b, w, dist);
    if (!z) { b.cd = 0; continue; }
    b.cd += w.every;
    const m = centre(b);
    b.aim = Math.atan2(z.y - m.y, z.x - m.x);
    const dmg = shotDamage(s, b);
    if (w.cone) {
      for (const o of s.zombies) {
        const dx = o.x - m.x;
        const dy = o.y - m.y;
        if (dx * dx + dy * dy > w.range * w.range) continue;
        let da = Math.abs(Math.atan2(dy, dx) - b.aim);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (da <= w.cone) hurtZombie(s, o, dmg);
      }
      emit(s, { t: 'shot', kind: b.kind, x: m.x, y: m.y, tx: z.x, ty: z.y });
    } else if (w.chain) {
      const pts = [m.x, m.y];
      const hit = new Set<Zombie>();
      let cur: Zombie | null = z;
      while (cur && hit.size < w.chain) {
        hit.add(cur);
        pts.push(cur.x, cur.y);
        hurtZombie(s, cur, dmg);
        let next: Zombie | null = null;
        let nd = w.chainRange! ** 2;
        for (const o of s.zombies) {
          if (o.hp <= 0 || hit.has(o)) continue;
          const d2 = (o.x - cur.x) ** 2 + (o.y - cur.y) ** 2;
          if (d2 < nd) { nd = d2; next = o; }
        }
        cur = next;
      }
      emit(s, { t: 'arc', pts });
    } else {
      emit(s, { t: 'shot', kind: b.kind, x: m.x, y: m.y, tx: z.x, ty: z.y });
      if (z.kind !== 'boss' && z.kind !== 'brute') {
        const kick = HORDE.knockback * (b.kind === 'sniper' ? 5 : 1);
        shift(s, z, Math.cos(b.aim) * kick, Math.sin(b.aim) * kick);
      }
      hurtZombie(s, z, dmg);
    }
  }
}

// ---- airstrike ------------------------------------------------------------

export function callStrike(s: GameState, x: number, y: number): boolean {
  if (s.phase !== 'night' || s.strikes <= 0) return false;
  s.strikes--;
  s.pendingStrikes.push({ x, y, t: STRIKE.delay });
  emit(s, { t: 'strikeCalled', x, y });
  return true;
}

function dropStrikes(s: GameState, dt: number) {
  for (const p of s.pendingStrikes) {
    p.t -= dt;
    if (p.t > 0) continue;
    emit(s, { t: 'blast', x: p.x, y: p.y, r: STRIKE.radius, big: true });
    for (const z of s.zombies) {
      if (Math.hypot(z.x - p.x, z.y - p.y) <= STRIKE.radius + ZOMBIES[z.kind].radius) hurtZombie(s, z, strikeDamage(s));
    }
  }
  s.pendingStrikes = s.pendingStrikes.filter((p) => p.t > 0);
}

/** One step of the night. Returns how it ended, or null while it goes on. */
export function tickCombat(s: GameState, dt: number): 'won' | 'lost' | null {
  while (s.spawns.length && s.spawns[0].t <= s.clock && s.zombies.length < HORDE.cap) {
    const next = s.spawns.shift()!;
    spawnAtSide(s, next.kind, next.side);
  }
  moveZombies(s, dt);
  fireTurrets(s, dt);
  dropStrikes(s, dt);
  s.zombies = s.zombies.filter((z) => z.hp > 0);
  if (s.buildings.some((b) => b.kind === 'hq' && b.hp <= 0)) return 'lost';
  return s.zombies.length || s.spawns.length ? null : 'won';
}
