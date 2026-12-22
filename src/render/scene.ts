import { BOSSES, BUILDINGS, DAY, GRID, STRIKE, ZOMBIES, type BuildingKind } from '../config';
import { maxHp, type Building, type GameState, type Side } from '../state';
import { moveRefusal, placeRefusal } from '../sim/build';
import { buildingAt, centre, land, lookup, revOf } from '../sim/grid';
import { trace } from '../sim/pathing';
import { Camera } from './camera';
import { Crowd } from './crowd';
import { Effects } from './effects';
import { C } from './palette';
import {
  GROUND_MARGIN, HEAD, barrelSprite, buildingSprite, glowSprite, groundSprite, personSprite, rubbleSprite, zombieSprite,
} from './sprites';

export type Mode =
  | { t: 'look' }
  | { t: 'place'; kind: BuildingKind }
  | { t: 'move'; id: number }
  | { t: 'strike' };

/** What the interface wants shown on top of the world. */
export interface View {
  mode: Mode;
  hover: { x: number; y: number } | null; // world position under the pointer
  selected: number | null;
  bubble: { id: number; text: string } | null;
}

interface Shown { x: number; y: number; hp: number; flash: number; step: number; left: boolean }

const LIT: Partial<Record<BuildingKind, number>> = {
  hq: 9, bunkhouse: 4, farm: 3, scrapyard: 3.6, storehouse: 3.4, workshop: 4.2, clinic: 4.2, radio: 3.6,
  gun: 4, flame: 4.6, sniper: 4, tesla: 5,
};

/**
 * Lowers the map's resolution when the device cannot keep up, and undoes the
 * step if it did not help (a phone in low power mode is capped at 30 fps
 * whatever we draw). Text stays sharp: the interface is HTML.
 */
class Sharpness {
  limit = 2;
  private time = 0;
  private frames = 0;
  private before = 0; // ms per frame before the last step down
  private back = 2;
  private done = false;
  private wait = 3; // seconds; loading is always uneven

  /** Call once a frame. True when the canvas should be resized. */
  watch(dt: number, dpr: number): boolean {
    if (this.done || (this.wait -= dt) > 0) return false;
    this.time += dt;
    this.frames++;
    if (this.time < 1.2) return false;
    const ms = (this.time / this.frames) * 1000;
    this.time = this.frames = 0;
    if (this.before && ms > this.before * 0.92) {
      this.limit = this.back;
      this.done = true;
      return true;
    }
    this.before = 0;
    if (ms < 21 || dpr <= 0.75) return false;
    this.before = ms;
    this.back = dpr;
    this.limit = Math.max(0.75, dpr * 0.75);
    return true;
  }
}

export class Scene {
  readonly cam = new Camera();
  readonly fx = new Effects();
  readonly crowd = new Crowd();
  private shown = new Map<number, Shown>();
  private hpSeen = new Map<number, { hp: number; flash: number }>();
  private dark = document.createElement('canvas');
  private night = 0; // 0 by day, 1 at full darkness
  private t = 0;
  private dpr = 1;
  private sharp = new Sharpness();
  private paths: { key: string; lines: { x: number; y: number }[][] } = { key: '', lines: [] };
  private c: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement) { this.c = canvas.getContext('2d', { alpha: false })!; }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(this.sharp.limit, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.dark.width = Math.max(1, Math.round(r.width / 3));
    this.dark.height = Math.max(1, Math.round(r.height / 3));
    this.cam.resize(r.width, r.height);
  }

  /** Forgets everything remembered about the previous state (new run, import). */
  reset() {
    this.shown.clear(); this.hpSeen.clear(); this.crowd.walkers.clear();
    this.fx.particles = []; this.fx.labels = [];
  }

  draw(s: GameState, view: View, dt: number, simDt: number) {
    const { c, cam, fx } = this;
    this.t += dt;
    if (this.sharp.watch(dt, this.dpr)) this.resize();
    fx.update(simDt > 0 ? Math.max(dt, simDt) : dt);
    this.crowd.update(s, simDt);
    const dusk = s.phase === 'day' ? Math.max(0, 1 - s.clock / 12) * 0.55 : 1;
    this.night += (dusk - this.night) * Math.min(1, dt * 2.5);

    const shx = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const shy = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const z = cam.zoom * this.dpr;
    const ox = this.canvas.width / 2 - (cam.x + shx) * z;
    const oy = this.canvas.height / 2 - (cam.y + shy) * z;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const m = GROUND_MARGIN;
    const far = (GRID.size + m) * z;
    if (ox > m * z || oy > m * z || ox + far < this.canvas.width || oy + far < this.canvas.height) {
      c.fillStyle = C.void;
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    c.setTransform(z, 0, 0, z, ox, oy);
    c.imageSmoothingEnabled = true;

    c.drawImage(groundSprite(), -m, -m, GRID.size + m * 2, GRID.size + m * 2);
    this.drawLand(s, view);
    this.drawPaths(s, view);

    // Flat things first, then everything upright from back to front.
    const upright: { y: number; b?: Building; p?: number; z?: number }[] = [];
    for (const b of s.buildings) {
      const size = BUILDINGS[b.kind].size;
      if (b.rubble) c.drawImage(rubbleSprite(size), b.x, b.y, size, size);
      else if (b.kind === 'spikes') this.drawBuilding(s, b, dt);
      else upright.push({ y: b.y + size - 0.15, b });
    }
    for (const [id, w] of this.crowd.walkers) upright.push({ y: w.onPost ? w.y + 0.62 : w.y + 0.29, p: id });
    this.trackZombies(s, dt, simDt);
    s.zombies.forEach((zb, i) => { const v = this.shown.get(zb.id)!; upright.push({ y: v.y + 0.29, z: i }); });
    upright.sort((a, b) => a.y - b.y);
    for (const u of upright) {
      if (u.b) this.drawBuilding(s, u.b, dt);
      else if (u.p !== undefined) this.drawPerson(s, u.p);
      else this.drawZombie(s, u.z!);
    }
    this.drawOutlines(s, view);
    fx.drawWorld(c);
    this.drawDarkness(s, z, ox, oy);
    c.setTransform(z, 0, 0, z, ox, oy);
    fx.drawBright(c);
    this.drawBars(s);
    this.drawStrikes(s, view);
    this.drawGhost(s, view);
    this.drawArrows(s);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawLabels(s, view);
  }

  // ---- ground overlays ----------------------------------------------------

  private drawLand(s: GameState, view: View) {
    const { c } = this;
    const { min, max } = land(s);
    const size = max - min + 1;
    if (size < GRID.size) {
      c.fillStyle = 'rgba(10,38,46,.4)';
      c.beginPath();
      c.rect(0, 0, GRID.size, GRID.size);
      c.rect(min, min, size, size);
      c.fill('evenodd');
    }
    c.strokeStyle = 'rgba(255,200,103,.5)';
    c.lineWidth = 0.05;
    c.setLineDash([0.35, 0.25]);
    c.strokeRect(min, min, size, size);
    c.setLineDash([]);
    if (view.mode.t === 'place' || view.mode.t === 'move') {
      c.strokeStyle = 'rgba(243,236,216,.12)';
      c.lineWidth = 0.02;
      c.beginPath();
      for (let i = min; i <= max + 1; i++) { c.moveTo(i, min); c.lineTo(i, max + 1); c.moveTo(min, i); c.lineTo(max + 1, i); }
      c.stroke();
    }
  }

  /** The route the next horde would take, shown while you are arranging things. */
  private drawPaths(s: GameState, view: View) {
    if (s.phase !== 'day' || (view.mode.t !== 'place' && view.mode.t !== 'move')) return;
    const key = `${s.seed}:${s.night}:${revOf(s)}`;
    if (this.paths.key !== key) {
      const from: Record<Side, [number, number][]> = {
        n: [[6, -1], [17, -1]], s: [[6, GRID.size], [17, GRID.size]], w: [[-1, 6], [-1, 17]], e: [[GRID.size, 6], [GRID.size, 17]],
      };
      this.paths = { key, lines: s.horde.sides.flatMap((d) => from[d].map(([x, y]) => trace(s, x, y))) };
    }
    const { c } = this;
    c.strokeStyle = 'rgba(255,77,71,.55)';
    c.lineWidth = 0.09;
    c.setLineDash([0.02, 0.32]);
    c.lineCap = 'round';
    c.lineDashOffset = this.fx.calm ? 0 : -this.t * 0.8;
    for (const l of this.paths.lines) {
      c.beginPath();
      l.forEach((p, i) => (i ? c.lineTo(p.x + 0.5, p.y + 0.5) : c.moveTo(p.x + 0.5, p.y + 0.5)));
      c.stroke();
    }
    c.setLineDash([]);
    c.lineDashOffset = 0;
  }

  // ---- things -------------------------------------------------------------

  private drawBuilding(s: GameState, b: Building, dt: number) {
    const { c } = this;
    const size = BUILDINGS[b.kind].size;
    let seen = this.hpSeen.get(b.id);
    if (!seen) this.hpSeen.set(b.id, (seen = { hp: b.hp, flash: 0 }));
    if (b.hp < seen.hp - 0.01) seen.flash = 0.12;
    seen.hp = b.hp;
    seen.flash = Math.max(0, seen.flash - dt);
    const wob = seen.flash > 0 && !this.fx.calm ? Math.sin(this.t * 90) * 0.025 : 0;
    c.drawImage(buildingSprite(b.kind, b.level), b.x + wob, b.y - HEAD, size + 0.2, size + HEAD + 0.1);
    if (BUILDINGS[b.kind].turret && b.kind !== 'tesla') {
      const m = centre(b);
      const lift = { hq: -0.35, sniper: -0.42, gun: -0.06, flame: -0.06 }[b.kind as 'hq'] ?? 0;
      const kick = b.cd > 0 && b.kind !== 'flame' && s.phase === 'night' ? Math.max(0, b.cd / BUILDINGS[b.kind].turret!.every - 0.5) * 0.14 : 0;
      c.save();
      c.translate(m.x + wob, m.y + lift);
      c.rotate(b.aim);
      c.drawImage(barrelSprite(b.kind), -0.7 - kick, -0.7, 1.4, 1.4);
      c.restore();
    }
    if (b.stun > 0) {
      c.fillStyle = C.lamp;
      for (let i = 0; i < 3; i++) {
        const a = this.t * 4 + i * 2.1;
        c.fillRect(b.x + size / 2 + Math.cos(a) * 0.35 - 0.05, b.y - 0.1 + Math.sin(a) * 0.12, 0.1, 0.1);
      }
    }
    if (b.level > 1 && this.cam.zoom > 26) {
      // Level pips along the front edge: one bar for five, dots for the rest.
      const fives = Math.floor(b.level / 5);
      const ones = b.level % 5;
      const w = fives * 0.2 + ones * 0.1;
      let x = b.x + size / 2 - w / 2;
      c.fillStyle = 'rgba(8,24,30,.7)';
      c.fillRect(x - 0.04, b.y + size - 0.12, w + 0.06, 0.12);
      c.fillStyle = C.lamp;
      for (let i = 0; i < fives; i++, x += 0.2) c.fillRect(x, b.y + size - 0.09, 0.16, 0.06);
      for (let i = 0; i < ones; i++, x += 0.1) c.fillRect(x, b.y + size - 0.09, 0.06, 0.06);
    }
  }

  private drawPerson(s: GameState, id: number) {
    const w = this.crowd.walkers.get(id)!;
    const p = s.survivors.find((q) => q.id === id);
    if (!p) return;
    const img = personSprite(p.look, w.path.length ? Math.floor(w.step) % 4 : 0, p.injured > 0);
    const size = 0.92;
    this.stamp(img, w.x, w.y + (w.onPost ? -0.32 : 0), size, w.left);
  }

  private stamp(img: HTMLCanvasElement, x: number, y: number, size: number, flip: boolean) {
    const { c } = this;
    if (!flip) { c.drawImage(img, x - size / 2, y - size / 2, size, size); return; }
    c.save();
    c.translate(x, y);
    c.scale(-1, 1);
    c.drawImage(img, -size / 2, -size / 2, size, size);
    c.restore();
  }

  private trackZombies(s: GameState, dt: number, simDt: number) {
    const alive = new Set<number>();
    const k = Math.min(1, Math.max(dt, simDt) * 16);
    for (const z of s.zombies) {
      alive.add(z.id);
      let v = this.shown.get(z.id);
      if (!v) this.shown.set(z.id, (v = { x: z.x, y: z.y, hp: z.hp, flash: 0, step: Math.random() * 4, left: z.x > GRID.size / 2 }));
      const dx = z.x - v.x;
      v.x += dx * k;
      v.y += (z.y - v.y) * k;
      if (dx > 0.03) v.left = false; else if (dx < -0.03) v.left = true;
      v.step += simDt * ZOMBIES[z.kind].speed * 5;
      if (z.hp < v.hp - 0.5) v.flash = 0.08;
      v.hp = z.hp;
      v.flash -= dt;
    }
    for (const id of this.shown.keys()) if (!alive.has(id)) this.shown.delete(id);
  }

  private drawZombie(s: GameState, i: number) {
    const z = s.zombies[i];
    const v = this.shown.get(z.id)!;
    const img = zombieSprite(z.kind, Math.floor(v.step) % 4, Math.max(0, z.boss));
    const size = z.kind === 'boss' ? 2.2 : 1.2;
    this.stamp(img, v.x, v.y - (z.kind === 'boss' ? 0.4 : 0), size, v.left);
    if (v.flash > 0) {
      this.c.globalCompositeOperation = 'lighter';
      this.c.globalAlpha = 0.6;
      this.stamp(img, v.x, v.y - (z.kind === 'boss' ? 0.4 : 0), size, v.left);
      this.c.globalAlpha = 1;
      this.c.globalCompositeOperation = 'source-over';
    }
  }

  // ---- light --------------------------------------------------------------

  private drawDarkness(s: GameState, z: number, ox: number, oy: number) {
    const { c, dark } = this;
    const n = this.night;
    const d = dark.getContext('2d')!;
    const k = dark.width / this.canvas.width;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalCompositeOperation = 'copy';
    d.fillStyle = `rgba(7,18,40,${0.02 + n * 0.68})`;
    d.fillRect(0, 0, dark.width, dark.height);
    d.globalCompositeOperation = 'destination-out';
    d.setTransform(z * k, 0, 0, z * k, ox * k, oy * k);
    const hole = glowSprite('rgba(0,0,0,0.95)');
    const lamps: [number, number, number][] = [];
    for (const b of s.buildings) {
      const r = LIT[b.kind];
      if (!r || b.rubble) continue;
      const m = centre(b);
      const flicker = this.fx.calm ? 1 : 1 + Math.sin(this.t * 3 + b.id * 1.7) * 0.02;
      lamps.push([m.x, m.y, r * flicker * (0.75 + n * 0.25)]);
    }
    for (const [x, y, r] of lamps) d.drawImage(hole, x - r / 2, y - r / 2, r, r);
    for (const t of this.fx.traces) {
      const r = t.w > 0.06 ? 3 : 1.6;
      d.drawImage(hole, t.pts[0] - r / 2, t.pts[1] - r / 2, r, r);
    }
    for (const r of this.fx.rings) if (r.fill) d.drawImage(hole, r.x - r.r * 2, r.y - r.r * 2, r.r * 4, r.r * 4);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(dark, 0, 0, this.canvas.width, this.canvas.height);
    // Warmth on top of the cleared areas
    c.setTransform(z, 0, 0, z, ox, oy);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.12 + n * 0.6;
    const warm = glowSprite('rgba(255,170,80,0.34)');
    for (const [x, y, r] of lamps) c.drawImage(warm, x - r * 0.4, y - r * 0.4, r * 0.8, r * 0.8);
    c.globalAlpha = 1;
    if (n > 0.3) {
      // Eyes in the dark
      const eye = glowSprite('rgba(255,60,50,0.55)');
      for (const z of s.zombies) {
        const v = this.shown.get(z.id)!;
        const big = z.kind === 'boss';
        const r = big ? 0.6 : 0.26;
        const ex = v.x + (v.left ? -1 : 1) * (big ? 0.12 : 0.05);
        c.globalAlpha = n;
        c.drawImage(eye, ex - r / 2, v.y - (big ? 0.95 : 0.24) - r / 2, r, r);
        // A faint cold rim so shapes stay readable away from the lamps
        c.globalAlpha = n * 0.16;
        this.stamp(zombieSprite(z.kind, Math.floor(v.step) % 4, Math.max(0, z.boss)), v.x, v.y - (big ? 0.4 : 0), big ? 2.2 : 1.2, v.left);
      }
      c.globalAlpha = 1;
    }
    c.globalCompositeOperation = 'source-over';
  }

  // ---- interface marks in the world ---------------------------------------

  private drawBars(s: GameState) {
    const { c } = this;
    const bar = (x: number, y: number, w: number, share: number, color: string) => {
      c.fillStyle = 'rgba(8,22,28,.8)';
      c.fillRect(x - w / 2 - 0.03, y - 0.03, w + 0.06, 0.14);
      c.fillStyle = color;
      c.fillRect(x - w / 2, y, w * Math.max(0, share), 0.08);
    };
    for (const b of s.buildings) {
      if (b.rubble) continue;
      const share = b.hp / maxHp(s, b);
      if (share > 0.995) continue;
      const size = BUILDINGS[b.kind].size;
      bar(b.x + size / 2, b.y - (size > 1 ? 0.2 : 0.08), size * 0.8, share, share < 0.35 ? C.danger : C.lamp);
    }
    for (const z of s.zombies) {
      if (z.hp >= z.maxHp * 0.99) continue;
      const v = this.shown.get(z.id)!;
      const big = z.kind === 'boss';
      bar(v.x, v.y - (big ? 1.45 : 0.62), big ? 1.6 : 0.55, z.hp / z.maxHp, C.danger);
    }
  }

  private range(x: number, y: number, r: number, color = 'rgba(255,200,103,.85)') {
    const { c } = this;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,200,103,.09)';
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = 0.05;
    c.stroke();
  }

  private drawOutlines(s: GameState, view: View) {
    const { c } = this;
    for (const g of s.ghosts) {
      c.globalAlpha = 0.32;
      c.drawImage(buildingSprite(g.kind, 1), g.x, g.y - HEAD, 1.2, 1 + HEAD + 0.1);
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(143,199,240,.7)';
      c.lineWidth = 0.03;
      c.strokeRect(g.x + 0.06, g.y + 0.06, 0.88, 0.88);
    }
    if (view.selected === null) return;
    const b = lookup(s).byId.get(view.selected);
    if (!b) return;
    const size = BUILDINGS[b.kind].size;
    const w = BUILDINGS[b.kind].turret;
    const m = centre(b);
    if (w && !b.rubble) this.range(m.x, m.y, w.range);
    c.strokeStyle = C.cream;
    c.lineWidth = 0.06;
    c.beginPath();
    c.roundRect(b.x - 0.02, b.y - 0.02, size + 0.04, size + 0.04, 0.1);
    c.stroke();
  }

  private drawGhost(s: GameState, view: View) {
    const { c } = this;
    if (!view.hover || (view.mode.t !== 'place' && view.mode.t !== 'move')) return;
    const x = Math.floor(view.hover.x);
    const y = Math.floor(view.hover.y);
    const moving = view.mode.t === 'move' ? lookup(s).byId.get(view.mode.id) : undefined;
    const kind = view.mode.t === 'place' ? view.mode.kind : moving?.kind;
    if (!kind) return;
    if (view.mode.t === 'place' && buildingAt(s, x, y)?.kind === kind) return; // just painted here
    const bad = view.mode.t === 'place' ? placeRefusal(s, kind, x, y) : moveRefusal(s, moving!, x, y);
    const w = BUILDINGS[kind].turret;
    if (w) this.range(x + 0.5, y + 0.5, w.range, bad ? C.danger : undefined);
    c.globalAlpha = 0.75;
    c.drawImage(buildingSprite(kind, moving?.level ?? 1), x, y - HEAD, 1.2, 1 + HEAD + 0.1);
    c.globalAlpha = 1;
    c.fillStyle = bad ? 'rgba(255,77,71,.45)' : 'rgba(155,224,138,.22)';
    c.fillRect(x, y, 1, 1);
    c.strokeStyle = bad ? C.danger : '#9be08a';
    c.lineWidth = 0.06;
    c.strokeRect(x, y, 1, 1);
  }

  private drawStrikes(s: GameState, view: View) {
    const { c } = this;
    const mark = (x: number, y: number, k: number) => {
      c.strokeStyle = C.lamp;
      c.lineWidth = 0.07;
      c.beginPath();
      c.arc(x, y, STRIKE.radius, 0, 7);
      c.stroke();
      c.beginPath();
      c.arc(x, y, STRIKE.radius * k, 0, 7);
      c.moveTo(x - 0.3, y); c.lineTo(x + 0.3, y); c.moveTo(x, y - 0.3); c.lineTo(x, y + 0.3);
      c.stroke();
    };
    for (const p of s.pendingStrikes) mark(p.x, p.y, p.t / STRIKE.delay);
    if (view.mode.t === 'strike' && view.hover) mark(view.hover.x, view.hover.y, 0.5);
  }

  /** By day, which sides the next horde comes from. Pinned to the view if the edge is off-screen. */
  private drawArrows(s: GameState) {
    if (s.phase !== 'day' && s.clock > 6) return;
    const { c, cam } = this;
    const a = cam.toWorld(0, 0);
    const b = cam.toWorld(cam.w, cam.h);
    const pulse = this.fx.calm ? 0 : Math.sin(this.t * 3) * 0.15;
    const u = Math.max(0.6, 26 / cam.zoom);
    for (const side of s.horde.sides) {
      const mid = GRID.size / 2;
      const pad = u * 1.1;
      const at = {
        n: [mid, Math.max(-0.4, a.y + pad), Math.PI / 2], s: [mid, Math.min(GRID.size + 0.4, b.y - pad), -Math.PI / 2],
        w: [Math.max(-0.4, a.x + pad), mid, 0], e: [Math.min(GRID.size + 0.4, b.x - pad), mid, Math.PI],
      }[side];
      c.save();
      c.translate(at[0], at[1]);
      c.rotate(at[2]);
      c.scale(u, u);
      c.translate(pulse, 0);
      c.fillStyle = C.danger;
      c.strokeStyle = C.ink;
      c.lineWidth = 0.1;
      c.beginPath();
      c.moveTo(0.75, 0); c.lineTo(-0.1, -0.7); c.lineTo(-0.1, -0.28); c.lineTo(-0.75, -0.28);
      c.lineTo(-0.75, 0.28); c.lineTo(-0.1, 0.28); c.lineTo(-0.1, 0.7); c.closePath();
      c.stroke();
      c.fill();
      c.restore();
    }
  }

  private drawLabels(s: GameState, view: View) {
    const { c, cam, fx } = this;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = (str: string, x: number, y: number, size: number, color: string) => {
      c.font = `700 ${size}px ${FONT}`;
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(8,24,30,.85)';
      c.lineJoin = 'round';
      c.strokeText(str, x, y);
      c.fillStyle = color;
      c.fillText(str, x, y);
    };
    for (const l of fx.labels) {
      const p = cam.toScreen(l.x, l.y);
      c.globalAlpha = Math.min(1, (l.life / l.max) * 2);
      text(l.text, p.x, p.y, l.big ? 17 : 14, l.color);
    }
    c.globalAlpha = 1;
    for (const z of s.zombies) {
      if (z.kind !== 'boss') continue;
      const v = this.shown.get(z.id)!;
      const p = cam.toScreen(v.x, v.y - 1.75);
      text(BOSSES[z.boss].name, p.x, p.y, 14, C.danger);
    }
    if (view.bubble) {
      const w = this.crowd.walkers.get(view.bubble.id);
      if (w) {
        const p = cam.toScreen(w.x, w.y - 0.55);
        c.font = `600 13px ${FONT}`;
        const lines = wrap(c, view.bubble.text, 170);
        const bw = Math.max(...lines.map((l) => c.measureText(l).width)) + 18;
        const bh = lines.length * 17 + 10;
        const x = Math.max(bw / 2 + 6, Math.min(cam.w - bw / 2 - 6, p.x));
        const y = Math.max(bh + 8, p.y - 8);
        c.fillStyle = C.cream;
        c.beginPath(); c.roundRect(x - bw / 2, y - bh, bw, bh, 9); c.fill();
        c.beginPath(); c.moveTo(p.x - 5, y - 1); c.lineTo(p.x + 5, y - 1); c.lineTo(p.x, y + 7); c.fill();
        c.fillStyle = C.ink;
        lines.forEach((l, i) => c.fillText(l, x, y - bh + 14 + i * 17));
      }
    }
  }

  /** 0 by day, 1 deep in the night; the interface tints itself with it. */
  get darkness() { return this.night; }
  readonly dayLength = DAY.length;
}

export const FONT = '"Trebuchet MS", "Avenir Next", "Segoe UI", Roboto, sans-serif';

function wrap(c: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if (cur && c.measureText(`${cur} ${w}`).width > max) { out.push(cur); cur = w; }
    else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}
