import { describe, expect, it } from 'vitest';
import { BUILDINGS, COSTS, DAY, GRID, OFFLINE, SURVIVORS, TICK } from '../src/config';
import { decode, encode, exportText, importText } from '../src/save';
import {
  buildCost, caps, makeBuilding, maxHp, newMeta, newSettings, upgradeCost, type GameState,
} from '../src/state';
import { expand, fix, fixCost, move, place, placeRefusal, sell, upgrade } from '../src/sim/build';
import { callStrike, spawn } from '../src/sim/combat';
import { rates } from '../src/sim/economy';
import { buildingAt, touch } from '../src/sim/grid';
import { trace } from '../src/sim/pathing';
import { applyOffline, evacuate, offlineGain, payout } from '../src/sim/prestige';
import { autoAssign } from '../src/sim/survivors';
import { tick } from '../src/sim/tick';
import { beginRun, composeHorde, lossTip, startNight } from '../src/sim/waves';

const rich = (seed = 7): GameState => {
  const s = beginRun(seed);
  s.res = { scrap: 1e6, food: 1e5, parts: 1e5 };
  return s;
};
const add = (s: GameState, kind: Parameters<typeof makeBuilding>[1], x: number, y: number, level = 1) => {
  const b = makeBuilding(s, kind, x, y);
  b.level = level;
  b.hp = maxHp(s, b);
  s.buildings.push(b);
  touch(s);
  return b;
};
const run = (s: GameState, seconds: number) => { for (let t = 0; t < seconds; t += TICK) tick(s, TICK); };

describe('costs', () => {
  it('grow 15% per copy, except walls', () => {
    const s = rich();
    expect(buildCost(s, 'gun').scrap).toBe(75);
    place(s, 'gun', 8, 8);
    expect(buildCost(s, 'gun').scrap).toBe(Math.round(75 * 1.15));
    place(s, 'wall', 7, 7);
    expect(buildCost(s, 'wall').scrap).toBe(BUILDINGS.wall.scrap);
  });
  it('grow 60% per level, with parts for turrets from level 3', () => {
    expect(upgradeCost({ kind: 'scrapyard', level: 2 })).toEqual({ scrap: Math.round(40 * 1.6 ** 2), parts: 0 });
    expect(upgradeCost({ kind: 'gun', level: 1 }).parts).toBe(0);
    expect(upgradeCost({ kind: 'gun', level: 2 }).parts).toBeGreaterThan(0);
  });
  it('are taken when building and 75% comes back when selling', () => {
    const s = rich();
    const b = place(s, 'gun', 8, 8)!;
    upgrade(s, b);
    const spent = b.spentScrap;
    expect(s.res.scrap).toBe(1e6 - spent);
    sell(s, b);
    expect(s.res.scrap).toBe(1e6 - spent + Math.floor(spent * 0.75));
  });
  it('are always within the storage limit', () => {
    const s = beginRun(3);
    for (let n = 1; n <= 40; n++) {
      s.night = n;
      for (const [kind, d] of Object.entries(BUILDINGS)) {
        if (kind === 'hq' || d.unlock > n) continue;
        expect(caps(s).scrap).toBeGreaterThanOrEqual(d.scrap);
        expect(caps(s).parts).toBeGreaterThanOrEqual(d.parts);
      }
    }
  });
});

describe('building rules', () => {
  it('gives a reason for every refusal', () => {
    const s = rich();
    expect(placeRefusal(s, 'gun', 2, 2)).toMatch(/Expand/);
    expect(placeRefusal(s, 'gun', GRID.hqX, GRID.hqY)).toMatch(/already/);
    expect(placeRefusal(s, 'tesla', 8, 8)).toMatch(/night 18/);
    s.res.scrap = 10;
    expect(placeRefusal(s, 'gun', 8, 8)).toMatch(/65 more scrap/);
    startNight(s);
    expect(placeRefusal(s, 'wall', 8, 8)).toMatch(/night/);
  });
  it('opens land one ring at a time and moves for free', () => {
    const s = rich();
    expect(expand(s)).toBe(true);
    expect(placeRefusal(s, 'gun', 5, 5)).toBeNull();
    const b = place(s, 'gun', 5, 5)!;
    const before = s.res.scrap;
    expect(move(s, b, 6, 6)).toBe(true);
    expect(s.res.scrap).toBe(before);
    expect(buildingAt(s, 6, 6)).toBe(b);
    expect(buildingAt(s, 5, 5)).toBeNull();
  });
  it('rebuilds rubble for 30% of what was spent', () => {
    const s = rich();
    const b = place(s, 'gun', 8, 8)!;
    b.rubble = true;
    b.hp = 0;
    expect(fixCost(s, b)).toBe(Math.ceil(75 * COSTS.rubbleShare));
    fix(s, b);
    expect(b.hp).toBe(maxHp(s, b));
  });
});

describe('production and food', () => {
  it('pays workers by skill and halves at night', () => {
    const s = beginRun(5);
    s.survivors.forEach((p) => { p.trait = 'tough'; p.skills.labour = 4; p.job = null; });
    const yard = add(s, 'scrapyard', 8, 8);
    s.survivors[0].job = yard.id;
    const idle = SURVIVORS.scavenge * 2;
    const one = BUILDINGS.scrapyard.output! * (1 + 4 * SURVIVORS.skillBonus);
    expect(rates(s, false).scrap).toBeCloseTo(one + idle);
    expect(rates(s, true).scrap).toBeCloseTo((one + idle) * DAY.nightProduction);
    yard.level = 2;
    expect(rates(s, false).scrap).toBeCloseTo(one * 1.35 + idle);
  });
  it('halves work with no food, and nobody dies', () => {
    const s = beginRun(5);
    const yard = add(s, 'scrapyard', 8, 8);
    s.survivors[0].job = yard.id;
    const fed = rates(s, false).scrap;
    s.res.food = 0;
    expect(rates(s, false).scrap).toBeCloseTo(fed / 2);
    const n = s.survivors.length;
    run(s, 60);
    expect(s.res.food).toBe(0);
    expect(s.survivors.length).toBe(n);
  });
  it('auto-assign keeps food positive and everyone busy', () => {
    const s = beginRun(5);
    add(s, 'scrapyard', 8, 8);
    add(s, 'farm', 9, 8);
    add(s, 'gun', 10, 8);
    autoAssign(s);
    expect(rates(s, false).food).toBeGreaterThan(0);
    expect(s.survivors.every((p) => p.job !== null)).toBe(true);
  });
});

describe('flow field', () => {
  const wallRing = (s: GameState, gap?: [number, number]) => {
    for (let i = 7; i <= 16; i++) for (const [x, y] of [[i, 7], [i, 16], [7, i], [16, i]]) {
      if (!(gap && gap[0] === x && gap[1] === y) && !buildingAt(s, x, y)) add(s, 'wall', x, y);
    }
  };
  const walls = (s: GameState, path: { x: number; y: number }[]) => path.filter((p) => buildingAt(s, p.x, p.y)?.kind === 'wall').length;

  it('walks straight in on open ground', () => {
    const s = rich();
    const path = trace(s, 11, 0);
    expect(path.length).toBeLessThanOrEqual(12);
    expect(buildingAt(s, path.at(-1)!.x, path.at(-1)!.y)?.kind).toBe('hq');
  });
  it('takes the long way round through a gap', () => {
    const s = rich();
    wallRing(s, [11, 16]);
    const path = trace(s, 6, 3);
    expect(walls(s, path)).toBe(0);
    expect(path.some((p) => p.x === 11 && p.y === 16)).toBe(true);
  });
  it('breaks through exactly one wall when sealed in', () => {
    const s = rich();
    wallRing(s);
    expect(walls(s, trace(s, 11, 0))).toBe(1);
  });
  it('breaks through rather than walk an absurd distance', () => {
    const s = rich();
    s.horde.dmgMult = 20; // strong zombies make light work of a level 1 wall
    for (let i = 3; i <= 20; i++) for (const [x, y] of [[i, 3], [i, 20], [3, i], [20, i]]) {
      if ((x !== 11 || y !== 20) && !buildingAt(s, x, y)) add(s, 'wall', x, y);
    }
    expect(walls(s, trace(s, 11, 0))).toBe(1); // about 36 tiles round, or one weak wall
    s.horde.dmgMult = 1;
    touch(s);
    expect(walls(s, trace(s, 11, 0))).toBe(0); // the same wall is worth walking round when it holds
  });
  it('picks the weakest wall', () => {
    const s = rich();
    wallRing(s);
    const weak = buildingAt(s, 13, 7)!;
    weak.hp = 5;
    touch(s);
    expect(trace(s, 11, 0).some((p) => p.x === 13 && p.y === 7)).toBe(true);
  });
});

describe('nights', () => {
  it('are the same for the same seed', () => {
    const play = () => {
      const s = rich(42);
      add(s, 'gun', 9, 9);
      startNight(s);
      run(s, 60);
      return encode(s, 0);
    };
    expect(play()).toBe(play());
    expect(composeHorde(1, 9)).toEqual(composeHorde(1, 9));
  });
  it('a loss takes a quarter, keeps the night and always leaves a way to earn', () => {
    const s = beginRun(9);
    s.night = 14;
    s.horde = composeHorde(s.seed, 14);
    const yard = add(s, 'scrapyard', 10, 10);
    yard.rubble = true;
    startNight(s);
    s.res.scrap = 400;
    s.clock = 1;
    s.buildings[0].hp = 0;
    tick(s, TICK);
    expect(s.phase).toBe('day');
    expect(s.night).toBe(14);
    expect(s.report?.won).toBe(false);
    expect(s.res.scrap).toBeCloseTo(300, -1);
    expect(yard.rubble).toBe(false);
    s.losses = 2;
    expect(lossTip(s).length).toBeGreaterThan(20);
  });
  it('a loss reopens every scrapyard and farm, even when one was still standing', () => {
    const s = rich();
    const yard = add(s, 'scrapyard', 9, 9, 6);
    add(s, 'scrapyard', 14, 9);
    const gun = add(s, 'gun', 9, 14);
    startNight(s);
    yard.rubble = gun.rubble = true;
    s.buildings[0].hp = 0;
    tick(s, TICK);
    expect(s.report?.won).toBe(false);
    expect(yard.rubble).toBe(false);
    expect(yard.level).toBe(6);
    expect(gun.rubble).toBe(true);
  });

  it('an airstrike is used up and hurts what is under it', () => {
    const s = beginRun(9);
    startNight(s);
    s.spawns = [];
    spawn(s, 'walker', 4, 4);
    spawn(s, 'walker', 20, 20);
    expect(callStrike(s, 4, 4)).toBe(true);
    expect(callStrike(s, 4, 4)).toBe(false);
    run(s, 1);
    expect(s.zombies.length).toBe(1);
  });
  it('a spiked maze beats an open base with half as many turrets again', () => {
    const guns: [number, number][] = [[10, 13], [13, 13], [10, 10], [13, 10], [10, 11], [13, 12], [11, 13], [12, 13], [10, 12]];
    const fight = (seed: number, maze: boolean) => {
      const s = beginRun(seed);
      s.night = 9;
      s.horde = composeHorde(seed, 9);
      for (const [x, y] of guns.slice(0, maze ? 6 : 9)) add(s, 'gun', x, y, 2);
      if (maze) {
        // Two rings with their gaps on opposite sides, and spikes along part of the lane between.
        const ring = (a: number, b: number, gy: number) => {
          for (let i = a; i <= b; i++) for (const [x, y] of [[i, a], [i, b], [a, i], [b, i]]) {
            if ((x !== 11 || y !== gy) && !buildingAt(s, x, y)) add(s, 'wall', x, y);
          }
        };
        ring(7, 16, 16);
        ring(9, 14, 9);
        for (let x = 8; x <= 15; x++) add(s, 'spikes', x, 8);
      }
      startNight(s);
      let least = 1;
      while (s.phase === 'night') {
        tick(s, TICK);
        if (s.phase === 'night') least = Math.min(least, s.buildings[0].hp / BUILDINGS.hq.hp);
      }
      return s.report!.won ? least : 0;
    };
    let maze = 0;
    let open = 0;
    for (let seed = 1; seed <= 12; seed++) { maze += fight(seed, true); open += fight(seed, false); }
    expect(maze).toBeGreaterThan(open);
    expect(maze / 12).toBeGreaterThan(0.8);
  });
});

describe('prestige', () => {
  it('pays by best night and applies on the next run', () => {
    expect(payout(4)).toBe(1);
    expect(payout(15)).toBe(8);
    expect(payout(30)).toBeGreaterThan(payout(15) * 2);
    const s = rich();
    s.best = 15;
    const keep = s.survivors[1];
    keep.skills.combat = 9;
    s.settings.mute = true;
    const n = evacuate(s, [keep.id]);
    expect(n.meta).toMatchObject({ legacy: 8, earned: 8, runs: 1 });
    expect(n.night).toBe(1);
    expect(n.res.scrap).toBe(100);
    expect(n.settings.mute).toBe(true);
    expect(n.survivors.filter((p) => p.name === keep.name && p.skills.combat === 9).length).toBe(1);
  });
  it('perks change the start of a run', () => {
    const meta = { ...newMeta(), perks: { headStart: 2, veterans: 1, skipAhead: 1 } };
    const s = beginRun(1, meta, newSettings());
    expect(s.night).toBe(5);
    expect(s.res.scrap).toBeGreaterThan(700);
    expect(s.survivors.length).toBeGreaterThan(4);
  });
});

describe('time away', () => {
  const base = () => {
    const s = beginRun(5);
    add(s, 'scrapyard', 8, 8);
    add(s, 'farm', 9, 8);
    autoAssign(s);
    return s;
  };
  it('pays half of day production', () => {
    const s = base();
    expect(offlineGain(s, 600).scrap).toBe(Math.floor(rates(s, false).scrap * OFFLINE.rate * 600));
  });
  it('stops at 8 hours and at triple storage, and never subtracts', () => {
    const s = base();
    expect(offlineGain(s, 1e9)).toMatchObject({ counted: 8 * 3600 });
    applyOffline(s, 1e9);
    expect(s.res.scrap).toBeLessThanOrEqual(caps(s).scrap * OFFLINE.capMult);
    expect(s.res.scrap).toBeGreaterThan(caps(s).scrap);
    s.survivors.forEach((p) => (p.job = null));
    expect(offlineGain(s, 3600).food).toBe(0);
  });
  it('treats a clock that went backwards as no time', () => {
    expect(offlineGain(base(), -5000)).toMatchObject({ scrap: 0, food: 0, parts: 0 });
    expect(offlineGain(base(), NaN).scrap).toBe(0);
  });
});

describe('saves', () => {
  it('round-trip by day and in the middle of a night, then play on identically', () => {
    for (const when of ['day', 'night']) {
      const s = rich(21);
      add(s, 'gun', 9, 9);
      if (when === 'night') startNight(s);
      run(s, 14);
      const copy = decode(encode(s, 123))!;
      expect(copy.savedAt).toBe(123);
      expect(copy.state).toEqual(s);
      expect(importText(exportText(s, 1))!.state).toEqual(s);
      run(s, 5);
      run(copy.state, 5);
      expect(copy.state).toEqual(s);
    }
  });
  it('upgrade from version 1', () => {
    const f = JSON.parse(encode(rich(), 5));
    f.version = 1;
    delete f.state.ghosts;
    delete f.state.autopilotT;
    delete f.state.carried;
    delete f.state.settings.autopilot;
    delete f.state.meta.blueprint;
    const up = decode(JSON.stringify(f))!;
    expect(up.version).toBe(2);
    expect(up.state.ghosts).toEqual([]);
    expect(up.state.settings.autopilot).toBe(true);
  });
  it('reject damaged or foreign text', () => {
    for (const bad of ['', 'nonsense', '{}', '{"version":99}', '{"version":2,"state":{}}']) expect(decode(bad)).toBeNull();
    expect(importText('%%%')).toBeNull();
  });
});

