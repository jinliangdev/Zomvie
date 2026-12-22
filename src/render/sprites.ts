import { BUILDINGS, GRID, type BuildingKind, type ZombieKind } from '../config';
import { rand } from '../state';
import { C, looks } from './palette';

// Every picture is drawn once into an off-screen canvas and stamped from there,
// so a full night costs a few hundred drawImage calls rather than path fills.

type Ctx = CanvasRenderingContext2D;
const cache = new Map<string, HTMLCanvasElement>();
const PX = 96; // sprite pixels per tile

export function sprite(key: string, w: number, h: number, draw: (c: Ctx) => void, px = PX): HTMLCanvasElement {
  let cv = cache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = Math.ceil(w * px);
    cv.height = Math.ceil(h * px);
    const c = cv.getContext('2d')!;
    c.scale(px, px);
    c.lineJoin = c.lineCap = 'round';
    draw(c);
    cache.set(key, cv);
  }
  return cv;
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
function disc(c: Ctx, x: number, y: number, r: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function line(c: Ctx, pts: number[], w: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.stroke();
}
/** A block seen from above and slightly in front: roof, then a darker front face. */
function block(c: Ctx, x: number, y: number, w: number, h: number, tall: number, roof: string, front: string, r = 0.06) {
  rr(c, x, y + tall, w, h, r, front);
  rr(c, x, y, w, h, r, roof);
}
const shadow = (c: Ctx, x: number, y: number, w: number, h: number) => rr(c, x, y, w, h, 0.12, 'rgba(6,20,26,.38)');
const window_ = (c: Ctx, x: number, y: number, w = 0.12, h = 0.13) => rr(c, x, y, w, h, 0.02, C.lamp);

/** Sprites have half a tile of headroom so tall things can stick out of their tile. */
export const HEAD = 0.5;

const art: Record<BuildingKind, (c: Ctx, tier: number) => void> = {
  hq(c) {
    shadow(c, 0.1, 0.25, 1.9, 1.75);
    block(c, 0.12, 0.1, 1.76, 1.3, 0.45, '#c46b4a', '#7d4335', 0.08);
    // Ridge tiles
    for (let i = 0; i < 5; i++) line(c, [0.22, 0.34 + i * 0.23, 1.78, 0.34 + i * 0.23], 0.025, 'rgba(60,24,20,.35)');
    rr(c, 0.62, 0.32, 0.76, 0.62, 0.06, '#d98a5e');
    line(c, [1, 0.32, 1, -0.32], 0.045, C.steel);
    c.fillStyle = C.lamp;
    c.beginPath(); c.moveTo(1.02, -0.32); c.lineTo(1.42, -0.2); c.lineTo(1.02, -0.07); c.fill();
    rr(c, 0.85, 1.52, 0.3, 0.33, 0.03, '#3b2320');
    window_(c, 0.32, 1.56, 0.2, 0.16); window_(c, 0.56, 1.56, 0.2, 0.16);
    window_(c, 1.24, 1.56, 0.2, 0.16); window_(c, 1.48, 1.56, 0.2, 0.16);
  },
  scrapyard(c, tier) {
    shadow(c, 0.04, 0.14, 0.95, 0.86);
    rr(c, 0.05, 0.1, 0.9, 0.85, 0.07, '#6f5a43');
    rr(c, 0.1, 0.15, 0.8, 0.74, 0.05, '#84704f');
    // A heap that grows with level
    const bits: [number, number, number, number, string][] = [
      [0.16, 0.5, 0.3, 0.2, '#b4713f'], [0.4, 0.42, 0.26, 0.26, C.metal], [0.28, 0.32, 0.24, 0.18, C.metalDark],
      [0.52, 0.6, 0.28, 0.18, '#c98d4b'], [0.6, 0.3, 0.2, 0.24, '#8b5a3a'], [0.36, 0.2, 0.2, 0.16, C.steel],
    ];
    for (const b of bits.slice(0, 3 + tier)) rr(c, b[0], b[1] - tier * 0.02, b[2], b[3], 0.03, b[4]);
    disc(c, 0.72, 0.76, 0.1, C.ink); disc(c, 0.72, 0.76, 0.045, C.metal);
    line(c, [0.12, 0.8, 0.12, 0.05, 0.42, 0.02], 0.05, C.lampDeep);
    line(c, [0.42, 0.02, 0.42, 0.24], 0.02, C.ink);
  },
  farm(c, tier) {
    shadow(c, 0.04, 0.14, 0.95, 0.86);
    rr(c, 0.05, 0.1, 0.9, 0.86, 0.06, '#5a3f2b');
    for (let r = 0; r < 4; r++) {
      rr(c, 0.1, 0.16 + r * 0.2, 0.8, 0.11, 0.04, '#6f4e34');
      for (let i = 0; i < 6; i++) {
        disc(c, 0.17 + i * 0.132, 0.2 + r * 0.2, 0.05, C.leafDark);
        disc(c, 0.17 + i * 0.132, 0.17 + r * 0.2, 0.042, C.leaf);
        if (tier > 0 && (i + r) % (4 - tier) === 0) disc(c, 0.19 + i * 0.132, 0.17 + r * 0.2, 0.026, '#f2a14a');
      }
    }
    line(c, [0.88, 0.94, 0.88, 0.5], 0.03, C.woodDark);
    line(c, [0.76, 0.62, 1.0, 0.62], 0.03, C.woodDark);
    disc(c, 0.88, 0.47, 0.06, '#d9b44a');
  },
  bunkhouse(c, tier) {
    shadow(c, 0.03, 0.18, 0.97, 0.84);
    block(c, 0.06, 0.0, 0.88, 0.62, 0.3, '#4f8f9b', '#2c5661');
    line(c, [0.06, 0.31, 0.94, 0.31], 0.035, '#7fb9bd');
    rr(c, 0.42, 0.7, 0.16, 0.22, 0.02, C.ink);
    window_(c, 0.16, 0.71); window_(c, 0.72, 0.71);
    if (tier > 0) { rr(c, 0.68, -0.12, 0.13, 0.22, 0.02, '#83584a'); }
    if (tier > 1) { rr(c, 0.16, 0.08, 0.2, 0.14, 0.02, C.lamp); }
  },
  wall(c, tier) {
    shadow(c, 0, 0.2, 1, 0.82);
    const top = ['#b58a5a', '#93a5a3', '#b8c6c4'][tier];
    const face = ['#7a5636', '#566c70', '#6f878b'][tier];
    block(c, 0.02, 0.02, 0.96, 0.68, 0.28, top, face, 0.04);
    if (tier === 0) {
      for (const x of [0.25, 0.5, 0.75]) line(c, [x, 0.05, x, 0.95], 0.025, 'rgba(50,30,18,.5)');
    } else {
      line(c, [0.05, 0.36, 0.95, 0.36], 0.025, 'rgba(20,40,46,.4)');
      line(c, [0.5, 0.04, 0.5, 0.36], 0.025, 'rgba(20,40,46,.4)');
      for (const x of [0.14, 0.86]) disc(c, x, 0.84, 0.035, 'rgba(10,30,36,.55)');
    }
  },
  gun: (c, t) => turretBase(c, t, C.metalDark),
  flame: (c, t) => turretBase(c, t, '#8a4a34'),
  tesla(c, tier) {
    turretBase(c, tier, '#3f5f8a');
    line(c, [0.5, 0.45, 0.5, -0.12], 0.13, C.metalDark);
    for (let i = 0; i < 4; i++) line(c, [0.36 + i * 0.015, 0.32 - i * 0.12, 0.64 - i * 0.015, 0.32 - i * 0.12], 0.05, '#c98d4b');
    disc(c, 0.5, -0.18, 0.13, C.part); disc(c, 0.46, -0.22, 0.045, '#fff');
  },
  sniper(c, tier) {
    shadow(c, 0.1, 0.2, 0.85, 0.8);
    for (const [a, b] of [[0.18, 0.24], [0.82, 0.76]]) line(c, [a, 0.92, b, 0.1], 0.07, C.woodDark);
    line(c, [0.2, 0.7, 0.8, 0.4], 0.04, C.wood);
    line(c, [0.8, 0.7, 0.2, 0.4], 0.04, C.wood);
    block(c, 0.14, -0.15, 0.72, 0.44, 0.14, ['#a9764a', '#93a5a3', C.steel][tier], C.woodDark);
  },
  storehouse(c, tier) {
    shadow(c, 0.03, 0.18, 0.97, 0.84);
    block(c, 0.05, 0.02, 0.9, 0.58, 0.34, '#8d9a62', '#56643f');
    for (let i = 1; i < 6; i++) line(c, [0.05 + i * 0.15, 0.05, 0.05 + i * 0.15, 0.58], 0.018, 'rgba(30,44,24,.4)');
    rr(c, 0.3, 0.66, 0.4, 0.27, 0.02, C.ink);
    for (let i = 0; i < 3; i++) line(c, [0.32, 0.72 + i * 0.075, 0.68, 0.72 + i * 0.075], 0.02, C.metalDark);
    if (tier > 0) rr(c, 0.78, 0.74, 0.2, 0.2, 0.02, C.wood);
    if (tier > 1) rr(c, 0.02, 0.76, 0.2, 0.18, 0.02, C.lampDeep);
  },
  spikes(c, tier) {
    rr(c, 0.06, 0.06, 0.88, 0.88, 0.06, '#1c3a3f');
    const col = ['#a8b8b4', C.steel, C.cream][tier];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      const cx = 0.22 + x * 0.28;
      const cy = 0.32 + y * 0.27;
      c.fillStyle = col;
      c.beginPath(); c.moveTo(cx - 0.07, cy); c.lineTo(cx, cy - 0.2); c.lineTo(cx + 0.07, cy); c.fill();
      c.fillStyle = 'rgba(10,30,36,.4)';
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - 0.2); c.lineTo(cx + 0.07, cy); c.fill();
    }
  },
  workshop(c, tier) {
    shadow(c, 0.03, 0.18, 0.97, 0.84);
    block(c, 0.06, 0.04, 0.88, 0.56, 0.34, '#6f86b5', '#3c4c70');
    disc(c, 0.36, 0.32, 0.17, C.steel); disc(c, 0.36, 0.32, 0.07, '#3c4c70');
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      disc(c, 0.36 + Math.cos(a) * 0.18, 0.32 + Math.sin(a) * 0.18, 0.04, C.steel);
    }
    rr(c, 0.7, -0.16, 0.13, 0.4, 0.02, '#83584a');
    if (tier > 0) rr(c, 0.55, -0.06, 0.11, 0.3, 0.02, '#83584a');
    window_(c, 0.14, 0.72, 0.18, 0.14); window_(c, 0.68, 0.72, 0.18, 0.14);
    rr(c, 0.4, 0.68, 0.2, 0.26, 0.02, C.ink);
  },
  clinic(c) {
    shadow(c, 0.03, 0.18, 0.97, 0.84);
    block(c, 0.06, 0.04, 0.88, 0.56, 0.34, C.cream, '#a9b0a0');
    // A green cross: red is kept for threats.
    rr(c, 0.43, 0.12, 0.14, 0.4, 0.02, '#3fa27a'); rr(c, 0.3, 0.25, 0.4, 0.14, 0.02, '#3fa27a');
    window_(c, 0.14, 0.72); window_(c, 0.74, 0.72);
    rr(c, 0.41, 0.68, 0.18, 0.26, 0.02, '#3c5a5a');
  },
  radio(c) {
    shadow(c, 0.15, 0.4, 0.75, 0.6);
    block(c, 0.2, 0.5, 0.6, 0.24, 0.2, C.metal, C.metalDark);
    line(c, [0.3, 0.62, 0.5, -0.4, 0.7, 0.62], 0.045, C.steel);
    line(c, [0.36, 0.3, 0.64, 0.3], 0.03, C.steel);
    line(c, [0.42, 0.0, 0.58, 0.0], 0.03, C.steel);
    disc(c, 0.5, -0.4, 0.055, C.lamp);
    window_(c, 0.44, 0.78, 0.12, 0.1);
  },
};

function turretBase(c: Ctx, tier: number, ring: string) {
  shadow(c, 0.06, 0.16, 0.92, 0.86);
  block(c, 0.08, 0.12, 0.84, 0.68, 0.16, ['#b29668', '#93a5a3', C.steel][tier], ['#7c6642', '#566c70', '#7b9396'][tier], 0.14);
  disc(c, 0.5, 0.46, 0.31, ring);
  disc(c, 0.5, 0.46, 0.25, 'rgba(10,28,34,.35)');
}

/** Three looks per building: levels 1-3, 4-7 and 8-10. */
export const tierOf = (level: number) => (level >= 8 ? 2 : level >= 4 ? 1 : 0);

export function buildingSprite(kind: BuildingKind, level: number) {
  const size = BUILDINGS[kind].size;
  const tier = tierOf(level);
  return sprite(`b:${kind}:${tier}`, size + 0.2, size + HEAD + 0.1, (c) => { c.translate(0, HEAD); art[kind](c, tier); });
}

/** The part of a turret that turns, drawn pointing right with its pivot in the middle. */
export function barrelSprite(kind: BuildingKind) {
  return sprite(`barrel:${kind}`, 1.4, 1.4, (c) => {
    c.translate(0.7, 0.7);
    if (kind === 'gun') {
      rr(c, 0, -0.11, 0.48, 0.08, 0.02, C.ink); rr(c, 0, 0.03, 0.48, 0.08, 0.02, C.ink);
      rr(c, -0.2, -0.17, 0.36, 0.34, 0.09, C.steel); rr(c, -0.12, -0.09, 0.18, 0.18, 0.05, C.metalDark);
    } else if (kind === 'flame') {
      rr(c, 0, -0.08, 0.36, 0.16, 0.03, C.ink); rr(c, 0.3, -0.13, 0.12, 0.26, 0.03, C.lampDeep);
      disc(c, -0.06, 0, 0.19, '#c4603f'); disc(c, -0.06, 0, 0.09, '#7a3626');
    } else if (kind === 'sniper') {
      rr(c, 0, -0.035, 0.66, 0.07, 0.02, C.ink); rr(c, -0.24, -0.07, 0.4, 0.14, 0.04, C.woodDark);
      rr(c, 0.02, -0.13, 0.16, 0.06, 0.02, C.steel);
    } else if (kind === 'hq') {
      rr(c, 0, -0.05, 0.3, 0.1, 0.02, C.ink); disc(c, 0, 0, 0.13, C.steel);
    }
  });
}

export function rubbleSprite(size: number) {
  return sprite(`rubble:${size}`, size, size, (c) => {
    const r = { rng: 77 };
    rr(c, 0.05, 0.1, size - 0.1, size - 0.15, 0.1, 'rgba(12,30,36,.55)');
    for (let i = 0; i < 9 * size; i++) {
      const cols = ['#5e5548', '#4b5f62', '#7b6a55', '#3a4a4e'];
      c.save();
      c.translate(0.2 + rand(r) * (size - 0.4), 0.25 + rand(r) * (size - 0.45));
      c.rotate(rand(r) * 3);
      rr(c, -0.09, -0.06, 0.1 + rand(r) * 0.16, 0.09 + rand(r) * 0.07, 0.02, cols[i % 4]);
      c.restore();
    }
  });
}

// ---- people and zombies ---------------------------------------------------

function legs(c: Ctx, frame: number, color: string, spread: number) {
  const s = Math.sin((frame / 4) * Math.PI * 2) * spread;
  line(c, [-0.06, 0.1, -0.06 + s, 0.27], 0.09, color);
  line(c, [0.06, 0.1, 0.06 - s, 0.27], 0.09, color);
}

/** 1 x 1 tile, feet at (0.5, 0.8), facing right. */
export function personSprite(look: number, frame: number, hurt = false) {
  const l = looks(look);
  return sprite(`p:${look}:${frame}:${hurt}`, 1, 1, (c) => {
    c.translate(0.5, 0.5);
    c.fillStyle = 'rgba(6,20,26,.35)';
    c.beginPath(); c.ellipse(0, 0.29, 0.19, 0.07, 0, 0, 7); c.fill();
    legs(c, frame, '#2b3b45', 0.07);
    rr(c, -0.14, -0.1, 0.28, 0.27, 0.09, l.shirt);
    line(c, [0.1, -0.02, 0.13, 0.1], 0.07, l.skin);
    disc(c, 0.01, -0.21, 0.145, l.skin);
    c.fillStyle = l.hair;
    c.beginPath(); c.arc(0, -0.235, 0.15, Math.PI * 0.92, Math.PI * (l.style % 2 ? 1.95 : 1.75)); c.fill();
    if (l.style === 2) disc(c, -0.13, -0.17, 0.07, l.hair);
    if (l.style === 3) rr(c, -0.16, -0.31, 0.35, 0.08, 0.03, l.shirt);
    disc(c, 0.07, -0.2, 0.019, C.ink);
    if (hurt) line(c, [-0.13, -0.24, 0.15, -0.28], 0.05, C.cream);
  }, 72);
}

export function zombieSprite(kind: ZombieKind, frame: number, boss = 0) {
  const size = kind === 'boss' ? 2.2 : 1.2;
  return sprite(`z:${kind}:${boss}:${frame}`, size, size, (c) => {
    c.translate(size / 2, size / 2);
    const scale = { walker: 1, runner: 0.88, brute: 1.45, spitter: 1.02, bloater: 1.25, boss: 2.35 }[kind];
    c.scale(scale, scale);
    c.fillStyle = 'rgba(6,20,26,.4)';
    c.beginPath(); c.ellipse(0, 0.29, 0.22, 0.08, 0, 0, 7); c.fill();
    const skin = { walker: C.zombie, runner: '#b3b98a', brute: '#6f8a86', spitter: '#9bbf5a', bloater: '#a8a07c', boss: ['#8a97a8', '#8f7a6a', '#78909c', '#9aa87e'][boss] }[kind];
    const cloth = { walker: '#4b5d63', runner: '#6d4a4a', brute: '#38474f', spitter: '#4d5a36', bloater: '#6a5d48', boss: ['#4a3f63', '#5b3a2e', '#2f4550', '#3f5a48'][boss] }[kind];
    legs(c, frame, C.zombieDark, kind === 'runner' ? 0.13 : 0.08);
    const bob = frame % 2 ? -0.015 : 0.01;
    c.translate(kind === 'runner' ? 0.04 : 0, bob);
    if (kind === 'bloater') {
      disc(c, 0, 0, 0.25, skin); disc(c, 0.08, 0.05, 0.05, '#c9b85e'); disc(c, -0.09, -0.05, 0.04, '#c9b85e'); disc(c, -0.02, 0.12, 0.045, '#c9b85e');
    } else rr(c, -0.15, -0.12, 0.3, 0.3, 0.08, cloth);
    // Arms out in front
    const reach = kind === 'brute' || kind === 'boss' ? 0.1 : 0.075;
    line(c, [0.02, -0.03, 0.27, -0.05 + bob * 3], reach, skin);
    line(c, [0.0, 0.05, 0.24, 0.06 - bob * 3], reach, skin);
    const hy = kind === 'bloater' ? -0.29 : -0.23;
    disc(c, 0.03, hy, kind === 'bloater' ? 0.11 : 0.14, skin);
    if (kind === 'spitter') { disc(c, 0.13, hy + 0.05, 0.07, '#d3ea6a'); }
    if (kind === 'brute') rr(c, -0.12, hy - 0.16, 0.29, 0.09, 0.03, '#2b3a40');
    if (kind === 'runner') line(c, [-0.09, hy - 0.05, 0.12, hy - 0.09], 0.05, '#6d4a4a');
    if (kind === 'boss') {
      if (boss === 0) { line(c, [-0.02, hy - 0.12, -0.14, hy - 0.28], 0.04, '#cbb98a'); line(c, [0.08, hy - 0.12, 0.18, hy - 0.28], 0.04, '#cbb98a'); }
      if (boss === 1) { rr(c, 0.05, hy - 0.12, 0.17, 0.2, 0.04, C.metalDark); }
      if (boss === 2) { rr(c, -0.2, -0.16, 0.12, 0.14, 0.04, C.metal); rr(c, 0.1, -0.16, 0.12, 0.14, 0.04, C.metal); }
      if (boss === 3) { disc(c, -0.15, -0.12, 0.06, C.leaf); disc(c, 0.0, hy - 0.14, 0.06, C.leaf); disc(c, 0.15, -0.14, 0.05, C.leaf); }
    }
    disc(c, 0.09, hy - 0.01, 0.028, C.danger);
    disc(c, 0.0, hy - 0.01, 0.028, C.danger);
  }, kind === 'boss' ? 110 : 80);
}

// ---- light and ground -----------------------------------------------------

export function glowSprite(color: string) {
  return sprite(`glow:${color}`, 1, 1, (c) => {
    const g = c.createRadialGradient(0.5, 0.5, 0, 0.5, 0.5, 0.5);
    g.addColorStop(0, color);
    g.addColorStop(0.35, color.replace(/[\d.]+\)$/, (a) => `${parseFloat(a) * 0.55})`));
    g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    c.fillStyle = g;
    c.fillRect(0, 0, 1, 1);
  }, 128);
}

export const GROUND_MARGIN = 9;
/** The block, the street around it and the dark roofs beyond. */
export function groundSprite() {
  const m = GROUND_MARGIN;
  const size = GRID.size + m * 2;
  return sprite('ground', size, size, (c) => {
    const r = { rng: 4242 };
    c.fillStyle = C.void;
    c.fillRect(0, 0, size, size);
    // Neighbouring roofs
    for (let y = 0; y < size; y += 3) for (let x = 0; x < size; x += 3) {
      rr(c, x + 0.15, y + 0.15, 2.5 + rand(r) * 0.3, 2.4 + rand(r) * 0.4, 0.1, C.roofs);
      if (rand(r) < 0.5) rr(c, x + 0.5 + rand(r), y + 0.5 + rand(r), 0.7, 0.5, 0.05, '#234c56');
    }
    // Street
    const a = m - 2.6;
    const b = GRID.size + 5.2;
    rr(c, a, a, b, b, 0.8, C.street);
    c.setLineDash([0.7, 0.6]);
    c.strokeStyle = C.streetLine;
    c.lineWidth = 0.08;
    c.strokeRect(m - 1.3, m - 1.3, GRID.size + 2.6, GRID.size + 2.6);
    c.setLineDash([]);
    // Kerb and the block itself
    rr(c, m - 0.18, m - 0.18, GRID.size + 0.36, GRID.size + 0.36, 0.2, '#7d9a92');
    rr(c, m, m, GRID.size, GRID.size, 0.1, C.ground);
    for (let y = 0; y < GRID.size; y++) for (let x = 0; x < GRID.size; x++) {
      const v = rand(r);
      if (v < 0.35) { c.fillStyle = v < 0.17 ? C.groundLight : C.groundDark; c.globalAlpha = 0.45; c.fillRect(m + x, m + y, 1, 1); c.globalAlpha = 1; }
      if (v > 0.8) for (let i = 0; i < 3; i++) {
        const gx = m + x + 0.15 + rand(r) * 0.7;
        const gy = m + y + 0.3 + rand(r) * 0.6;
        line(c, [gx - 0.05, gy - 0.12, gx, gy, gx + 0.05, gy - 0.14], 0.03, '#62a586');
      }
      if (v > 0.6 && v < 0.64) line(c, [m + x + 0.1, m + y + 0.3, m + x + 0.5, m + y + 0.5, m + x + 0.7, m + y + 0.9], 0.03, 'rgba(12,34,38,.35)');
    }
  }, 44);
}
