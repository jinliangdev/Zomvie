import { type SimEvent } from '../sim/events';
import { C, RES_COLOR } from './palette';

interface Particle { x: number; y: number; vx: number; vy: number; g: number; life: number; max: number; r: number; color: string }
interface Label { x: number; y: number; text: string; color: string; life: number; max: number; big: boolean }
interface Trace { pts: number[]; color: string; w: number; life: number; max: number }
interface Ring { x: number; y: number; r: number; color: string; life: number; max: number; fill: boolean }
interface Lob { x: number; y: number; tx: number; ty: number; life: number; max: number }

const MAX_PARTICLES = 420;

/** Short-lived visuals driven by simulation events. Nothing here feeds back into the game. */
export class Effects {
  particles: Particle[] = [];
  labels: Label[] = [];
  traces: Trace[] = [];
  rings: Ring[] = [];
  lobs: Lob[] = [];
  shake = 0;
  calm = false; // reduced motion

  burst(x: number, y: number, n: number, colors: string[], speed: number, size: number, life = 0.5, g = 0) {
    if (this.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n && this.particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      const t = life * (0.6 + Math.random() * 0.6);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g, life: t, max: t, r: size * (0.5 + Math.random() * 0.7), color: colors[i % colors.length] });
    }
  }
  label(x: number, y: number, text: string, color: string, big = false) {
    if (this.labels.length > 24) this.labels.shift();
    const life = big ? 1.8 : 1.2;
    this.labels.push({ x, y, text, color, life, max: life, big });
  }
  jolt(v: number) { if (!this.calm) this.shake = Math.max(this.shake, v); }

  handle(e: SimEvent) {
    switch (e.t) {
      case 'shot': {
        const a = Math.atan2(e.ty - e.y, e.tx - e.x);
        const mx = e.x + Math.cos(a) * 0.5;
        const my = e.y + Math.sin(a) * 0.5;
        if (e.kind === 'flame') {
          for (let i = 0; i < (this.calm ? 1 : 4) && this.particles.length < MAX_PARTICLES; i++) {
            const b = a + (Math.random() - 0.5) * 1.0;
            const v = 3.4 + Math.random() * 2;
            this.particles.push({ x: mx, y: my, vx: Math.cos(b) * v, vy: Math.sin(b) * v, g: 0, life: 0.42, max: 0.42, r: 0.1 + Math.random() * 0.1, color: ['#ffe08a', C.lamp, C.lampDeep, '#d9682f'][i % 4] });
          }
          return;
        }
        const heavy = e.kind === 'sniper';
        this.traces.push({ pts: [mx, my, e.tx, e.ty], color: heavy ? '#fff3cf' : C.lamp, w: heavy ? 0.09 : 0.045, life: heavy ? 0.16 : 0.07, max: heavy ? 0.16 : 0.07 });
        this.burst(mx, my, heavy ? 6 : 2, ['#fff3cf', C.lamp], 2.5, 0.07, 0.12);
        this.burst(e.tx, e.ty, heavy ? 6 : 2, ['#8d9b6d', '#5b7058'], 1.8, 0.055, 0.25);
        if (heavy) this.jolt(0.04);
        break;
      }
      case 'arc': this.traces.push({ pts: e.pts, color: '#bfe4ff', w: 0.07, life: 0.14, max: 0.14 }); break;
      case 'spit': this.lobs.push({ x: e.x, y: e.y, tx: e.tx, ty: e.ty, life: 0.45, max: 0.45 }); break;
      case 'kill':
        this.burst(e.x, e.y, e.kind === 'boss' ? 40 : 7, ['#8d9b6d', '#5b7058', '#3c5048'], e.kind === 'boss' ? 5 : 2.4, e.kind === 'boss' ? 0.16 : 0.09, 0.5);
        if (e.kind === 'boss') this.jolt(0.3);
        break;
      case 'destroyed':
        this.burst(e.x, e.y, 16, ['#8a765c', '#5e5548', '#c98d4b'], 3, 0.12, 0.6, 3);
        this.jolt(0.12);
        break;
      case 'blast':
        this.rings.push({ x: e.x, y: e.y, r: e.r, color: C.lamp, life: 0.4, max: 0.4, fill: true });
        this.burst(e.x, e.y, 34, ['#fff3cf', C.lamp, C.lampDeep, '#6d5a48'], 5, 0.15, 0.6);
        this.jolt(0.25);
        break;
      case 'bossMove':
        this.label(e.x, e.y - 1.2, { summon: 'calls for help!', charge: 'charges!', quake: 'stomps!', mend: 'mends the horde!' }[e.move] ?? '', C.danger, true);
        if (e.move === 'mend') this.rings.push({ x: e.x, y: e.y, r: 3, color: '#9be08a', life: 0.6, max: 0.6, fill: false });
        break;
      case 'gain':
        if (Math.abs(e.amount) >= 0.5) this.label(e.x, e.y - 0.3, `+${Math.round(e.amount)}`, RES_COLOR[e.res], e.amount > 20);
        break;
      case 'built': this.burst(e.x, e.y + 0.3, 9, ['#b9a582', '#8a765c'], 1.8, 0.09, 0.4); break;
      case 'upgraded':
        this.rings.push({ x: e.x, y: e.y, r: 0.8, color: C.lamp, life: 0.4, max: 0.4, fill: false });
        this.label(e.x, e.y - 0.5, `Level ${e.level}`, C.lamp);
        break;
    }
  }

  update(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 0.9);
    const age = <T extends { life: number }>(a: T[]) => {
      let j = 0;
      for (const p of a) { p.life -= dt; if (p.life > 0) a[j++] = p; }
      a.length = j;
    };
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += p.g * dt;
      p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3;
    }
    for (const l of this.labels) l.y -= dt * 0.6;
    for (const l of this.lobs) if (l.life <= dt) this.burst(l.tx, l.ty, 5, ['#c6e25a', '#7f9a3a'], 1.6, 0.08, 0.3);
    age(this.particles); age(this.labels); age(this.traces); age(this.rings); age(this.lobs);
  }

  drawWorld(c: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      c.globalAlpha = Math.min(1, (p.life / p.max) * 1.6);
      c.fillStyle = p.color;
      const r = p.r * (0.5 + 0.5 * (p.life / p.max));
      c.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      c.globalAlpha = 1 - t;
      c.beginPath();
      c.arc(r.x, r.y, r.r * (0.4 + 0.6 * Math.sqrt(t)), 0, Math.PI * 2);
      if (r.fill) { c.fillStyle = r.color; c.globalAlpha = (1 - t) * 0.5; c.fill(); }
      c.strokeStyle = r.color; c.lineWidth = 0.12 * (1 - t); c.stroke();
    }
    c.globalAlpha = 1;
  }

  /** Drawn over the darkness, so gunfire lights up the night. */
  drawBright(c: CanvasRenderingContext2D) {
    c.lineCap = 'round';
    for (const t of this.traces) {
      c.globalAlpha = t.life / t.max;
      c.strokeStyle = t.color;
      c.lineWidth = t.w;
      c.beginPath();
      c.moveTo(t.pts[0], t.pts[1]);
      for (let i = 2; i < t.pts.length; i += 2) {
        if (t.w === 0.07) {
          // Lightning: a kink halfway along each jump
          const jx = (t.pts[i - 2] + t.pts[i]) / 2 + (Math.random() - 0.5) * 0.4;
          const jy = (t.pts[i - 1] + t.pts[i + 1]) / 2 + (Math.random() - 0.5) * 0.4;
          c.lineTo(jx, jy);
        }
        c.lineTo(t.pts[i], t.pts[i + 1]);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#c6e25a';
    for (const l of this.lobs) {
      const t = 1 - l.life / l.max;
      c.beginPath();
      c.arc(l.x + (l.tx - l.x) * t, l.y + (l.ty - l.y) * t - Math.sin(t * Math.PI) * 0.9, 0.09, 0, 7);
      c.fill();
    }
  }
}
